package mediaservers

// HolyArrsDev: the built-in Jellyfin player, step 2 (movies, transcoded only).
//
// Play asks the person's own Jellyfin sign-in (kept from My account, see
// accounts.JellyfinPlayer) for a stream of the movie, so their library
// limits apply, and HolyArrs relays it: the browser only ever talks to
// HolyArrs, the sign-in never reaches it, and people who play need no
// route to Jellyfin of their own.
//
//	GET  /api/v1/player/titles/{id}             can I play this title here?
//	POST /api/v1/player/titles/{id}/start       start: a play id and its playlist address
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
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/accounts"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/database"
	domain "github.com/HolyArrs/holyarrs/app/backend/internal/core/model"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
	"github.com/HolyArrs/holyarrs/app/backend/internal/mediafiles"
	"github.com/HolyArrs/holyarrs/app/backend/internal/metadata"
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
type PlayerSignInFunc func(ctx context.Context, userID int64) (accounts.PlayerSignIn, bool, error)

// playSession is one movie being played by one person.
type playSession struct {
	id       string
	user     int64
	server   domain.MediaServer
	in       accounts.PlayerSignIn
	item     string
	source   string // Jellyfin's MediaSourceId
	runtime  int64  // the movie's length in ticks (10,000,000 a second)
	position int64  // where it was last reported, in ticks
	session  string // Jellyfin's PlaySessionId
	master   string // the master playlist's full address, without the api key
	file     string // when played as it is (direct play): the file's address; master is then ""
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
	m.HandleFunc("GET /api/v1/player/titles/{id}", h.playerTitle)
	m.HandleFunc("POST /api/v1/player/titles/{id}/start", h.playerStart)
	m.HandleFunc("GET /api/v1/player/plays/{play}/master.m3u8", h.playerMaster)
	m.HandleFunc("GET /api/v1/player/plays/{play}/part/{n}", h.playerPart)
	m.HandleFunc("POST /api/v1/player/plays/{play}/progress", h.playerProgress)
	m.HandleFunc("GET /api/v1/player/plays/{play}/file", h.playerFile)
	m.HandleFunc("POST /api/v1/player/plays/{play}/stop", h.playerStop)
}

// failPlayer answers an error with a reason the web app can word:
// sign_in (no kept Jellyfin sign-in, or Jellyfin refused it), no_server,
// not_found (no Jellyfin server has the movie), kind (not a movie),
// busy, server (Jellyfin failed).
func failPlayer(w http.ResponseWriter, code int, reason, msg string) {
	webserver.WriteJSONNoStore(w, code, map[string]string{"error": msg, "reason": reason})
}

// playerTarget is where a title plays: the first switched-on Jellyfin
// server with a key that has it, and its item id there.
type playerTarget struct {
	server domain.MediaServer
	item   string
	name   string
}

// findPlayable finds the movie on a Jellyfin server; reason says why not.
// A title above a Kid account's age limit (maxRating) is not there at all,
// as on its page: HolyArrs's limit holds whatever Jellyfin's own allows.
func (h *Handlers) findPlayable(ctx context.Context, titleID int64, maxRating string) (playerTarget, string, error) {
	var t mediafiles.Title
	if err := mediafiles.LoadTitle(ctx, h.Store.Read(), titleID, &t); err != nil {
		return playerTarget{}, "", err
	}
	if !metadata.RatingAllows(maxRating, t.Kind, t.Rating) {
		return playerTarget{}, "", database.ErrNotFound
	}
	if t.Kind != "movie" {
		return playerTarget{}, "kind", nil
	}
	ms, err := enabledServers(ctx, h.Store.Read())
	if err != nil {
		return playerTarget{}, "", err
	}
	ids := showIDs(t.SourceIDs)
	reason := "no_server"
	for _, m := range ms {
		if m.Kind != "jellyfin" || m.TokenSecretID == nil {
			continue
		}
		reason = "not_found"
		if len(ids) == 0 {
			continue
		}
		item, _, err := h.Linker.findItem(ctx, m, t.Kind, ids)
		if err != nil {
			if ctx.Err() != nil {
				return playerTarget{}, "", ctx.Err()
			}
			log.Printf("player: %s: finding a movie: %v", m.Name, err)
			reason = "server"
			continue
		}
		if item != "" {
			return playerTarget{server: m, item: item, name: t.Name}, "", nil
		}
	}
	return playerTarget{}, reason, nil
}

