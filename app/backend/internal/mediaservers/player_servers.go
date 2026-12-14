package mediaservers

// The built-in player's media servers (HolyArrsDev fork). Everything that
// differs between kinds of server sits behind playServer; the plays hub, the
// relay and the web app are the same for all of them. A person can play a
// title from every connected server that keeps their sign-in and has it;
// they pick one in the Play menu, and HolyArrs remembers the last one they
// used. Jellyfin is the only kind so far; Emby and Plex are to come.

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/accounts"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/database"
	domain "github.com/HolyArrs/holyarrs/app/backend/internal/core/model"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
	"github.com/HolyArrs/holyarrs/app/backend/internal/mediafiles"
	"github.com/HolyArrs/holyarrs/app/backend/internal/metadata"
)

// playEvent is what a playback report says happened.
type playEvent int

const (
	playStarted playEvent = iota
	playProgress
	playStopped
)

// playServer is what the player needs from one kind of media server.
type playServer interface {
	// position is the person's resume point and the title's length, in
	// ticks; zeros when they cannot be read.
	position(ctx context.Context, tg playerTarget, in accounts.PlayerSignIn) (resume, runtime int64)
	// open asks the server for a stream of tg and fills ps: its source,
	// length and session, and either file (played as it is) or master (a
	// transcode). can is what the browser plays as it is; transcode asks
	// for a transcode anyway; want also carries the tracks and quality asked
	// for (player_tracks.go). It fills ps.tracks, ps.audio and ps.subtitle.
	// On failure it has answered w and returns false.
	open(ctx context.Context, w http.ResponseWriter, tg playerTarget, ps *playSession, want playWant) bool
	// report tells the server where a play is; failures are only logged.
	report(ctx context.Context, ps *playSession, ev playEvent, pos int64, paused bool, event string)
	// endStream stops whatever the server still does for a play (a transcode).
	endStream(ps *playSession)
	// sign is the Authorization header for a request made as the person's player.
	sign(in accounts.PlayerSignIn) string
	// episodes lists a show's episodes the server has a file for, with the
	// person's resume point and watched mark on each (player_episodes.go).
	episodes(ctx context.Context, tg playerTarget, in accounts.PlayerSignIn) ([]playEpisode, error)
	// segments are where a show's play has its intro, recap and credits;
	// none when the server does not say (player_skip.go).
	segments(ctx context.Context, ps *playSession) skipTimes
	// subtitle is where the server gives a play's text subtitle track as WebVTT.
	subtitle(ps *playSession, index int) string
	// trickplay is how a play's preview frames lie in their tile pictures;
	// false when the server has none for it (player_trickplay.go).
	trickplay(ctx context.Context, ps *playSession) (trickplayInfo, bool)
	// tile is where the server gives tile picture n of a play's frames at a width.
	tile(ps *playSession, width, n int) string
}

// playServers are the kinds of server the player can play from.
var playServers = map[string]playServer{"jellyfin": jellyfinPlay{}}

// playOption is one server a person can play a title from.
type playOption struct {
	tg  playerTarget
	in  accounts.PlayerSignIn
	srv playServer
}

func (o playOption) id() int64 { return o.tg.server.ID }

// playableOn lists the servers userID can play a Library title from, in the
// order the servers are listed: connected, of a kind the player knows,
// keeping the person's sign-in, and having the title. With none, reason
// says why: kind (not a movie or a show), no_server (no server the player knows is
// connected), sign_in (none keeps the person's sign-in), not_found (none
// has it) or server (a server did not answer). A title above a Kid
// account's age limit, or in a Library part hidden from them (view), is not there at all, as on its page.
func (h *Handlers) playableOn(ctx context.Context, titleID int64, view metadata.View, userID int64) ([]playOption, string, error) {
	l, err := h.newPlayLookup(ctx, userID)
	if err != nil {
		return nil, "", err
	}
	return l.options(ctx, titleID, view)
}

