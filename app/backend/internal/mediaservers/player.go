package mediaservers

// HolyArrsDev: the built-in player (movies and shows, through a connected Jellyfin).
// Shows play episode by episode: player_episodes.go.
// This file: the plays hub, the routes, and whether a title can play here;
// player_start.go starts a play, player_relay.go relays it, and
// player_reports.go reports and ends it.
//
// Play asks the person's own Jellyfin sign-in (kept from My account, see
// accounts.JellyfinPlayer) for a stream of the movie, so their library
// limits apply, and HolyArrs relays it: the browser only ever talks to
// HolyArrs, the sign-in never reaches it, and people who play need no
// route to Jellyfin of their own.
//
//	GET  /api/v1/player/titles/{id}             can I play this title here? (a show: ?season=&episode=, else my next one)
//	POST /api/v1/player/titles/{id}/start       start: a play id and its playlist address (a show: season, episode)
//	GET  /api/v1/player/plays/{play}/master.m3u8      the relayed master playlist
//	GET  /api/v1/player/plays/{play}/part/{n}         one address from a relayed playlist
//	GET  /api/v1/player/plays/{play}/file             the file as it is (direct play, step 4), by ranges
//	POST /api/v1/player/plays/{play}/progress         where it is (every ~10 s, on pause and seek)
//	POST /api/v1/player/plays/{play}/stop             end it: Jellyfin stops transcoding
//
// Step 3: HolyArrs reports the play to Jellyfin as its own apps do (Playing
// at the start, Progress while it plays, Stopped with the last position), so
// Jellyfin keeps the person's resume point and marks the movie watched near
// its end; GET titles/{id} answers their resume point to offer it.
//
// Playlists are rewritten as the trailer relay does: every address in them
// becomes part/{n}, a number into the play's own list, so the browser never
// names a path on the server and nothing outside the server's own address
// is ever fetched. The api key Jellyfin writes into its addresses is taken
// out; HolyArrs signs each relayed request in the Authorization header.

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/accounts"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/database"
	domain "github.com/HolyArrs/holyarrs/app/backend/internal/core/model"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

const (
	playerPerPerson = 2                // plays one person may have going; a new one ends their oldest
	playerActive    = 6                // plays the whole install may have going
	playerIdle      = 2 * time.Minute  // a play with no request this long is ended
	playerRequest   = 3 * time.Minute  // one relayed request, start to end (a segment may wait on the transcode)
	playerMaxList   = 4 << 20          // one playlist
	playerMaxPart   = 256 << 20        // one segment
	playerMaxAddrs  = 20000            // addresses one play keeps
	playerBitrate   = 20_000_000       // the most a transcoded stream may use, in bits a second
	playerDirectMax = 200_000_000      // the most a file played as it is may use (any Blu-ray file)
	playerFileIdle  = 2 * time.Minute  // a played-as-is file's answer with nothing sent this long is ended
	playerStartWait = 30 * time.Second // finding the movie and asking for its stream
)

// PlayerSignInFunc gives the Jellyfin sign-in kept for a person's player
// (accounts.Auth.JellyfinPlayer).
type PlayerSignInFunc func(ctx context.Context, kind string, userID int64) (accounts.PlayerSignIn, bool, error)

// playSession is one movie being played by one person.
type playSession struct {
	id       string
	user     int64
	server   domain.MediaServer
	srv      playServer // how to talk to that kind of server
	in       accounts.PlayerSignIn
	item     string
	source   string     // Jellyfin's MediaSourceId
	runtime  int64      // the movie's length in ticks (10,000,000 a second)
	position int64      // where it was last reported, in ticks
	session  string     // Jellyfin's PlaySessionId
	master   string     // the master playlist's full address, without the api key
	file     string     // when played as it is (direct play): the file's address; master is then ""
	skip     *playSkip  // what finds its skip times (player_skip.go)
	tracks   playTracks // its audio and subtitle tracks (player_tracks.go)
	audio    int        // the audio track playing (-1: none), for the reports
	subtitle int        // the subtitle track showing (-1: none), for the reports
	addrs    []string
	index    map[string]int
	started  time.Time
	last     time.Time
	inFlight int
}

