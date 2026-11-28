package mediaservers

import (
	"context"
	"database/sql"
	"encoding/json"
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
}

const playerTok = "ptok-1"

func (f *fakeJellyfinPlayer) serve(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authz := r.Header.Get("Authorization")
		switch {
		case r.URL.Path == "/System/Info" && strings.Contains(authz, tok):
			_, _ = w.Write([]byte(`{"Id":"srv-1"}`))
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
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/Items/mv-9/PlaybackInfo":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			f.mu.Lock()
			f.info = body
			f.mu.Unlock()
			_, _ = w.Write([]byte(`{"MediaSources":[{"Id":"mv-9","RunTimeTicks":72000000000,"TranscodingUrl":"/videos/mv-9/master.m3u8?DeviceId=dev-player-1&MediaSourceId=mv-9&PlaySessionId=ps-1&ApiKey=secret-key"}],"PlaySessionId":"ps-1"}`))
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
		Player: func(_ context.Context, userID int64) (accounts.PlayerSignIn, bool, error) {
			if !*kept || userID != 1 {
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
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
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
	show, _ := packShow(t, w)
	if rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+strconv.FormatInt(show, 10)); !strings.Contains(rec.Body.String(), `"reason":"kind"`) {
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