// playLookup answers playableOn for one person, title after title, loading
// the servers once and each kind's sign-in at most once (the Library asks
// for a page of titles at a time).
type playLookup struct {
	h       *Handlers
	user    int64
	servers []domain.MediaServer
	signIns map[string]playSignIn
}

type playSignIn struct {
	in   accounts.PlayerSignIn
	kept bool
}

func (h *Handlers) newPlayLookup(ctx context.Context, userID int64) (*playLookup, error) {
	ms, err := enabledServers(ctx, h.Store.Read())
	if err != nil {
		return nil, err
	}
	return &playLookup{h: h, user: userID, servers: ms, signIns: map[string]playSignIn{}}, nil
}

func (l *playLookup) options(ctx context.Context, titleID int64, view metadata.View) ([]playOption, string, error) {
	h, userID := l.h, l.user
	var t mediafiles.Title
	if err := mediafiles.LoadTitle(ctx, h.Store.Read(), titleID, &t); err != nil {
		return nil, "", err
	}
	// A Kid's rating cap and the Library parts hidden from the person (accounts.KidMax).
	if !view.Allows(t.Kind, t.Rating) {
		return nil, "", database.ErrNotFound
	}
	if t.Kind != "movie" && t.Kind != "show" {
		return nil, "kind", nil
	}
	ms, signIns := l.servers, l.signIns
	ids := showIDs(t.SourceIDs)
	reason := "no_server"
	var out []playOption
	for _, m := range ms {
		srv := playServers[m.Kind]
		if srv == nil || m.TokenSecretID == nil {
			continue
		}
		if reason == "no_server" {
			reason = "sign_in"
		}
		si, seen := signIns[m.Kind]
		if !seen && h.Player != nil {
			in, kept, err := h.Player(ctx, m.Kind, userID)
			if err != nil {
				return nil, "", err
			}
			si = playSignIn{in, kept}
			signIns[m.Kind] = si
		}
		if !si.kept {
			continue
		}
		if reason == "sign_in" {
			reason = "not_found"
		}
		if len(ids) == 0 {
			continue
		}
		item, _, err := h.Linker.findItem(ctx, m, t.Kind, ids)
		if err != nil {
			if ctx.Err() != nil {
				return nil, "", ctx.Err()
			}
			log.Printf("player: %s: finding a %s: %v", m.Name, t.Kind, err)
			reason = "server"
			continue
		}
		if item != "" {
			out = append(out, playOption{tg: playerTarget{server: m, item: item, name: t.Name, show: t.Kind == "show", series: item, ids: skipIDs(t)}, in: si.in, srv: srv})
		}
	}
	if len(out) > 0 {
		return out, "", nil
	}
	return nil, reason, nil
}