// playerTitle answers whether the signed-in person can play a Library
// title here: playable, or why not (reason).
func (h *Handlers) playerTitle(w http.ResponseWriter, r *http.Request) {
	id, ok := titleParam(w, r)
	if !ok {
		return
	}
	who, _ := webserver.From(r.Context())
	ctx, cancel := context.WithTimeout(r.Context(), playerStartWait)
	defer cancel()
	if h.Player == nil {
		webserver.WriteJSONNoStore(w, http.StatusOK, map[string]any{"playable": false, "reason": "sign_in"})
		return
	}
	in, kept, err := h.Player(ctx, who.UserID)
	if err != nil {
		internalError(w, err)
		return
	} else if !kept {
		webserver.WriteJSONNoStore(w, http.StatusOK, map[string]any{"playable": false, "reason": "sign_in"})
		return
	}
	tg, reason, err := h.findPlayable(ctx, id, accounts.KidMax(r))
	switch {
	case errors.Is(err, database.ErrNotFound):
		webserver.Fail(w, http.StatusNotFound, "no such title")
	case err != nil:
		internalError(w, err)
	case reason != "":
		webserver.WriteJSONNoStore(w, http.StatusOK, map[string]any{"playable": false, "reason": reason})
	default:
		// The person's own resume point on Jellyfin; none when it cannot be read.
		resume, runtime := userPosition(ctx, tg, in)
		webserver.WriteJSONNoStore(w, http.StatusOK, map[string]any{"playable": true, "resume_ticks": resume, "runtime_ticks": runtime})
	}
}

// userPosition reads the person's resume point and the movie's length on
// Jellyfin with their own sign-in; zeros when it cannot be read.
func userPosition(ctx context.Context, tg playerTarget, in accounts.PlayerSignIn) (resume, runtime int64) {
	q := url.Values{"userId": {in.AccountID}}
	res, err := playerFetch(ctx, tg.server, in, http.MethodGet, strings.TrimRight(tg.server.URL, "/")+"/Items/"+url.PathEscape(tg.item)+"?"+q.Encode(), nil)
	if err != nil {
		return 0, 0
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return 0, 0
	}
	var it struct {
		RunTimeTicks int64 `json:"RunTimeTicks"`
		UserData     struct {
			PlaybackPositionTicks int64 `json:"PlaybackPositionTicks"`
		} `json:"UserData"`
	}
	if json.NewDecoder(io.LimitReader(res.Body, maxAnswer)).Decode(&it) != nil {
		return 0, 0
	}
	return max(it.UserData.PlaybackPositionTicks, 0), max(it.RunTimeTicks, 0)
}

// playbackInfo is the part of Jellyfin's PlaybackInfo answer the player reads.
type playbackInfo struct {
	MediaSources []struct {
		ID                 string `json:"Id"`
		RunTimeTicks       int64  `json:"RunTimeTicks"`
		TranscodingURL     string `json:"TranscodingUrl"`
		SupportsDirectPlay bool   `json:"SupportsDirectPlay"`
		Container          string `json:"Container"`
		ETag               string `json:"ETag"`
	} `json:"MediaSources"`
	PlaySessionID string `json:"PlaySessionId"`
	ErrorCode     string `json:"ErrorCode"`
}

