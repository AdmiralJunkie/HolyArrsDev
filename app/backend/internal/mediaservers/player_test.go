package mediaservers

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/accounts"
	domain "github.com/HolyArrs/holyarrs/app/backend/internal/core/model"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

// fakeJellyfinPlayer plays a Jellyfin server holding one movie (tmdb 329865,
// item mv-9) that answers PlaybackInfo, its playlists and a segment for the
// player's sign-in only, and records what it was asked.
type fakeJellyfinPlayer struct {
	mu       sync.Mutex
	asked    []string // method and path?query of every player request
	info     map[string]any
	stopped  []string // the query of each ActiveEncodings DELETE
	evilList bool     // the variant playlist names an address off the server
	reports  []string // each playback report: its path, then its body
	direct   bool     // the movie plays as it is when asked (step 4)
	infos    []map[string]any
	extra    func(w http.ResponseWriter, r *http.Request) bool // HolyArrsDev: answers a request first when it returns true
}

// movieFile is the fake movie's file, played as it is.
var movieFile = []byte("0123456789abcdefghijklmnopqrstuvwxyz")

const playerTok = "ptok-1"

func (f *fakeJellyfinPlayer) serve(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authz := r.Header.Get("Authorization")
		switch {
		case r.URL.Path == "/System/Info" && strings.Contains(authz, tok):
			_, _ = w.Write([]byte(`{"Id":"srv-1"}`))
			return
		case r.URL.Path == "/Items" && strings.Contains(authz, tok) && r.URL.Query().Get("IncludeItemTypes") == "Series":
			// HolyArrsDev: the show packShow makes (tvdb 100), for the episode tests.
			_, _ = w.Write([]byte(`{"Items":[{"Id":"sr-1","ProviderIds":{"Tvdb":"100"}}]}`))
			return
		case r.URL.Path == "/Items" && strings.Contains(authz, tok):
			_, _ = w.Write([]byte(`{"Items":[{"Id":"mv-9","ProviderIds":{"Tmdb":"329865"}}]}`))
			return
		}
		if !strings.Contains(authz, `Token="`+playerTok+`"`) || !strings.Contains(authz, `DeviceId="dev-player-1"`) {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		f.mu.Lock()
		f.asked = append(f.asked, r.Method+" "+r.URL.RequestURI())
		f.mu.Unlock()
		if f.extra != nil && f.extra(w, r) {
			return
		}
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/Items/mv-9" && r.URL.Query().Get("userId") == "jf-user-1":
			_, _ = w.Write([]byte(`{"Id":"mv-9","RunTimeTicks":72000000000,"UserData":{"PlaybackPositionTicks":600000000,"Played":false}}`))
		case r.Method == http.MethodPost && strings.HasPrefix(r.URL.Path, "/Sessions/Playing"):
			b, _ := io.ReadAll(r.Body)
			f.mu.Lock()
			f.reports = append(f.reports, r.URL.Path+" "+string(b))
			f.mu.Unlock()
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodPost && r.URL.Path == "/Items/mv-9/PlaybackInfo":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			f.mu.Lock()
			f.infos = append(f.infos, body)
			direct := f.direct
			if body["EnableTranscoding"] == false {
				f.mu.Unlock()
				_, _ = fmt.Fprintf(w, `{"MediaSources":[{"Id":"mv-9","RunTimeTicks":72000000000,"SupportsDirectPlay":%t,"Container":"mp4","ETag":"et-1"}],"PlaySessionId":"ps-d"}`, direct)
				return
			}
			f.info = body
			f.mu.Unlock()
			_, _ = w.Write([]byte(`{"MediaSources":[{"Id":"mv-9","RunTimeTicks":72000000000,"TranscodingUrl":"/videos/mv-9/master.m3u8?DeviceId=dev-player-1&MediaSourceId=mv-9&PlaySessionId=ps-1&ApiKey=secret-key"}],"PlaySessionId":"ps-1"}`))
		case r.Method == http.MethodGet && r.URL.Path == "/Shows/sr-1/Episodes" && r.URL.Query().Get("userId") == "jf-user-1":
			_, _ = w.Write([]byte(showEpisodes))
		case r.Method == http.MethodGet && r.URL.Path == "/MediaSegments/ep-12" && len(r.URL.Query()["includeSegmentTypes"]) == 3:
			// HolyArrsDev: S1E2 has an intro (0:30–1:30) and its credits start at 45:00 (a plugin's segments); the other episodes have none (404).
			_, _ = w.Write([]byte(`{"Items":[{"Id":"seg-0","ItemId":"ep-12","Type":"Intro","StartTicks":300000000,"EndTicks":900000000},{"Id":"seg-1","ItemId":"ep-12","Type":"Outro","StartTicks":27000000000,"EndTicks":30000000000}],"TotalRecordCount":2}`))
		case r.Method == http.MethodPost && strings.HasPrefix(r.URL.Path, "/Items/ep-") && strings.HasSuffix(r.URL.Path, "/PlaybackInfo"):
			ep := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/Items/"), "/PlaybackInfo")
			_, _ = fmt.Fprintf(w, `{"MediaSources":[{"Id":"%s","RunTimeTicks":30000000000,"TranscodingUrl":"/videos/%s/master.m3u8?DeviceId=dev-player-1&MediaSourceId=%s&PlaySessionId=ps-e&ApiKey=secret-key"}],"PlaySessionId":"ps-e"}`, ep, ep, ep)
		case r.Method == http.MethodGet && r.URL.Path == "/Videos/mv-9/stream":
			q := r.URL.Query()
			if q.Get("static") != "true" || q.Get("mediaSourceId") != "mv-9" || q.Get("deviceId") != "dev-player-1" || q.Get("playSessionId") != "ps-d" || q.Get("Tag") != "et-1" {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			w.Header().Set("Content-Type", "video/mp4")
			http.ServeContent(w, r, "movie.mp4", time.Time{}, bytes.NewReader(movieFile))
		case r.URL.Path == "/videos/mv-9/master.m3u8":
			w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
			_, _ = w.Write([]byte("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000\nmain.m3u8?DeviceId=dev-player-1&ApiKey=secret-key\n"))
		case r.URL.Path == "/videos/mv-9/main.m3u8":
			w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
			seg := "hls1/main/0.ts?ApiKey=secret-key&runtimeTicks=0"
			if f.evilList {
				seg = "http://evil.example/0.ts"
			}
			_, _ = w.Write([]byte("#EXTM3U\n#EXT-X-TARGETDURATION:3\n#EXTINF:3.0,\n" + seg + "\n#EXT-X-ENDLIST\n"))
		case r.URL.Path == "/videos/mv-9/hls1/main/0.ts":
			w.Header().Set("Content-Type", "video/mp2t")
			_, _ = w.Write([]byte("SEGMENT-0"))
		case r.Method == http.MethodDelete && r.URL.Path == "/Videos/ActiveEncodings":
			f.mu.Lock()
			f.stopped = append(f.stopped, r.URL.RawQuery)
			f.mu.Unlock()
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func (f *fakeJellyfinPlayer) reported() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.reports...)
}

// waitFor waits a little for a report sent in the background.
func waitFor(t *testing.T, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !ok() && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
}

func (f *fakeJellyfinPlayer) stops() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.stopped...)
}