// playerTitles answers, for many Library titles at once (ids, a comma
// list of at most 500), the ones the signed-in person can play here and,
// for each, the server Play offers first, so the Library shows Play without
// asking title by title. A title that can't be played is left out.
func (h *Handlers) playerTitles(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	var ids []int64
	seen := map[int64]bool{}
	for _, f := range strings.Split(r.URL.Query().Get("ids"), ",") {
		n, err := strconv.ParseInt(strings.TrimSpace(f), 10, 64)
		if err != nil || n <= 0 || seen[n] {
			continue
		}
		seen[n] = true
		ids = append(ids, n)
	}
	if len(ids) == 0 || len(ids) > 500 {
		webserver.FailNoStore(w, http.StatusBadRequest, "send ids: 1 to 500 title ids")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	l, err := h.newPlayLookup(ctx, who.UserID)
	if err != nil {
		internalError(w, err)
		return
	}
	last, kidMax := h.lastPlayServer(ctx, who.UserID), accounts.KidMax(r)
	out := map[string]any{}
	for _, id := range ids {
		opts, _, err := l.options(ctx, id, kidMax)
		if err != nil {
			if ctx.Err() != nil {
				break
			}
			continue
		}
		if first, ok := pickOption(opts, 0, last); ok {
			out[strconv.FormatInt(id, 10)] = map[string]any{"server": first.id(), "kind": first.tg.server.Kind, "name": first.tg.server.Name}
		}
	}
	webserver.WriteJSONNoStore(w, http.StatusOK, map[string]any{"titles": out})
}

// pickOption chooses the server to play from: want when the person asked
// for one (false when it is not among opts), else the one they used last,
// else the first.
func pickOption(opts []playOption, want, last int64) (playOption, bool) {
	for _, o := range opts {
		if want > 0 && o.id() == want || want <= 0 && o.id() == last {
			return o, true
		}
	}
	if want > 0 || len(opts) == 0 {
		return playOption{}, false
	}
	return opts[0], true
}

// playerLastKey (in the links settings group) remembers the server a
// person last played from, so every device offers the same one first.
func playerLastKey(userID int64) string { return "player_last." + strconv.FormatInt(userID, 10) }

// lastPlayServer is the id of the server userID last played from; 0 for none.
func (h *Handlers) lastPlayServer(ctx context.Context, userID int64) int64 {
	n, _ := strconv.ParseInt(database.SettingOr(ctx, h.Store.Read(), watchGroup, playerLastKey(userID), ""), 10, 64)
	return n
}

// keepLastPlayServer remembers the server a play started on; a failure
// only means the Play button offers another one first next time.
func (h *Handlers) keepLastPlayServer(r *http.Request, userID, serverID int64) {
	if h.lastPlayServer(r.Context(), userID) == serverID {
		return
	}
	err := h.Store.Write(r.Context(), func(tx *sql.Tx) error {
		return database.PutSetting(tx, watchGroup, playerLastKey(userID), strconv.FormatInt(serverID, 10), actorOf(r), time.Now().UTC())
	})
	if err != nil {
		log.Printf("player: remembering the server user %d played from: %v", userID, err)
	}
}

// jellyfinPlay plays from Jellyfin: PlaybackInfo for the stream, the
// Sessions reports, ActiveEncodings to stop a transcode.
type jellyfinPlay struct{}

func (jellyfinPlay) position(ctx context.Context, tg playerTarget, in accounts.PlayerSignIn) (int64, int64) {
	return userPosition(ctx, tg, in)
}

func (jellyfinPlay) open(ctx context.Context, w http.ResponseWriter, tg playerTarget, ps *playSession, want playWant) bool {
	return jellyfinOpen(ctx, w, tg, ps, want)
}

func (jellyfinPlay) subtitle(ps *playSession, index int) string { return jellyfinSubtitle(ps, index) }

var jellyfinReports = map[playEvent]string{
	playStarted:  "/Sessions/Playing",
	playProgress: "/Sessions/Playing/Progress",
	playStopped:  "/Sessions/Playing/Stopped",
}

func (jellyfinPlay) report(ctx context.Context, ps *playSession, ev playEvent, pos int64, paused bool, event string) {
	jellyfinReport(ctx, ps, jellyfinReports[ev], pos, paused, event)
}

func (jellyfinPlay) endStream(ps *playSession) { stopEncoding(ps) }

func (jellyfinPlay) sign(in accounts.PlayerSignIn) string { return playerHeader(in) }

func (jellyfinPlay) episodes(ctx context.Context, tg playerTarget, in accounts.PlayerSignIn) ([]playEpisode, error) {
	return jellyfinEpisodes(ctx, tg, in)
}

func (jellyfinPlay) segments(ctx context.Context, ps *playSession) skipTimes {
	return jellyfinSegments(ctx, ps)
}

func (jellyfinPlay) trickplay(ctx context.Context, ps *playSession) (trickplayInfo, bool) {
	return jellyfinTrickplay(ctx, ps)
}

func (jellyfinPlay) tile(ps *playSession, width, n int) string { return jellyfinTile(ps, width, n) }