// playbackRequest asks for a transcoded HLS stream only (step 2): H.264 and
// AAC in TS segments, two audio channels, any browser plays it. Direct play
// and direct stream are off, so a file a browser could play as it is is
// still repackaged (copied, not re-encoded) into the same kind of stream.
//
// It carries no start time, even on a resume: the player asks for the segment
// at the resume point, and Jellyfin starts that segment the way it does for a
// seek. Given a start time, Jellyfin starts ffmpeg at that exact point rather
// than at a segment's start, and with the video copied (an H.264 file) the
// first segment's frames then don't line up with the playlist and browsers
// show black.
func playbackRequest(userID string) []byte {
	b, _ := json.Marshal(map[string]any{
		"UserId":              userID,
		"MaxStreamingBitrate": playerBitrate,
		"EnableDirectPlay":    false,
		"EnableDirectStream":  false,
		"EnableTranscoding":   true,
		"AutoOpenLiveStream":  true,
		"DeviceProfile": map[string]any{
			"MaxStreamingBitrate": playerBitrate,
			"DirectPlayProfiles":  []any{},
			"TranscodingProfiles": []any{map[string]any{
				"Container": "ts", "Type": "Video", "VideoCodec": "h264", "AudioCodec": "aac", "Context": "Streaming",
				"Protocol": "hls", "MaxAudioChannels": "2", "MinSegments": "1", "BreakOnNonKeyFrames": true,
			}},
			"ContainerProfiles": []any{},
			"CodecProfiles":     []any{},
			"SubtitleProfiles":  []any{map[string]any{"Format": "vtt", "Method": "External"}},
		},
	})
	return b
}

// browserCan is what the browser says it plays as it is (step 4): only
// codecs on these lists are passed on, in MP4 files (the one container every
// browser plays with seeking). H.264 at 8 bits only: browsers don't play
// 10-bit H.264.
type browserCan struct {
	Video []string `json:"video"`
	Audio []string `json:"audio"`
}

var (
	directVideo = map[string]bool{"h264": true}
	directAudio = map[string]bool{"aac": true, "mp3": true, "opus": true, "flac": true, "ac3": true, "eac3": true}
)

// codecList keeps the known codecs of a browser's list, in order, once each.
func codecList(in []string, known map[string]bool) string {
	var out []string
	seen := map[string]bool{}
	for _, c := range in {
		c = strings.ToLower(strings.TrimSpace(c))
		if known[c] && !seen[c] {
			seen[c] = true
			out = append(out, c)
		}
	}
	return strings.Join(out, ",")
}

// directRequest asks only whether the file plays as it is in this browser:
// transcoding off, so Jellyfin answers SupportsDirectPlay and no stream. It
// returns nil when the browser can play nothing as it is.
func directRequest(userID string, can browserCan) []byte {
	video, audio := codecList(can.Video, directVideo), codecList(can.Audio, directAudio)
	if video == "" || audio == "" {
		return nil
	}
	b, _ := json.Marshal(map[string]any{
		"UserId":              userID,
		"MaxStreamingBitrate": playerDirectMax,
		"EnableDirectPlay":    true,
		"EnableDirectStream":  false,
		"EnableTranscoding":   false,
		"AutoOpenLiveStream":  true,
		"DeviceProfile": map[string]any{
			"MaxStreamingBitrate": playerDirectMax,
			"DirectPlayProfiles": []any{map[string]any{
				"Container": "mp4,m4v", "Type": "Video", "VideoCodec": video, "AudioCodec": audio,
			}},
			"TranscodingProfiles": []any{},
			"ContainerProfiles":   []any{},
			"CodecProfiles": []any{map[string]any{
				"Type": "Video", "Codec": "h264",
				"Conditions": []any{
					map[string]any{"Condition": "LessThanEqual", "Property": "VideoBitDepth", "Value": "8", "IsRequired": false},
					map[string]any{"Condition": "EqualsAny", "Property": "VideoRangeType", "Value": "SDR", "IsRequired": false},
				},
			}},
			"SubtitleProfiles": []any{map[string]any{"Format": "vtt", "Method": "External"}},
		},
	})
	return b
}