// playerWorld is a Library with the movie, the fake server connected and a
// person (user 1) whose player sign-in is kept when kept is true.
func playerWorld(t *testing.T, kept *bool) (*world, *fakeJellyfinPlayer, *Handlers) {
	t.Helper()
	w := newWorld(t)
	setTitleIDs(t, w, w.title, map[string]string{"tmdb": "329865"})
	f := &fakeJellyfinPlayer{}
	srv := f.serve(t)
	if _, err := Add(context.Background(), w.s, w.v, Input{Name: "Den", Kind: "jellyfin", URL: srv.URL, Token: tok}, domain.System); err != nil {
		t.Fatal(err)
	}
	h := &Handlers{Store: w.s, Vault: w.v, Linker: &Linker{Store: w.s, Vault: w.v},
		Player: func(_ context.Context, kind string, userID int64) (accounts.PlayerSignIn, bool, error) {
			if !*kept || userID != 1 || kind != "jellyfin" {
				return accounts.PlayerSignIn{}, false, nil
			}
			return accounts.PlayerSignIn{AccountID: "jf-user-1", Token: playerTok, DeviceID: "dev-player-1", Device: "HolyArrs player"}, true, nil
		}}
	return w, f, h
}

// as serves h's routes to a signed-in person.
func playerAs(h *Handlers, userID int64) http.Handler {
	mux := http.NewServeMux()
	h.Routes(mux)
	c := webserver.Caller{UserID: userID, Via: "session", Role: webserver.RoleMember}
	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		mux.ServeHTTP(rw, r.WithContext(webserver.ContextWith(r.Context(), c)))
	})
}

