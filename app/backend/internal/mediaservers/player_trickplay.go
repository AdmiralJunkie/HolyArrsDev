package mediaservers

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

// HolyArrsDev: the player's frame preview over the progress bar. Jellyfin
// keeps small frames of a video in tile pictures (its trickplay images, made
// by its scheduled task or library scan); the player shows the one under the
// pointer, cut from its tile, and falls back to the plain time when there
// are none.

// trickWidth is the frame width the preview is drawn at; the server's size
// closest to it is used.
const trickWidth = 320

// playerMaxTile caps one tile picture relayed (a 10 by 10 grid of 320 px
// frames is about 1 MiB).
const playerMaxTile = 8 << 20

// trickplayInfo is how a play's frames lie in their tiles.
type trickplayInfo struct {
	Width      int `json:"width"`       // one frame, in pixels
	Height     int `json:"height"`      // one frame, in pixels
	Columns    int `json:"columns"`     // frames across a tile
	Rows       int `json:"rows"`        // frames down a tile
	Count      int `json:"count"`       // frames in all
	IntervalMS int `json:"interval_ms"` // time between frames
}

func (t trickplayInfo) usable() bool {
	return t.Width > 0 && t.Height > 0 && t.Columns > 0 && t.Rows > 0 && t.Count > 0 && t.IntervalMS > 0
}

// playerTrickplay answers how a play's frames lie in their tiles, or null
// when the server has none for it.
func (h *Handlers) playerTrickplay(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	ps, err := h.plays.begin(who.UserID, r.PathValue("play"))
	if err != nil {
		webserver.FailNoStore(w, http.StatusNotFound, "no such play")
		return
	}
	defer h.plays.done(ps)
	ctx, cancel := context.WithTimeout(r.Context(), playerRequest)
	defer cancel()
	out := struct {
		Trickplay *trickplayInfo `json:"trickplay"`
	}{}
	if t, ok := ps.srv.trickplay(ctx, ps); ok {
		out.Trickplay = &t
	}
	webserver.WriteJSONNoStore(w, http.StatusOK, out)
}

// playerTile relays one tile picture of a play's frames.
func (h *Handlers) playerTile(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	ps, err := h.plays.begin(who.UserID, r.PathValue("play"))
	if err != nil {
		webserver.FailNoStore(w, http.StatusNotFound, "no such play")
		return
	}
	defer h.plays.done(ps)
	width, errW := strconv.Atoi(r.PathValue("width"))
	n, errN := strconv.Atoi(r.PathValue("n"))
	if errW != nil || errN != nil || width < 1 || width > 4096 || n < 0 || n > 100000 {
		webserver.FailNoStore(w, http.StatusNotFound, "no such tile")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), playerRequest)
	defer cancel()
	res, err := ps.fetch(ctx, http.MethodGet, ps.srv.tile(ps, width, n))
	if err != nil {
		failPlayer(w, http.StatusBadGateway, "server", "the media server did not answer")
		return
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		webserver.FailNoStore(w, http.StatusNotFound, "no such tile")
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	// A tile never changes for the play, and the preview asks for the same ones again while the pointer moves.
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, io.LimitReader(res.Body, playerMaxTile))
}

// jellyfinTrickplay reads the item's trickplay sizes for the playing
// version and picks the one closest to trickWidth.
func jellyfinTrickplay(ctx context.Context, ps *playSession) (trickplayInfo, bool) {
	q := url.Values{"userId": {ps.in.AccountID}, "fields": {"Trickplay"}}
	addr := strings.TrimRight(ps.server.URL, "/") + "/Items/" + url.PathEscape(ps.item) + "?" + q.Encode()
	res, err := playerFetch(ctx, ps.server, ps.in, http.MethodGet, addr, nil)
	if err != nil {
		return trickplayInfo{}, false
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return trickplayInfo{}, false
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return trickplayInfo{}, false
	}
	return readTrickplay(body, ps.source)
}

// readTrickplay reads an item's Trickplay field: sizes by width, per media
// version. The playing version's sizes are used, else the only version's.
func readTrickplay(body []byte, source string) (trickplayInfo, bool) {
	type size struct {
		Width          int
		Height         int
		TileWidth      int
		TileHeight     int
		ThumbnailCount int
		Interval       int
	}
	var item struct {
		Trickplay map[string]map[string]size
	}
	if json.Unmarshal(body, &item) != nil || len(item.Trickplay) == 0 {
		return trickplayInfo{}, false
	}
	sizes, ok := item.Trickplay[source]
	if !ok {
		if len(item.Trickplay) != 1 {
			return trickplayInfo{}, false
		}
		for _, s := range item.Trickplay {
			sizes = s
		}
	}
	var best trickplayInfo
	for _, s := range sizes {
		t := trickplayInfo{Width: s.Width, Height: s.Height, Columns: s.TileWidth, Rows: s.TileHeight, Count: s.ThumbnailCount, IntervalMS: s.Interval}
		if !t.usable() {
			continue
		}
		if !best.usable() || trickCloser(t.Width, best.Width) {
			best = t
		}
	}
	return best, best.usable()
}

// trickCloser is whether width a is nearer trickWidth than b; a tie goes to the
// larger, which stays sharp on a dense screen.
func trickCloser(a, b int) bool {
	da, db := absInt(a-trickWidth), absInt(b-trickWidth)
	return da < db || (da == db && a > b)
}

// jellyfinTile is where Jellyfin gives tile n of the playing version's
// frames at a width.
func jellyfinTile(ps *playSession, width, n int) string {
	q := url.Values{"mediaSourceId": {ps.source}}
	return strings.TrimRight(ps.server.URL, "/") + "/Videos/" + url.PathEscape(ps.item) + "/Trickplay/" + strconv.Itoa(width) + "/" + strconv.Itoa(n) + ".jpg?" + q.Encode()
}