// players keeps the plays going, by id.
type players struct {
	mu    sync.Mutex
	plays map[string]*playSession
}

func (p *players) add(ps *playSession) (ended []*playSession, err error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := time.Now()
	if p.plays == nil {
		p.plays = map[string]*playSession{}
	}
	ended = p.sweepLocked(now)
	var mine []*playSession
	for _, o := range p.plays {
		if o.user == ps.user {
			mine = append(mine, o)
		}
	}
	for len(mine) >= playerPerPerson {
		old := mine[0]
		for _, o := range mine[1:] {
			if o.last.Before(old.last) {
				old = o
			}
		}
		delete(p.plays, old.id)
		ended = append(ended, old)
		mine = slicesWithout(mine, old)
	}
	if len(p.plays) >= playerActive {
		return ended, errPlayersBusy
	}
	ps.started, ps.last = now, now
	p.plays[ps.id] = ps
	return ended, nil
}

func slicesWithout(in []*playSession, drop *playSession) []*playSession {
	out := in[:0]
	for _, o := range in {
		if o != drop {
			out = append(out, o)
		}
	}
	return out
}

// sweepLocked drops the plays nobody asked anything of for playerIdle.
func (p *players) sweepLocked(now time.Time) []*playSession {
	var ended []*playSession
	for id, o := range p.plays {
		if o.inFlight == 0 && now.Sub(o.last) > playerIdle {
			delete(p.plays, id)
			ended = append(ended, o)
		}
	}
	return ended
}

var (
	errPlayersBusy = errors.New("busy")
	errNoPlay      = errors.New("no such play")
)

// begin marks a request on the person's play.
func (p *players) begin(user int64, id string) (*playSession, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	ps := p.plays[id]
	if ps == nil || ps.user != user {
		return nil, errNoPlay
	}
	ps.inFlight++
	ps.last = time.Now()
	return ps, nil
}

func (p *players) done(ps *playSession) {
	p.mu.Lock()
	defer p.mu.Unlock()
	ps.inFlight--
	ps.last = time.Now()
}

// remove ends the person's play; nil when it is not theirs or gone.
func (p *players) remove(user int64, id string) *playSession {
	p.mu.Lock()
	defer p.mu.Unlock()
	ps := p.plays[id]
	if ps == nil || ps.user != user {
		return nil
	}
	delete(p.plays, id)
	return ps
}

// number gives an address of the play its number, adding it once.
func (p *players) number(ps *playSession, addr string) (int, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if n, ok := ps.index[addr]; ok {
		return n, true
	}
	if len(ps.addrs) >= playerMaxAddrs {
		return 0, false
	}
	if ps.index == nil {
		ps.index = map[string]int{}
	}
	ps.addrs = append(ps.addrs, addr)
	ps.index[addr] = len(ps.addrs) - 1
	return len(ps.addrs) - 1, true
}

func (p *players) address(ps *playSession, n int) (string, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if n < 0 || n >= len(ps.addrs) {
		return "", false
	}
	return ps.addrs[n], true
}