func playerCall(t *testing.T, h http.Handler, method, path string) *httptest.ResponseRecorder {
	t.Helper()
	return playerSend(t, h, method, path, "")
}

func playerSend(t *testing.T, h http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, path, strings.NewReader(body)))
	return rec
}

// A movie plays for the person through HolyArrs: Jellyfin is asked for a
// transcoded stream with their own sign-in, the playlists come back with
// every address a number in the play, the api key never reaches the
// browser, nobody else can use the play, and stopping it stops Jellyfin's
// transcode.
func TestPlayerPlaysAMovie(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	me := playerAs(h, 1)
	id := strconv.FormatInt(w.title, 10)

	if rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+id); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"playable":true`) {
		t.Fatalf("playable: %d %s", rec.Code, rec.Body)
	}
	rec := playerCall(t, me, "POST", "/api/v1/player/titles/"+id+"/start")
	if rec.Code != 200 {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}
	var started struct {
		Play, URL, Title string
		Runtime          int64 `json:"runtime_ticks"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &started); err != nil || started.Play == "" || started.URL != "/api/v1/player/plays/"+started.Play+"/master.m3u8" || started.Title != "Arrival" || started.Runtime != 72000000000 {
		t.Fatalf("started: %+v %v", started, err)
	}
	f.mu.Lock()
	info := f.info
	f.mu.Unlock()
	if info["EnableDirectPlay"] != false || info["EnableDirectStream"] != false || info["UserId"] != "jf-user-1" {
		t.Fatalf("asked for a transcode only, as the person: %v", info)
	}

	master := playerCall(t, me, "GET", started.URL)
	if master.Code != 200 || master.Body.String() != "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000\npart/0\n" {
		t.Fatalf("master: %d %q", master.Code, master.Body)
	}
	main := playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/part/0")
	if main.Code != 200 || !strings.Contains(main.Body.String(), "\n1\n") || strings.Contains(main.Body.String(), "ApiKey") {
		t.Fatalf("variant: %d %q", main.Code, main.Body)
	}
	seg := playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/part/1")
	if seg.Code != 200 || seg.Body.String() != "SEGMENT-0" || seg.Header().Get("Content-Type") != "video/mp2t" || seg.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("segment: %d %q %v", seg.Code, seg.Body, seg.Header())
	}
	f.mu.Lock()
	for _, a := range f.asked {
		if strings.Contains(strings.ToLower(a), "apikey") {
			t.Errorf("relayed with the api key: %s", a)
		}
	}
	f.mu.Unlock()

	// Someone else, an unknown play or part: nothing.
	other := playerAs(h, 2)
	if rec := playerCall(t, other, "GET", started.URL); rec.Code != 404 {
		t.Fatalf("someone else's play: %d", rec.Code)
	}
	for _, p := range []string{"/part/9", "/part/-1", "/part/x"} {
		if rec := playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+p); rec.Code != 404 {
			t.Fatalf("%s: %d", p, rec.Code)
		}
	}
	if rec := playerCall(t, other, "POST", "/api/v1/player/plays/"+started.Play+"/stop"); rec.Code != 204 || len(f.stops()) != 0 {
		t.Fatalf("someone else stopped it: %d %v", rec.Code, f.stops())
	}

	if rec := playerCall(t, me, "POST", "/api/v1/player/plays/"+started.Play+"/stop"); rec.Code != 204 {
		t.Fatalf("stop: %d", rec.Code)
	}
	deadline := time.Now().Add(5 * time.Second)
	for len(f.stops()) == 0 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if s := f.stops(); len(s) != 1 || !strings.Contains(s[0], "DeviceId=dev-player-1") || !strings.Contains(s[0], "PlaySessionId=ps-1") {
		t.Fatalf("transcode not stopped: %v", s)
	}
	if rec := playerCall(t, me, "GET", started.URL); rec.Code != 404 {
		t.Fatalf("a stopped play still relays: %d", rec.Code)
	}
}

