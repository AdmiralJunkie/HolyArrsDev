package mediaservers

// The built-in player (HolyArrsDev fork): where a play is, and ending it.
// HolyArrs reports the play as the server's own apps do (Playing, Progress,
// Stopped), so the person's resume point and watched mark stay right, and
// stops the transcode when the play ends. See player.go.

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

// playerStop ends the person's play: Jellyfin stops transcoding. Ending a
// play that is already gone is fine (the page may send it twice).
func (h *Handlers) playerStop(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	pos, ok := readPosition(r)
	if ps := h.plays.remove(who.UserID, r.PathValue("play")); ps != nil {
		if !ok {
			pos = ps.position
		}
		go endPlay(ps, pos)
	}
	w.WriteHeader(http.StatusNoContent)
}

// playerProgress takes where the person's play is and passes it to
// Jellyfin. It also keeps a paused play from being ended as idle.
func (h *Handlers) playerProgress(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	var body struct {
		PositionTicks *int64 `json:"position_ticks"`
		Paused        bool   `json:"paused"`
		Event         string `json:"event"`
		SubtitleIndex *int   `json:"subtitle_index"` // the text subtitle track now showing (-1: none)
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&body); err != nil || body.PositionTicks == nil {
		webserver.Fail(w, http.StatusBadRequest, "send position_ticks")
		return
	}
	ps, err := h.plays.begin(who.UserID, r.PathValue("play"))
	if err != nil {
		webserver.FailNoStore(w, http.StatusNotFound, "no such play")
		return
	}
	defer h.plays.done(ps)
	pos := h.plays.moveTo(ps, *body.PositionTicks)
	if i := body.SubtitleIndex; i != nil && (*i == -1 || ps.textSubtitle(*i)) && !ps.tracks.Burned {
		h.plays.showSubtitle(ps, *i)
	}
	event := ""
	switch body.Event {
	case "pause", "unpause", "timeupdate":
		event = body.Event
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	ps.srv.report(ctx, ps, playProgress, pos, body.Paused, event)
	w.WriteHeader(http.StatusNoContent)
}

// readPosition reads an optional {"position_ticks": n} body.
func readPosition(r *http.Request) (int64, bool) {
	var body struct {
		PositionTicks *int64 `json:"position_ticks"`
	}
	if json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&body) != nil || body.PositionTicks == nil {
		return 0, false
	}
	return *body.PositionTicks, true
}

// moveTo keeps the play's position, within the movie.
func (p *players) moveTo(ps *playSession, pos int64) int64 {
	p.mu.Lock()
	defer p.mu.Unlock()
	pos = max(pos, 0)
	if ps.runtime > 0 {
		pos = min(pos, ps.runtime)
	}
	ps.position = pos
	return pos
}

// showSubtitle keeps which text subtitle track the player shows (switched
// without a restart), for the reports.
func (p *players) showSubtitle(ps *playSession, index int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	ps.subtitle = index
}

// report sends one playback report (started, progress or stopped) to the
// play's server as the person's player; failures are only logged.
func report(ps *playSession, ev playEvent, pos int64, paused bool, event string) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	ps.srv.report(ctx, ps, ev, pos, paused, event)
}

// jellyfinReport sends Jellyfin one Sessions report (path).
func jellyfinReport(ctx context.Context, ps *playSession, path string, pos int64, paused bool, event string) {
	body := map[string]any{
		"ItemId": ps.item, "MediaSourceId": ps.source, "PlaySessionId": ps.session, "PositionTicks": pos,
		"IsPaused": paused, "PlayMethod": ps.method(), "CanSeek": true,
		"SubtitleStreamIndex": ps.subtitle,
	}
	// The tracks playing, so Jellyfin remembers them when the person's profile
	// says to (player_tracks.go).
	if ps.audio >= 0 {
		body["AudioStreamIndex"] = ps.audio
	}
	if event != "" {
		body["EventName"] = event
	}
	b, _ := json.Marshal(body)
	res, err := playerFetch(ctx, ps.server, ps.in, http.MethodPost, strings.TrimRight(ps.server.URL, "/")+path, b)
	if err != nil {
		log.Printf("player: %s: reporting %s: %v", ps.server.Name, path, err)
		return
	}
	_ = res.Body.Close()
	if res.StatusCode/100 != 2 {
		log.Printf("player: %s: reporting %s: the server answered %d", ps.server.Name, path, res.StatusCode)
	}
}

// endPlay tells the server a play stopped at pos (its resume point, or
// watched near the end), then stops what the server still does for it.
func endPlay(ps *playSession, pos int64) {
	if ps.runtime > 0 {
		pos = min(max(pos, 0), ps.runtime)
	}
	report(ps, playStopped, pos, false, "")
	ps.srv.endStream(ps)
}