// askPlayback sends one PlaybackInfo request; it fails the request itself
// (and answers false) when the server refuses or can't be read.
func askPlayback(ctx context.Context, w http.ResponseWriter, tg playerTarget, in accounts.PlayerSignIn, body []byte) (playbackInfo, bool) {
	var pi playbackInfo
	base := strings.TrimRight(tg.server.URL, "/")
	q := url.Values{"userId": {in.AccountID}}
	res, err := playerFetch(ctx, tg.server, in, http.MethodPost, base+"/Items/"+url.PathEscape(tg.item)+"/PlaybackInfo?"+q.Encode(), body)
	if err != nil {
		log.Printf("player: %s: asking for a stream: %v", tg.server.Name, err)
		failPlayer(w, http.StatusBadGateway, "server", "the Jellyfin server did not answer")
		return pi, false
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == http.StatusUnauthorized:
		failPlayer(w, http.StatusConflict, "sign_in", "Jellyfin refused your sign-in: reconnect Jellyfin in My account")
		return pi, false
	case res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusForbidden:
		failPlayer(w, http.StatusNotFound, "not_found", "this movie is not in your Jellyfin libraries")
		return pi, false
	case res.StatusCode/100 != 2:
		log.Printf("player: %s: asking for a stream: the server answered %d", tg.server.Name, res.StatusCode)
		failPlayer(w, http.StatusBadGateway, "server", "the Jellyfin server could not start this movie")
		return pi, false
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, maxAnswer)).Decode(&pi); err != nil {
		failPlayer(w, http.StatusBadGateway, "server", "the Jellyfin server's answer could not be read")
		return pi, false
	}
	return pi, true
}

// directFile is the address of a media source's file as it is, as
// Jellyfin's web app asks for it.
func directFile(base, item, source, session, device, tag string) string {
	q := url.Values{"static": {"true"}, "mediaSourceId": {source}, "deviceId": {device}}
	if session != "" {
		q.Set("playSessionId", session)
	}
	if tag != "" {
		q.Set("Tag", tag)
	}
	return base + "/Videos/" + url.PathEscape(item) + "/stream?" + q.Encode()
}