func (h *Handlers) playerRoutes(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/player/titles", h.playerTitles)                           // Which of many Library titles I can play here, and from where
	m.HandleFunc("GET /api/v1/player/titles/{id}", h.playerTitle)                       // Can this title play here, and where did I stop it
	m.HandleFunc("POST /api/v1/player/titles/{id}/start", h.playerStart)                // Start playing a movie: direct play or a transcode
	m.HandleFunc("GET /api/v1/player/plays/{play}/master.m3u8", h.playerMaster)         // A transcoded play's relayed master playlist
	m.HandleFunc("GET /api/v1/player/plays/{play}/part/{n}", h.playerPart)              // One relayed playlist or segment of a play
	m.HandleFunc("POST /api/v1/player/plays/{play}/progress", h.playerProgress)         // Where a play is, reported to the media server
	m.HandleFunc("GET /api/v1/player/plays/{play}/file", h.playerFile)                  // A direct-played file, relayed by ranges
	m.HandleFunc("POST /api/v1/player/plays/{play}/stop", h.playerStop)                 // End a play and its transcode
	m.HandleFunc("GET /api/v1/player/plays/{play}/skip", h.playerSkip)                  // Where an episode's intro, recap and credits are
	m.HandleFunc("GET /api/v1/player/plays/{play}/subtitles/{index}", h.playerSubtitle) // A play's text subtitle track as WebVTT
	m.HandleFunc("GET /api/v1/player/plays/{play}/trickplay", h.playerTrickplay)        // How a play's preview frames lie in their tile pictures
	m.HandleFunc("GET /api/v1/player/plays/{play}/trickplay/{width}/{n}", h.playerTile) // One tile picture of a play's preview frames
	m.HandleFunc("GET /api/v1/player/speed", h.playerSpeed)                             // Noise to time the connection by, for Quality
	m.HandleFunc("GET /api/v1/settings/skip-times", h.getSkipTimes)                     // Is a TheIntroDB key saved for the player's skip times
	m.HandleFunc("PUT /api/v1/settings/skip-times", h.putSkipTimes)                     // Save or remove the TheIntroDB key
	m.HandleFunc("POST /api/v1/settings/skip-times/test", h.testSkipTimes)              // Check a TheIntroDB key
	h.introDB = newIntroDB(h.Vault, func() bool { return h.MetadataOff != nil && h.MetadataOff() })
}

// failPlayer answers an error with a reason the web app can word:
// sign_in (no kept Jellyfin sign-in, or Jellyfin refused it), no_server,
// not_found (no Jellyfin server has the movie), kind (not a movie),
// busy, server (Jellyfin failed).
func failPlayer(w http.ResponseWriter, code int, reason, msg string) {
	webserver.WriteJSONNoStore(w, code, map[string]string{"error": msg, "reason": reason})
}

// playerTarget is where a title plays: the first switched-on Jellyfin
// server with a key that has it, and its item id there (a show's series id,
// then the episode's once one is picked).
type playerTarget struct {
	server domain.MediaServer
	item   string
	name   string
	show   bool
	series string            // a show's id on the server (item becomes the episode's)
	ids    map[string]string // the Library title's source ids
	season int               // the episode picked, once picked
	number int
}

// playerTitle answers whether the signed-in person can play a Library
// title here: the servers they can play it from (each with their resume
// point there), the one Play offers first (server: the one they used last,
// else the first), and that one's resume point; or why not (reason).
func (h *Handlers) playerTitle(w http.ResponseWriter, r *http.Request) {
	id, ok := titleParam(w, r)
	if !ok {
		return
	}
	who, _ := webserver.From(r.Context())
	ctx, cancel := context.WithTimeout(r.Context(), playerStartWait)
	defer cancel()
	opts, reason, err := h.playableOn(ctx, id, accounts.KidMax(r), who.UserID)
	switch {
	case errors.Is(err, database.ErrNotFound):
		webserver.Fail(w, http.StatusNotFound, "no such title")
		return
	case err != nil:
		internalError(w, err)
		return
	case reason != "":
		webserver.WriteJSONNoStore(w, http.StatusOK, map[string]any{"playable": false, "reason": reason})
		return
	}
	// ?server= names the server asked about (the one a play is on), else the one Play offers first.
	want, _ := strconv.ParseInt(r.URL.Query().Get("server"), 10, 64)
	first, _ := pickOption(opts, want, h.lastPlayServer(ctx, who.UserID))
	if first.tg.show {
		h.playerShowTitle(ctx, w, r, opts, first)
		return
	}
	servers := make([]map[string]any, 0, len(opts))
	var resume, runtime int64
	for _, o := range opts {
		// The person's own resume point there; none when it cannot be read.
		at, length := o.srv.position(ctx, o.tg, o.in)
		if o.id() == first.id() {
			resume, runtime = at, length
		}
		servers = append(servers, map[string]any{"id": o.id(), "kind": o.tg.server.Kind, "name": o.tg.server.Name, "resume_ticks": at, "runtime_ticks": length})
	}
	webserver.WriteJSONNoStore(w, http.StatusOK, map[string]any{
		"playable": true, "servers": servers, "server": first.id(), "resume_ticks": resume, "runtime_ticks": runtime,
	})
}
