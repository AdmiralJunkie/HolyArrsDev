package mediaservers

// The built-in player (HolyArrsDev fork): starting a play. HolyArrs asks
// the person's own sign-in where they stopped, whether the browser can play
// the file as it is (direct play) and, if not, for a transcoded HLS stream.
// See player.go.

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
	"strconv"
	"strings"

	"github.com/HolyArrs/holyarrs/app/backend/internal/accounts"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/database"
	domain "github.com/HolyArrs/holyarrs/app/backend/internal/core/model"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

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
	MediaSources  []mediaSource `json:"MediaSources"`
	PlaySessionID string        `json:"PlaySessionId"`
	ErrorCode     string        `json:"ErrorCode"`
}

// withTracks adds the audio and subtitle tracks asked for to a PlaybackInfo
// request (none: the server picks, from the person's profile). Jellyfin takes
// AudioStreamIndex and SubtitleStreamIndex only for the media source named by
// MediaSourceId (MediaInfoHelper.SetDeviceSpecificData), so it goes with them;
// without it a picked track was dropped for the person's default.
func withTracks(req map[string]any, want playWant) map[string]any {
	if (want.audio != nil || want.subtitle != nil) && want.source != "" {
		req["MediaSourceId"] = want.source
	}
	if want.audio != nil {
		req["AudioStreamIndex"] = *want.audio
	}
	if want.subtitle != nil {
		req["SubtitleStreamIndex"] = *want.subtitle
	}
	return req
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
//
// Picture subtitles (the only ones with no WebVTT version) are burned into the
// picture by Jellyfin; text ones are left out of it, for the player to draw.
func playbackRequest(userID string, want playWant) []byte {
	return playbackRequestAt(userID, want, want.transcodeCap())
}

// playbackRequestAt is playbackRequest with the stream capped at capped bits
// a second.
func playbackRequestAt(userID string, want playWant, capped int64) []byte {
	b, _ := json.Marshal(withTracks(map[string]any{
		"UserId":              userID,
		"MaxStreamingBitrate": capped,
		"EnableDirectPlay":    false,
		"EnableDirectStream":  false,
		"EnableTranscoding":   true,
		"AutoOpenLiveStream":  true,
		"DeviceProfile": map[string]any{
			"MaxStreamingBitrate": capped,
			"DirectPlayProfiles":  []any{},
			"TranscodingProfiles": transcodingProfiles(want.can),
			"ContainerProfiles":   []any{},
			"CodecProfiles":       codecProfiles(want.can),
			"SubtitleProfiles":    []any{map[string]any{"Format": "vtt", "Method": "External"}},
		},
	}, want))
	return b
}

// browserCan is what the browser says it plays as it is (step 4): only
// codecs on these lists are passed on. H.264 at 8 bits only: browsers don't
// play 10-bit H.264. HEVC, AV1 and VP9 only with Limits: how far the browser
// plays them smoothly and in hardware (player_profiles.go).
type browserCan struct {
	Video  []string              `json:"video"`
	Audio  []string              `json:"audio"`
	Limits map[string]codecLimit `json:"limits"`
	// DV is what a TV shows of Dolby Vision (only the TV app says): "full"
	// when it shows Dolby Vision itself, "fallback" when it shows the HDR10 or
	// HLG layer under it; "" for a browser (player_profiles.go).
	DV string `json:"dv,omitempty"`
}

var (
	directVideo = map[string]bool{"h264": true, "hevc": true, "av1": true, "vp9": true}
	directAudio = map[string]bool{"aac": true, "mp3": true, "opus": true, "flac": true, "ac3": true, "eac3": true, "vorbis": true}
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
// returns nil when the browser can play nothing as it is. A browser plays a
// file's first audio track only, so any other one needs a transcode
// (IsSecondaryAudio, as Jellyfin's web app asks), and picture subtitles too.
func directRequest(userID string, want playWant) []byte {
	direct := directPlayProfiles(want.can)
	if len(direct) == 0 {
		return nil
	}
	b, _ := json.Marshal(withTracks(map[string]any{
		"UserId":              userID,
		"MaxStreamingBitrate": want.directCap(),
		"EnableDirectPlay":    true,
		"EnableDirectStream":  false,
		"EnableTranscoding":   false,
		"AutoOpenLiveStream":  true,
		"DeviceProfile": map[string]any{
			"MaxStreamingBitrate": want.directCap(),
			"DirectPlayProfiles":  direct,
			"TranscodingProfiles": []any{},
			"ContainerProfiles":   []any{},
			"CodecProfiles":       codecProfiles(want.can),
			"SubtitleProfiles":    []any{map[string]any{"Format": "vtt", "Method": "External"}},
		},
	}, want))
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
		Server     int64       `json:"server"` // the server to play from; none: the one used last, else the first
		Season     *int        `json:"season"` // a show's episode to play (both set); none: the person's next one
		Episode    *int        `json:"episode"`
		// The Settings panel (player_tracks.go): the audio and subtitle tracks
		// (subtitle -1: none), the most the stream may use in bits a second,
		// Quality: Original, and the episode before's tracks.
		Audio      *int       `json:"audio"`
		Subtitle   *int       `json:"subtitle"`
		MaxBitrate int64      `json:"max_bitrate"`
		Original   bool       `json:"original"`
		Like       *trackLike `json:"like"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&body)
	start := max(body.StartTicks, 0)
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
	case reason == "sign_in":
		failPlayer(w, http.StatusConflict, reason, "link Jellyfin in My account and keep it for playing here")
		return
	case reason == "kind":
		failPlayer(w, http.StatusConflict, reason, "only movies and shows play here")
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
	opt, ok := pickOption(opts, body.Server, h.lastPlayServer(ctx, who.UserID))
	if !ok {
		failPlayer(w, http.StatusNotFound, "not_found", "Jellyfin does not have this movie yet")
		return
	}
	tg := opt.tg
	var episode, next map[string]any
	if tg.show {
		if episode, next, ok = startEpisode(ctx, w, opt, &tg, body.Season, body.Episode); !ok {
			return
		}
	}
	ps := &playSession{id: playID(), user: who.UserID, server: tg.server, srv: opt.srv, in: opt.in, item: tg.item}
	ps.skip = &playSkip{ids: tg.ids}
	if tg.show {
		ps.skip = &playSkip{series: tg.series, ids: tg.ids, season: tg.season, number: tg.number}
	}
	want := playWant{can: deref(body.Can), transcode: body.Transcode, original: body.Original, bitrate: max(body.MaxBitrate, 0), audio: body.Audio, subtitle: body.Subtitle, like: body.Like}
	if !opt.srv.open(ctx, w, tg, ps, want) {
		return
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
		go ps.srv.endStream(ps)
		failPlayer(w, http.StatusTooManyRequests, "busy", "too many movies are playing on this server; try again soon")
		return
	}
	go report(ps, playStarted, start, false, "")
	h.keepLastPlayServer(r, who.UserID, opt.id())
	addr, method := "/master.m3u8", "transcode"
	if ps.file != "" {
		addr, method = "/file", "direct"
	}
	out := map[string]any{
		"play":          ps.id,
		"url":           webserver.URLBaseFrom(r.Context()) + "/api/v1/player/plays/" + ps.id + addr,
		"method":        method,
		"server":        opt.id(),
		"title":         tg.name,
		"runtime_ticks": ps.runtime,
		"start_ticks":   start,
		"tracks":        ps.tracks,
	}
	if tg.show {
		// The episode playing, and the one after it (null after the last) for
		// Next episode; its skip times come from …/skip once it plays.
		out["episode"], out["next"] = episode, next
	}
	webserver.WriteJSONNoStore(w, http.StatusOK, out)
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
	return fetchSigned(ctx, m, playerHeader(in), method, addr, body)
}

// fetch sends one request for a play, signed as the person's player in the
// way the play's kind of server wants.
func (ps *playSession) fetch(ctx context.Context, method, addr string) (*http.Response, error) {
	return fetchSigned(ctx, ps.server, ps.srv.sign(ps.in), method, addr, nil)
}

// fetchSigned sends one request to a media server with the Authorization
// header auth (a JSON body when body is set).
func fetchSigned(ctx context.Context, m domain.MediaServer, auth, method, addr string, body []byte) (*http.Response, error) {
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, addr, rd)
	if err != nil {
		return nil, ErrURL
	}
	req.Header.Set("Authorization", auth)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := playerClient(m).Do(req)
	if err != nil {
		return nil, withoutAddress(err)
	}
	return res, nil
}

// jellyfinOpen asks Jellyfin for a stream of tg for ps, with the tracks and
// quality asked for; a show's next episode with the tracks most like the
// episode before's, when the person's profile remembers them.
func jellyfinOpen(ctx context.Context, w http.ResponseWriter, tg playerTarget, ps *playSession, want playWant) bool {
	src, ok := jellyfinStream(ctx, w, tg, ps, want)
	if !ok {
		return false
	}
	if want.like == nil {
		// Defaults the device can't take as they are (TrueHD audio, picture
		// subtitles) are swapped for a same-language track that it can, so
		// Jellyfin keeps the picture as it is (player_prefer.go).
		audio, subtitle, changed := preferTracks(src, ps.tracks, want.can, want.audio != nil, want.subtitle != nil)
		if !changed {
			return true
		}
		if audio != nil {
			want.audio = audio
		}
		if subtitle != nil {
			want.subtitle = subtitle
		}
		*ps = playSession{id: ps.id, user: ps.user, server: ps.server, srv: ps.srv, in: ps.in, item: ps.item, skip: ps.skip}
		_, ok = jellyfinStream(ctx, w, tg, ps, want)
		return ok
	}
	if want.audio != nil || want.subtitle != nil {
		return true
	}
	remAudio, remSubs := jellyfinRemember(ctx, tg, ps.in)
	audio, subtitle, changed := likeWant(want.like, src, remAudio, remSubs, ps.tracks)
	if !changed {
		return true
	}
	want.audio, want.subtitle = audio, subtitle
	*ps = playSession{id: ps.id, user: ps.user, server: ps.server, srv: ps.srv, in: ps.in, item: ps.item, skip: ps.skip}
	_, ok = jellyfinStream(ctx, w, tg, ps, want)
	return ok
}

// jellyfinStream asks Jellyfin for one stream of tg for ps: played as it is
// when the browser can (step 4), else transcoded. It returns the source the
// server answered with.
func jellyfinStream(ctx context.Context, w http.ResponseWriter, tg playerTarget, ps *playSession, want playWant) (mediaSource, bool) {
	in := ps.in
	base := strings.TrimRight(tg.server.URL, "/")
	want.source = tg.item
	var answered mediaSource
	// Played as it is when the browser can (step 4), else transcoded.
	if req := directRequest(in.AccountID, want); req != nil && !want.transcode {
		pi, ok := askPlayback(ctx, w, tg, in, req)
		if !ok {
			return answered, false
		}
		if len(pi.MediaSources) > 0 {
			answered = pi.MediaSources[0]
		}
		if len(pi.MediaSources) > 0 && pi.MediaSources[0].SupportsDirectPlay && pi.ErrorCode == "" {
			src := pi.MediaSources[0]
			if tr := tracksOf(src, 0); !tr.Burned {
				ps.source, ps.runtime, ps.session, ps.tracks = src.ID, src.RunTimeTicks, pi.PlaySessionID, tr
				ps.file = directFile(base, tg.item, src.ID, pi.PlaySessionID, in.DeviceID, src.ETag)
			}
		}
	}
	if ps.file == "" {
		capped := want.transcodeCap()
		var pi playbackInfo
		roomy := false
		// Under Auto a stream that copies the picture may use the connection's
		// whole limit; a transcode takes the highest Quality rate within it
		// (transcodeCap). Jellyfin takes one limit for both, so it is asked
		// with the roomy one first, and again with the transcode's when the
		// picture would be transcoded anyway.
		if room := want.remuxCap(); room > capped {
			p, ok := askPlayback(ctx, w, tg, in, playbackRequestAt(in.AccountID, want, room))
			if !ok {
				return answered, false
			}
			if p.ErrorCode == "" && len(p.MediaSources) > 0 && copiesPicture(p.MediaSources[0]) {
				pi, capped, roomy = p, room, true
			}
		}
		if !roomy {
			p, ok := askPlayback(ctx, w, tg, in, playbackRequestAt(in.AccountID, want, capped))
			if !ok {
				return answered, false
			}
			pi = p
		}
		if pi.ErrorCode != "" || len(pi.MediaSources) == 0 || pi.MediaSources[0].TranscodingURL == "" {
			log.Printf("player: %s: no stream offered (%s)", tg.server.Name, pi.ErrorCode)
			failPlayer(w, http.StatusBadGateway, "server", "the Jellyfin server offered no stream for this movie")
			return answered, false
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
			return answered, false
		}
		ps.source, ps.runtime, ps.session, ps.master = src.ID, src.RunTimeTicks, pi.PlaySessionID, withoutStartTime(master)
		ps.tracks, answered = tracksOf(src, capped), src
		ps.tracks.Remux, ps.tracks.Reasons = copiesPicture(src), transcodeReasons(src.TranscodingURL)
		log.Printf("player: %s: stream (copies picture %v); browser %s; asked %s", tg.server.Name, ps.tracks.Remux, canWords(want.can), streamWords(src.TranscodingURL))
	}
	ps.audio, ps.subtitle = ps.tracks.AudioIndex, ps.tracks.SubtitleIndex
	return answered, true
}