// Without a kept sign-in nothing plays; a title Jellyfin lacks says so; a
// show is not played yet.
func TestPlayerWhyNot(t *testing.T) {
	kept := false
	w, _, h := playerWorld(t, &kept)
	me := playerAs(h, 1)
	id := strconv.FormatInt(w.title, 10)
	if rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+id); !strings.Contains(rec.Body.String(), `"reason":"sign_in"`) {
		t.Fatalf("no sign-in: %s", rec.Body)
	}
	if rec := playerCall(t, me, "POST", "/api/v1/player/titles/"+id+"/start"); rec.Code != 409 || !strings.Contains(rec.Body.String(), `"reason":"sign_in"`) {
		t.Fatalf("start without a sign-in: %d %s", rec.Code, rec.Body)
	}
	kept = true
	setTitleIDs(t, w, w.title, map[string]string{"tmdb": "1"})
	if rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+id); !strings.Contains(rec.Body.String(), `"reason":"not_found"`) {
		t.Fatalf("not on the server: %s", rec.Body)
	}
	if rec := playerCall(t, me, "POST", "/api/v1/player/titles/"+id+"/start"); rec.Code != 404 || !strings.Contains(rec.Body.String(), `"reason":"not_found"`) {
		t.Fatalf("start, not on the server: %d %s", rec.Code, rec.Body)
	}
	// HolyArrsDev: shows play too (player_episodes_test.go), so a show is no longer turned away for its kind.
	show, _ := packShow(t, w)
	if rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+strconv.FormatInt(show, 10)); strings.Contains(rec.Body.String(), `"reason":"kind"`) {
		t.Fatalf("a show: %s", rec.Body)
	}
}

// A playlist naming an address off the server is refused whole.
func TestPlayerRefusesForeignAddresses(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	f.evilList = true
	me := playerAs(h, 1)
	rec := playerCall(t, me, "POST", "/api/v1/player/titles/"+strconv.FormatInt(w.title, 10)+"/start")
	var started struct{ Play, URL string }
	_ = json.Unmarshal(rec.Body.Bytes(), &started)
	if rec := playerCall(t, me, "GET", started.URL); rec.Code != 200 {
		t.Fatalf("master: %d", rec.Code)
	}
	if rec := playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/part/0"); rec.Code != 502 || strings.Contains(rec.Body.String(), "evil") {
		t.Fatalf("foreign address: %d %s", rec.Code, rec.Body)
	}
}

func TestServerAddress(t *testing.T) {
	for _, c := range []struct {
		base, ref, want string
		ok              bool
	}{
		{"http://jf:8096", "http://jf:8096/videos/1/master.m3u8?a=1&ApiKey=k&api_key=k", "http://jf:8096/videos/1/master.m3u8?a=1", true},
		{"http://jf:8096/jellyfin", "http://jf:8096/jellyfin/videos/1/main.m3u8", "http://jf:8096/jellyfin/videos/1/main.m3u8", true},
		{"http://jf:8096/jellyfin", "http://jf:8096/videos/1/main.m3u8", "", false},
		{"http://jf:8096", "http://other:8096/videos/1/main.m3u8", "", false},
		{"http://jf:8096", "https://jf:8096/videos/1/main.m3u8", "", false},
		{"http://jf:8096", "http://user:pw@jf:8096/videos/1/main.m3u8", "", false},
	} {
		got, ok := serverAddress(c.base, c.ref)
		if got != c.want || ok != c.ok {
			t.Errorf("serverAddress(%q, %q) = %q %v, want %q %v", c.base, c.ref, got, ok, c.want, c.ok)
		}
	}
}

// A person's third play ends their oldest; plays idle too long go.
func TestPlayersLimits(t *testing.T) {
	var p players
	mk := func(user int64) *playSession { return &playSession{id: playID(), user: user} }
	a, b, c := mk(1), mk(1), mk(1)
	for _, ps := range []*playSession{a, b} {
		if ended, err := p.add(ps); err != nil || len(ended) != 0 {
			t.Fatalf("add: %v %v", ended, err)
		}
	}
	a.last = a.last.Add(-time.Second)
	ended, err := p.add(c)
	if err != nil || len(ended) != 1 || ended[0] != a {
		t.Fatalf("third play: %v %v", ended, err)
	}
	b.last = time.Now().Add(-playerIdle - time.Second)
	ended, _ = p.add(mk(2))
	if len(ended) != 1 || ended[0] != b {
		t.Fatalf("idle play kept: %v", ended)
	}
	if _, err := p.begin(2, c.id); err == nil {
		t.Fatal("someone else began a play")
	}
}