// playerStart starts a movie for the signed-in person: their kept Jellyfin
// sign-in asks the server for a stream, and HolyArrs keeps a play that
// relays it.
func (h *Handlers) playerStart(w http.ResponseWriter, r *http.Request) {
	id, ok := titleParam(w, r)
	if !ok {
		return
	}
	who, _ := webserver.From(r.Context())
	// Where to start, in ticks (a resume point); none or a bad body starts at the beginning.
	// can: what the browser plays as it is; without it (or with "transcode")
	// the movie is transcoded, as in step 2.
	var body struct {
		StartTicks int64       `json:"start_ticks"`
		Can        *browserCan `json:"can"`
		Transcode  bool        `json:"transcode"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&body)
	start := max(body.StartTicks, 0)
	ctx, cancel := context.WithTimeout(r.Context(), playerStartWait)
	defer cancel()
	if h.Player == nil {
		failPlayer(w, http.StatusConflict, "sign_in", "link Jellyfin in My account and keep it for playing here")
		return
	}
	in, kept, err := h.Player(ctx, who.UserID)
	if err != nil {
		internalError(w, err)
		return
	}
	if !kept {
		failPlayer(w, http.StatusConflict, "sign_in", "link Jellyfin in My account and keep it for playing here")
		return
	}
	tg, reason, err := h.findPlayable(ctx, id, accounts.KidMax(r))
	switch {
	case errors.Is(err, database.ErrNotFound):
		webserver.Fail(w, http.StatusNotFound, "no such title")
		return
	case err != nil:
		internalError(w, err)
		return
	case reason == "kind":
		failPlayer(w, http.StatusConflict, reason, "only movies play here for now")
		return
	case reason == "no_server":
		failPlayer(w, http.StatusConflict, reason, "no Jellyfin server is connected")
		return
	case reason == "server":
		failPlayer(w, http.StatusBadGateway, reason, "the Jellyfin server did not answer")
		return
	case reason != "":
		failPlayer(w, http.StatusNotFound, reason, "Jellyfin does not have this movie yet")
		return
	}
	base := strings.TrimRight(tg.server.URL, "/")
	ps := &playSession{id: playID(), user: who.UserID, server: tg.server, in: in, item: tg.item}
	// Played as it is when the browser can (step 4), else transcoded.
	if req := directRequest(in.AccountID, deref(body.Can)); req != nil && !body.Transcode {
		pi, ok := askPlayback(ctx, w, tg, in, req)
		if !ok {
			return
		}
		if len(pi.MediaSources) > 0 && pi.MediaSources[0].SupportsDirectPlay && pi.ErrorCode == "" {
			src := pi.MediaSources[0]
			ps.source, ps.runtime, ps.session = src.ID, src.RunTimeTicks, pi.PlaySessionID
			ps.file = directFile(base, tg.item, src.ID, pi.PlaySessionID, in.DeviceID, src.ETag)
		}
	}
	if ps.file == "" {
		pi, ok := askPlayback(ctx, w, tg, in, playbackRequest(in.AccountID))
		if !ok {
			return
		}
		if pi.ErrorCode != "" || len(pi.MediaSources) == 0 || pi.MediaSources[0].TranscodingURL == "" {
			log.Printf("player: %s: no stream offered (%s)", tg.server.Name, pi.ErrorCode)
			failPlayer(w, http.StatusBadGateway, "server", "the Jellyfin server offered no stream for this movie")
			return
		}
		src := pi.MediaSources[0]
		// The stream address is a path under the server's own address (as
		// Jellyfin's web app joins it), even when that address has a path.
		ref := src.TranscodingURL
		if strings.HasPrefix(ref, "/") {
			ref = base + ref
		}
		master, ok := serverAddress(base, ref)
		if !ok {
			failPlayer(w, http.StatusBadGateway, "server", "the Jellyfin server offered a stream somewhere else")
			return
		}
		ps.source, ps.runtime, ps.session, ps.master = src.ID, src.RunTimeTicks, pi.PlaySessionID, withoutStartTime(master)
	}
	if ps.runtime > 0 && start >= ps.runtime {
		start = 0
	}
	ps.position = start
	ended, err := h.plays.add(ps)
	for _, o := range ended {
		go endPlay(o, o.position)
	}
	if err != nil {
		go stopEncoding(ps)
		failPlayer(w, http.StatusTooManyRequests, "busy", "too many movies are playing on this server; try again soon")
		return
	}
	go report(ps, "/Sessions/Playing", start, false, "")
	addr, method := "/master.m3u8", "transcode"
	if ps.file != "" {
		addr, method = "/file", "direct"
	}
	webserver.WriteJSONNoStore(w, http.StatusOK, map[string]any{
		"play":          ps.id,
		"url":           webserver.URLBaseFrom(r.Context()) + "/api/v1/player/plays/" + ps.id + addr,
		"method":        method,
		"title":         tg.name,
		"runtime_ticks": ps.runtime,
		"start_ticks":   start,
	})
}

func deref(c *browserCan) browserCan {
	if c == nil {
		return browserCan{}
	}
	return *c
}

// titleParam reads the Library title id in the address.
func titleParam(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		webserver.Fail(w, http.StatusNotFound, "no such title")
		return 0, false
	}
	return id, true
}

func playID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// serverAddress makes ref (a path the server gave, or a full address) a
// full address on the server at base, without the api key; ok is false
// for anything off the server.
func serverAddress(base, ref string) (string, bool) {
	b, err := url.Parse(base + "/")
	if err != nil {
		return "", false
	}
	u, err := b.Parse(strings.TrimSpace(ref))
	if err != nil || u.Scheme != b.Scheme || !strings.EqualFold(u.Host, b.Host) || u.User != nil {
		return "", false
	}
	if !strings.HasPrefix(u.Path, strings.TrimRight(b.Path, "/")+"/") {
		return "", false
	}
	q := u.Query()
	for k := range q {
		if lk := strings.ToLower(k); lk == "apikey" || lk == "api_key" {
			q.Del(k)
		}
	}
	u.RawQuery, u.Fragment = q.Encode(), ""
	return u.String(), true
}

// withoutStartTime drops a start time from a stream address (see
// playbackRequest), so every segment starts at its own place in the movie.
func withoutStartTime(addr string) string {
	u, err := url.Parse(addr)
	if err != nil {
		return addr
	}
	q := u.Query()
	for k := range q {
		if strings.EqualFold(k, "StartTimeTicks") {
			q.Del(k)
		}
	}
	u.RawQuery = q.Encode()
	return u.String()
}

// playerHeader signs a relayed request as the person's player device.
func playerHeader(in accounts.PlayerSignIn) string {
	return fmt.Sprintf(`MediaBrowser Client="HolyArrs", Device=%q, DeviceId=%q, Version="1", Token=%q`, in.Device, in.DeviceID, in.Token)
}

// playerClient is the media server client with no overall time limit (a
// segment streams for as long as it takes; the request's context ends it).
func playerClient(m domain.MediaServer) *http.Client {
	c := client(m)
	c.Timeout = 0
	return c
}

// playerFetch sends one request as the person's player to the server.
func playerFetch(ctx context.Context, m domain.MediaServer, in accounts.PlayerSignIn, method, addr string, body []byte) (*http.Response, error) {
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, addr, rd)
	if err != nil {
		return nil, ErrURL
	}
	req.Header.Set("Authorization", playerHeader(in))
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := playerClient(m).Do(req)
	if err != nil {
		return nil, withoutAddress(err)
	}
	return res, nil
}

// stopEncoding tells Jellyfin the play is over, so its transcode stops
// (and its files in the transcode folder go).
func stopEncoding(ps *playSession) {
	if ps.file != "" {
		return // nothing was transcoded
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	q := url.Values{"DeviceId": {ps.in.DeviceID}}
	if ps.session != "" {
		q.Set("PlaySessionId", ps.session)
	}
	res, err := playerFetch(ctx, ps.server, ps.in, http.MethodDelete, strings.TrimRight(ps.server.URL, "/")+"/Videos/ActiveEncodings?"+q.Encode(), nil)
	if err != nil {
		log.Printf("player: %s: stopping a transcode: %v", ps.server.Name, err)
		return
	}
	_ = res.Body.Close()
}

func (h *Handlers) playerMaster(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	ps, err := h.plays.begin(who.UserID, r.PathValue("play"))
	if err != nil {
		webserver.FailNoStore(w, http.StatusNotFound, "no such play")
		return
	}
	defer h.plays.done(ps)
	h.relay(w, r, ps, ps.master)
}

func (h *Handlers) playerPart(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	ps, err := h.plays.begin(who.UserID, r.PathValue("play"))
	if err != nil {
		webserver.FailNoStore(w, http.StatusNotFound, "no such play")
		return
	}
	defer h.plays.done(ps)
	n, err := strconv.Atoi(r.PathValue("n"))
	addr, ok := h.plays.address(ps, n)
	if err != nil || !ok {
		webserver.FailNoStore(w, http.StatusNotFound, "no such part")
		return
	}
	h.relay(w, r, ps, addr)
}

// relay fetches one address of the play and passes it on: a playlist
// rewritten, anything else streamed as it arrives, never stored.
func (h *Handlers) relay(w http.ResponseWriter, r *http.Request, ps *playSession, addr string) {
	ctx, cancel := context.WithTimeout(r.Context(), playerRequest)
	defer cancel()
	res, err := playerFetch(ctx, ps.server, ps.in, http.MethodGet, addr, nil)
	if err != nil {
		if r.Context().Err() == nil {
			log.Printf("player: %s: relaying: %v", ps.server.Name, err)
		}
		webserver.FailNoStore(w, http.StatusBadGateway, "the Jellyfin server did not answer")
		return
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		webserver.FailNoStore(w, http.StatusBadGateway, "the Jellyfin server answered "+strconv.Itoa(res.StatusCode))
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if isPlayerList(addr, res.Header.Get("Content-Type")) {
		body, err := io.ReadAll(io.LimitReader(res.Body, playerMaxList+1))
		if err != nil || len(body) > playerMaxList {
			webserver.FailNoStore(w, http.StatusBadGateway, "the playlist could not be read")
			return
		}
		out, err := h.rewritePlayerList(ps, addr, body)
		if err != nil {
			log.Printf("player: %s: playlist: %v", ps.server.Name, err)
			webserver.FailNoStore(w, http.StatusBadGateway, "the playlist could not be read")
			return
		}
		w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
		_, _ = w.Write(out)
		return
	}
	ct := strings.ToLower(res.Header.Get("Content-Type"))
	if !strings.HasPrefix(ct, "video/") && !strings.HasPrefix(ct, "audio/") && !strings.HasPrefix(ct, "text/vtt") {
		ct = "application/octet-stream"
	}
	if res.ContentLength > playerMaxPart {
		webserver.FailNoStore(w, http.StatusBadGateway, "segment too large")
		return
	}
	w.Header().Set("Content-Type", ct)
	if res.ContentLength >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(res.ContentLength, 10))
	}
	rc := http.NewResponseController(w)
	_ = rc.SetWriteDeadline(time.Now().Add(playerRequest))
	w.WriteHeader(http.StatusOK)
	buf := make([]byte, 64<<10)
	var sent int64
	for sent < playerMaxPart {
		k, err := res.Body.Read(buf)
		if k > 0 {
			if _, werr := w.Write(buf[:k]); werr != nil {
				return
			}
			sent += int64(k)
			_ = rc.Flush()
		}
		if err != nil {
			return
		}
	}
}

// method is how Jellyfin is told the play reaches the browser.
func (ps *playSession) method() string {
	if ps.file != "" {
		return "DirectPlay"
	}
	return "Transcode"
}

// playerFile relays a file played as it is: the browser's range is passed
// on and Jellyfin's partial answer passed back, so seeking is the browser
// asking for another range. It has no size or overall time limit (a film
// is large and may stream for hours); an answer that sends nothing for
// playerFileIdle (a long pause) ends, and the browser asks again.
func (h *Handlers) playerFile(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	ps, err := h.plays.begin(who.UserID, r.PathValue("play"))
	if err != nil {
		webserver.FailNoStore(w, http.StatusNotFound, "no such play")
		return
	}
	defer h.plays.done(ps)
	if ps.file == "" {
		webserver.FailNoStore(w, http.StatusNotFound, "no such part")
		return
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, ps.file, nil)
	if err != nil {
		webserver.FailNoStore(w, http.StatusBadGateway, "the Jellyfin server did not answer")
		return
	}
	req.Header.Set("Authorization", playerHeader(ps.in))
	for _, k := range []string{"Range", "If-Range"} {
		if v := r.Header.Get(k); v != "" {
			req.Header.Set(k, v)
		}
	}
	res, err := playerClient(ps.server).Do(req)
	if err != nil {
		if r.Context().Err() == nil {
			log.Printf("player: %s: relaying a file: %v", ps.server.Name, err)
		}
		webserver.FailNoStore(w, http.StatusBadGateway, "the Jellyfin server did not answer")
		return
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == http.StatusRequestedRangeNotSatisfiable:
		if v := res.Header.Get("Content-Range"); v != "" {
			w.Header().Set("Content-Range", v)
		}
		w.WriteHeader(res.StatusCode)
		return
	case res.StatusCode != http.StatusOK && res.StatusCode != http.StatusPartialContent:
		webserver.FailNoStore(w, http.StatusBadGateway, "the Jellyfin server answered "+strconv.Itoa(res.StatusCode))
		return
	}
	ct := strings.ToLower(res.Header.Get("Content-Type"))
	if !strings.HasPrefix(ct, "video/") && !strings.HasPrefix(ct, "audio/") {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Accept-Ranges", "bytes")
	for _, k := range []string{"Content-Range", "Content-Length", "Last-Modified", "ETag"} {
		if v := res.Header.Get(k); v != "" {
			w.Header().Set(k, v)
		}
	}
	rc := http.NewResponseController(w)
	_ = rc.SetWriteDeadline(time.Now().Add(playerFileIdle))
	w.WriteHeader(res.StatusCode)
	buf := make([]byte, 256<<10)
	for {
		k, err := res.Body.Read(buf)
		if k > 0 {
			_ = rc.SetWriteDeadline(time.Now().Add(playerFileIdle))
			if _, werr := w.Write(buf[:k]); werr != nil {
				return
			}
			_ = rc.Flush()
		}
		if err != nil {
			return
		}
	}
}

// isPlayerList says whether an address or answer is an HLS playlist.
func isPlayerList(addr, contentType string) bool {
	ct := strings.ToLower(contentType)
	if strings.Contains(ct, "mpegurl") {
		return true
	}
	if u, err := url.Parse(addr); err == nil {
		return strings.HasSuffix(strings.ToLower(u.Path), ".m3u8")
	}
	return false
}

var playerURI = regexp.MustCompile(`URI="([^"]*)"`)