// A Kid account cannot play a movie above its age limit: it is not there,
// as on its page, whatever Jellyfin's own limits allow.
func TestPlayerKidLimit(t *testing.T) {
	kept := true
	w, _, h := playerWorld(t, &kept)
	err := w.s.Write(context.Background(), func(tx *sql.Tx) error {
		_, err := tx.Exec("UPDATE titles SET rating = 'R' WHERE id = ?", w.title)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	h.Routes(mux)
	kid := http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		c := webserver.Caller{UserID: 1, Via: "session", Role: webserver.RoleMember, MaxRating: "PG"}
		mux.ServeHTTP(rw, r.WithContext(webserver.ContextWith(r.Context(), c)))
	})
	id := strconv.FormatInt(w.title, 10)
	if rec := playerCall(t, kid, "GET", "/api/v1/player/titles/"+id); rec.Code != 404 {
		t.Fatalf("kid, title: %d %s", rec.Code, rec.Body)
	}
	if rec := playerCall(t, kid, "POST", "/api/v1/player/titles/"+id+"/start"); rec.Code != 404 {
		t.Fatalf("kid, start: %d %s", rec.Code, rec.Body)
	}
	if rec := playerCall(t, playerAs(h, 1), "GET", "/api/v1/player/titles/"+id); !strings.Contains(rec.Body.String(), `"playable":true`) {
		t.Fatalf("grown-up: %s", rec.Body)
	}
}

// Step 3: the person's resume point is offered, the play starts there and
// is reported to Jellyfin as started, its progress is passed on (clamped to
// the movie), and stopping reports the last position before the transcode
// stops, so Jellyfin keeps the resume point.
func TestPlayerResumeAndReports(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	me := playerAs(h, 1)
	id := strconv.FormatInt(w.title, 10)

	rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+id)
	if !strings.Contains(rec.Body.String(), `"resume_ticks":600000000`) || !strings.Contains(rec.Body.String(), `"runtime_ticks":72000000000`) {
		t.Fatalf("resume point: %s", rec.Body)
	}
	rec = playerSend(t, me, "POST", "/api/v1/player/titles/"+id+"/start", `{"start_ticks":600000000}`)
	var started struct {
		Play  string
		Start int64 `json:"start_ticks"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &started); rec.Code != 200 || err != nil || started.Start != 600000000 {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}
	f.mu.Lock()
	asked := f.info["StartTimeTicks"]
	f.mu.Unlock()
	// A resume is a seek by the player, never a start time (see playbackRequest).
	if _, has := f.info["StartTimeTicks"]; has || asked != nil {
		t.Fatalf("PlaybackInfo sent a start time: %v", asked)
	}
	waitFor(t, func() bool { return len(f.reported()) >= 1 })
	if r := f.reported(); len(r) != 1 || !strings.HasPrefix(r[0], "/Sessions/Playing {") || !strings.Contains(r[0], `"PositionTicks":600000000`) ||
		!strings.Contains(r[0], `"PlaySessionId":"ps-1"`) || !strings.Contains(r[0], `"MediaSourceId":"mv-9"`) || !strings.Contains(r[0], `"ItemId":"mv-9"`) {
		t.Fatalf("started report: %v", r)
	}
	base := "/api/v1/player/plays/" + started.Play
	if rec := playerSend(t, me, "POST", base+"/progress", `{"position_ticks":900000000,"paused":true,"event":"pause"}`); rec.Code != 204 {
		t.Fatalf("progress: %d %s", rec.Code, rec.Body)
	}
	if r := f.reported(); len(r) != 2 || !strings.HasPrefix(r[1], "/Sessions/Playing/Progress ") || !strings.Contains(r[1], `"PositionTicks":900000000`) ||
		!strings.Contains(r[1], `"IsPaused":true`) || !strings.Contains(r[1], `"EventName":"pause"`) {
		t.Fatalf("progress report: %v", r)
	}
	// Past the end is the end; no position is refused; someone else's play is not theirs.
	if rec := playerSend(t, me, "POST", base+"/progress", `{"position_ticks":99999999999999}`); rec.Code != 204 {
		t.Fatalf("progress past the end: %d", rec.Code)
	}
	if r := f.reported(); !strings.Contains(r[2], `"PositionTicks":72000000000`) {
		t.Fatalf("not clamped: %v", r[2])
	}
	if rec := playerSend(t, me, "POST", base+"/progress", `{}`); rec.Code != 400 {
		t.Fatalf("no position: %d", rec.Code)
	}
	if rec := playerSend(t, playerAs(h, 2), "POST", base+"/progress", `{"position_ticks":1}`); rec.Code != 404 {
		t.Fatalf("someone else's progress: %d", rec.Code)
	}

	if rec := playerSend(t, me, "POST", base+"/stop", `{"position_ticks":1200000000}`); rec.Code != 204 {
		t.Fatalf("stop: %d", rec.Code)
	}
	waitFor(t, func() bool { return len(f.stops()) > 0 })
	r := f.reported()
	if last := r[len(r)-1]; !strings.HasPrefix(last, "/Sessions/Playing/Stopped ") || !strings.Contains(last, `"PositionTicks":1200000000`) {
		t.Fatalf("stopped report: %v", r)
	}
	if len(f.stops()) != 1 {
		t.Fatalf("transcode not stopped: %v", f.stops())
	}
}

// Stopping without a position reports the last one passed on.
func TestPlayerStopKeepsLastPosition(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	me := playerAs(h, 1)
	rec := playerCall(t, me, "POST", "/api/v1/player/titles/"+strconv.FormatInt(w.title, 10)+"/start")
	var started struct{ Play string }
	_ = json.Unmarshal(rec.Body.Bytes(), &started)
	base := "/api/v1/player/plays/" + started.Play
	_ = playerSend(t, me, "POST", base+"/progress", `{"position_ticks":3000000000}`)
	_ = playerCall(t, me, "POST", base+"/stop")
	waitFor(t, func() bool { return len(f.stops()) > 0 })
	r := f.reported()
	if last := r[len(r)-1]; !strings.HasPrefix(last, "/Sessions/Playing/Stopped ") || !strings.Contains(last, `"PositionTicks":3000000000`) {
		t.Fatalf("stopped report: %v", r)
	}
}

func TestPlayerWithoutStartTime(t *testing.T) {
	got := withoutStartTime("http://jf:8096/videos/mv-9/master.m3u8?DeviceId=d&starttimeticks=5&PlaySessionId=ps-1")
	if strings.Contains(strings.ToLower(got), "starttimeticks") || !strings.Contains(got, "PlaySessionId=ps-1") || !strings.Contains(got, "DeviceId=d") {
		t.Fatalf("got %s", got)
	}
}

// Step 4: a file the browser can play as it is plays directly: Jellyfin is
// asked with transcoding off, the play's address is the file, ranges pass
// through both ways, reports say DirectPlay, and stopping has no transcode
// to stop.
func TestPlayerDirectPlay(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	f.direct = true
	me := playerAs(h, 1)
	id := strconv.FormatInt(w.title, 10)
	can := `"can":{"video":["h264","hevc"],"audio":["aac","dts","AAC"]}`
	rec := playerSend(t, me, "POST", "/api/v1/player/titles/"+id+"/start", `{"start_ticks":600000000,`+can+`}`)
	var started struct {
		Play, URL, Method string
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &started); rec.Code != 200 || err != nil || started.Method != "direct" || !strings.HasSuffix(started.URL, "/api/v1/player/plays/"+started.Play+"/file") {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}
	f.mu.Lock()
	infos := f.infos
	f.mu.Unlock()
	if len(infos) != 1 {
		t.Fatalf("PlaybackInfo asked %d times", len(infos))
	}
	prof, _ := json.Marshal(infos[0]["DeviceProfile"])
	// Only known codecs pass, once each; transcoding is off.
	if !strings.Contains(string(prof), `"AudioCodec":"aac"`) || !strings.Contains(string(prof), `"VideoCodec":"h264"`) || infos[0]["EnableDirectPlay"] != true {
		t.Fatalf("direct profile: %v %s", infos[0], prof)
	}
	base := "/api/v1/player/plays/" + started.Play
	req := httptest.NewRequest("GET", base+"/file", nil)
	req.Header.Set("Range", "bytes=10-19")
	got := httptest.NewRecorder()
	me.ServeHTTP(got, req)
	if got.Code != http.StatusPartialContent || got.Body.String() != "abcdefghij" || got.Header().Get("Content-Range") != "bytes 10-19/36" ||
		got.Header().Get("Content-Type") != "video/mp4" || got.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("range: %d %v %q", got.Code, got.Header(), got.Body)
	}
	if rec := playerCall(t, me, "GET", base+"/file"); rec.Code != 200 || rec.Body.String() != string(movieFile) {
		t.Fatalf("whole file: %d", rec.Code)
	}
	req = httptest.NewRequest("GET", base+"/file", nil)
	req.Header.Set("Range", "bytes=99-")
	got = httptest.NewRecorder()
	me.ServeHTTP(got, req)
	if got.Code != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("past the end: %d", got.Code)
	}
	if rec := playerCall(t, playerAs(h, 2), "GET", base+"/file"); rec.Code != 404 {
		t.Fatalf("someone else's file: %d", rec.Code)
	}
	if rec := playerCall(t, me, "GET", base+"/master.m3u8"); rec.Code == 200 {
		t.Fatalf("a direct play has no playlist")
	}
	waitFor(t, func() bool { return len(f.reported()) >= 1 })
	if r := f.reported(); !strings.Contains(r[0], `"PlayMethod":"DirectPlay"`) || !strings.Contains(r[0], `"PlaySessionId":"ps-d"`) {
		t.Fatalf("started report: %v", r)
	}
	_ = playerSend(t, me, "POST", base+"/stop", `{"position_ticks":5}`)
	waitFor(t, func() bool { return len(f.reported()) >= 2 })
	time.Sleep(100 * time.Millisecond)
	if len(f.stops()) != 0 {
		t.Fatalf("stopped a transcode that never ran: %v", f.stops())
	}
}

// A file that doesn't play as it is, or a browser that asks, is transcoded.
func TestPlayerDirectFallsBack(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	me := playerAs(h, 1)
	path := "/api/v1/player/titles/" + strconv.FormatInt(w.title, 10) + "/start"
	method := func(body string) string {
		rec := playerSend(t, me, "POST", path, body)
		var s struct{ Method, URL string }
		_ = json.Unmarshal(rec.Body.Bytes(), &s)
		if rec.Code != 200 {
			t.Fatalf("start %s: %d %s", body, rec.Code, rec.Body)
		}
		return s.Method
	}
	if m := method(`{"can":{"video":["h264"],"audio":["aac"]}}`); m != "transcode" {
		t.Fatalf("not playable as it is: %s", m)
	}
	f.direct = true
	if m := method(`{"can":{"video":["h264"],"audio":["aac"]},"transcode":true}`); m != "transcode" {
		t.Fatalf("asked to transcode: %s", m)
	}
	if m := method(`{"can":{"video":["hevc"],"audio":["aac"]}}`); m != "transcode" {
		t.Fatalf("no known video codec: %s", m)
	}
	if m := method(`{}`); m != "transcode" {
		t.Fatalf("no can: %s", m)
	}
	f.mu.Lock()
	n := len(f.infos)
	f.mu.Unlock()
	// Asked as it is once (the first start); the others went straight to the transcode.
	if n != 5 {
		t.Fatalf("PlaybackInfo asked %d times", n)
	}
}

// The Play menu: a person can play from every connected server that keeps
// their sign-in and has the movie; titles lists them with the one Play
// offers first, start plays from the one asked for, and the last one used
// is offered first afterwards (for every device: it is kept per person).
func TestPlayerChoosesServer(t *testing.T) {
	kept := true
	w, den, h := playerWorld(t, &kept)
	attic := &fakeJellyfinPlayer{}
	srv := attic.serve(t)
	second, err := Add(context.Background(), w.s, w.v, Input{Name: "Attic", Kind: "jellyfin", URL: srv.URL, Token: tok}, domain.System)
	if err != nil {
		t.Fatal(err)
	}
	me := playerAs(h, 1)
	id := strconv.FormatInt(w.title, 10)
	type answer struct {
		Playable bool
		Server   int64
		Servers  []struct {
			ID     int64
			Kind   string
			Name   string
			Resume int64 `json:"resume_ticks"`
		}
	}
	look := func() answer {
		t.Helper()
		rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+id)
		var a answer
		if err := json.Unmarshal(rec.Body.Bytes(), &a); err != nil || rec.Code != 200 || !a.Playable {
			t.Fatalf("titles: %d %s", rec.Code, rec.Body)
		}
		return a
	}
	a := look()
	if len(a.Servers) != 2 || a.Servers[0].Name != "Den" || a.Servers[1].Name != "Attic" || a.Servers[1].ID != second.ID ||
		a.Servers[0].Kind != "jellyfin" || a.Servers[1].Resume != 600000000 || a.Server != a.Servers[0].ID {
		t.Fatalf("servers before any play: %+v", a)
	}
	start := func(body string) (int, string) {
		t.Helper()
		rec := playerSend(t, me, "POST", "/api/v1/player/titles/"+id+"/start", body)
		var s struct{ Server int64 }
		_ = json.Unmarshal(rec.Body.Bytes(), &s)
		return rec.Code, strconv.FormatInt(s.Server, 10)
	}
	if code, got := start(`{"server":` + strconv.FormatInt(second.ID, 10) + `}`); code != 200 || got != strconv.FormatInt(second.ID, 10) {
		t.Fatalf("start on Attic: %d %s", code, got)
	}
	attic.mu.Lock()
	asked, denAsked := len(attic.infos), 0
	attic.mu.Unlock()
	den.mu.Lock()
	denAsked = len(den.infos)
	den.mu.Unlock()
	if asked != 1 || denAsked != 0 {
		t.Fatalf("PlaybackInfo: Attic %d, Den %d", asked, denAsked)
	}
	if a := look(); a.Server != second.ID {
		t.Fatalf("last used not offered first: %+v", a)
	}
	// HolyArrsDev: ?server= asks about a given server (the one a play is on), whatever was used last.
	denID := a.Servers[0].ID
	rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+id+"?server="+strconv.FormatInt(denID, 10))
	var on answer
	if err := json.Unmarshal(rec.Body.Bytes(), &on); err != nil || on.Server != denID {
		t.Fatalf("asked about Den: %s", rec.Body)
	}
	if code, got := start(`{}`); code != 200 || got != strconv.FormatInt(second.ID, 10) {
		t.Fatalf("start without a choice: %d %s", code, got)
	}
	if code, _ := start(`{"server":99999}`); code != 404 {
		t.Fatalf("a server that can't play it: %d", code)
	}
	// Someone else's last server is their own.
	if v := h.lastPlayServer(context.Background(), 2); v != 0 {
		t.Fatalf("user 2's last server: %d", v)
	}
}

func TestPlayerPickOption(t *testing.T) {
	opt := func(id int64) playOption {
		o := playOption{}
		o.tg.server.ID = id
		return o
	}
	opts := []playOption{opt(3), opt(5)}
	for _, c := range []struct {
		want, last, got int64
		ok              bool
	}{{0, 0, 3, true}, {0, 5, 5, true}, {0, 9, 3, true}, {5, 3, 5, true}, {9, 5, 0, false}} {
		o, ok := pickOption(opts, c.want, c.last)
		if ok != c.ok || ok && o.id() != c.got {
			t.Errorf("pick(want %d, last %d) = %d %v", c.want, c.last, o.id(), ok)
		}
	}
	if _, ok := pickOption(nil, 0, 0); ok {
		t.Error("picked from none")
	}
}

// The Library asks once for a page of titles: only the ones I can play here
// come back, each with the server Play offers first.
func TestPlayerLibraryTitles(t *testing.T) {
	kept := true
	w, _, h := playerWorld(t, &kept)
	id := strconv.FormatInt(w.title, 10)
	rec := playerCall(t, playerAs(h, 1), "GET", "/api/v1/player/titles?ids="+id+",99999,"+id+",x")
	var a struct {
		Titles map[string]struct {
			Server int64
			Kind   string
			Name   string
		}
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &a); rec.Code != 200 || err != nil {
		t.Fatalf("titles: %d %s", rec.Code, rec.Body)
	}
	if got, ok := a.Titles[id]; len(a.Titles) != 1 || !ok || got.Kind != "jellyfin" || got.Name != "Den" || got.Server == 0 {
		t.Fatalf("playable titles: %+v", a.Titles)
	}
	// Someone without a kept sign-in can play none of them.
	rec = playerCall(t, playerAs(h, 2), "GET", "/api/v1/player/titles?ids="+id)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"titles":{}`) {
		t.Fatalf("user 2: %d %s", rec.Code, rec.Body)
	}
	if rec := playerCall(t, playerAs(h, 1), "GET", "/api/v1/player/titles"); rec.Code != 400 {
		t.Fatalf("no ids: %d", rec.Code)
	}
	var big []string
	for i := 1; i <= 501; i++ {
		big = append(big, strconv.Itoa(i))
	}
	if rec := playerCall(t, playerAs(h, 1), "GET", "/api/v1/player/titles?ids="+strings.Join(big, ",")); rec.Code != 400 {
		t.Fatalf("501 ids: %d", rec.Code)
	}
}