// rewritePlayerList turns every address in a playlist read from addr into
// part/{n} of the play. Any address off the server fails the whole list.
func (h *Handlers) rewritePlayerList(ps *playSession, addr string, body []byte) ([]byte, error) {
	if !bytes.HasPrefix(bytes.TrimSpace(body), []byte("#EXTM3U")) {
		return nil, errors.New("not a playlist")
	}
	from, err := url.Parse(addr)
	if err != nil {
		return nil, err
	}
	base := strings.TrimRight(ps.server.URL, "/")
	swap := func(ref string) (string, error) {
		u, err := from.Parse(strings.TrimSpace(ref))
		if err != nil {
			return "", errors.New("a bad address")
		}
		abs, ok := serverAddress(base, u.String())
		if !ok {
			return "", errors.New("an address off the server")
		}
		n, ok := h.plays.number(ps, abs)
		if !ok {
			return "", errors.New("too many addresses")
		}
		// Relative to master.m3u8 (and to part/{n}, one level down), so the
		// browser stays inside this play.
		if addr == ps.master {
			return "part/" + strconv.Itoa(n), nil
		}
		return strconv.Itoa(n), nil
	}
	var out bytes.Buffer
	// The last line's own end is not one more (empty) line.
	for _, line := range strings.Split(strings.TrimRight(string(body), "\r\n"), "\n") {
		line = strings.TrimRight(line, "\r")
		t := strings.TrimSpace(line)
		switch {
		case t == "":
		case strings.HasPrefix(t, "#"):
			var bad error
			line = playerURI.ReplaceAllStringFunc(line, func(m string) string {
				s, err := swap(playerURI.FindStringSubmatch(m)[1])
				if err != nil {
					bad = err
					return m
				}
				return `URI="` + s + `"`
			})
			if bad != nil {
				return nil, bad
			}
		default:
			s, err := swap(t)
			if err != nil {
				return nil, err
			}
			line = s
		}
		out.WriteString(line)
		out.WriteByte('\n')
	}
	return out.Bytes(), nil
}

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
	event := ""
	switch body.Event {
	case "pause", "unpause", "timeupdate":
		event = body.Event
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	reportCtx(ctx, ps, "/Sessions/Playing/Progress", pos, body.Paused, event)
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

// report sends one playback report (Playing, Playing/Progress or
// Playing/Stopped) as the person's player; failures are only logged.
func report(ps *playSession, path string, pos int64, paused bool, event string) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	reportCtx(ctx, ps, path, pos, paused, event)
}

func reportCtx(ctx context.Context, ps *playSession, path string, pos int64, paused bool, event string) {
	body := map[string]any{
		"ItemId": ps.item, "MediaSourceId": ps.source, "PlaySessionId": ps.session, "PositionTicks": pos,
		"IsPaused": paused, "PlayMethod": ps.method(), "CanSeek": true,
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

// endPlay tells Jellyfin a play stopped at pos (its resume point, or
// watched near the end), then stops the transcode.
func endPlay(ps *playSession, pos int64) {
	if ps.runtime > 0 {
		pos = min(max(pos, 0), ps.runtime)
	}
	report(ps, "/Sessions/Playing/Stopped", pos, false, "")
	stopEncoding(ps)
}
