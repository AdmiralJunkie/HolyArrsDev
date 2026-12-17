package mediaservers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

func TestReadSegments(t *testing.T) {
	for _, c := range []struct {
		name, body string
		intro      *skipPart
		recap      *skipPart
		credits    *skipPart
	}{
		{"named", `{"Items":[{"Type":"Intro","StartTicks":100,"EndTicks":200},{"Type":"Outro","StartTicks":25000000000,"EndTicks":26000000000}]}`, &skipPart{100, 200}, nil, &skipPart{25000000000, 26000000000}},
		{"numbered", `{"Items":[{"Type":5,"StartTicks":0,"EndTicks":900},{"Type":3,"StartTicks":10,"EndTicks":50},{"Type":4,"StartTicks":30000000000}]}`, &skipPart{0, 900}, &skipPart{10, 50}, &skipPart{30000000000, 0}},
		{"the first of two", `{"Items":[{"Type":"Outro","StartTicks":900},{"Type":"Outro","StartTicks":500}]}`, nil, nil, &skipPart{500, 0}},
		{"backwards is left out", `{"Items":[{"Type":"Intro","StartTicks":900,"EndTicks":100}]}`, nil, nil, nil},
		{"credits at zero are not credits", `{"Items":[{"Type":"Outro","StartTicks":0}]}`, nil, nil, nil},
		{"others are left out", `{"Items":[{"Type":"Commercial","StartTicks":5,"EndTicks":9}]}`, nil, nil, nil},
		{"empty", `{"Items":[]}`, nil, nil, nil},
		{"not json", `<html>`, nil, nil, nil},
	} {
		got := readSegments([]byte(c.body))
		if !samePart(got.Intro, c.intro) || !samePart(got.Recap, c.recap) || !samePart(got.Credits, c.credits) {
			t.Errorf("%s: got %+v %+v %+v", c.name, got.Intro, got.Recap, got.Credits)
		}
		if want := map[bool]string{true: "", false: "jellyfin"}[got.none()]; got.Source != want {
			t.Errorf("%s: source %q", c.name, got.Source)
		}
	}
}

func TestReadIntroDB(t *testing.T) {
	got := readIntroDB([]byte(`{"tvdb_id":100,"intro":[{"start_ms":null,"end_ms":85000}],"recap":[],"credits":[{"start_ms":2580000,"end_ms":null},{"start_ms":2000,"end_ms":1000}],"preview":[]}`))
	if got.Source != "theintrodb" || !samePart(got.Intro, &skipPart{0, 850000000}) || got.Recap != nil || !samePart(got.Credits, &skipPart{25800000000, 0}) {
		t.Fatalf("got %+v %+v %+v %q", got.Intro, got.Recap, got.Credits, got.Source)
	}
	if got := readIntroDB([]byte(`{"credits":[{"start_ms":null,"end_ms":null}]}`)); !got.none() || got.Source != "" {
		t.Fatalf("whole-file credits: %+v", got)
	}
	if got := readIntroDB([]byte(`nope`)); !got.none() {
		t.Fatalf("not json: %+v", got)
	}
}

func samePart(a, b *skipPart) bool {
	return a == nil && b == nil || a != nil && b != nil && *a == *b
}

// fakeIntroDB answers S1E3 of tvdb 100 (an intro 0:00–1:25, credits from
// 43:00) for the key "tidb-key", 401 for any other key, 404 otherwise.
type fakeIntroDB struct {
	mu    sync.Mutex
	asked []string
	down  bool // answers 503 to everything
}

func (f *fakeIntroDB) serve(t *testing.T) string {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		f.asked = append(f.asked, r.URL.Path+"?"+r.URL.RawQuery)
		down := f.down
		f.mu.Unlock()
		q := r.URL.Query()
		switch {
		case down:
			w.WriteHeader(http.StatusServiceUnavailable)
		case r.Method == http.MethodPost && r.URL.Path == "/v4/submit" && r.Header.Get("Authorization") == "Bearer tidb-key":
			// TheIntroDB checks the key first, then finds the empty body wanting.
			w.WriteHeader(http.StatusUnprocessableEntity)
		case r.Header.Get("Authorization") != "Bearer tidb-key":
			w.WriteHeader(http.StatusUnauthorized)
		case r.URL.Path == "/v4/media" && q.Get("tvdb_id") == "100" && q.Get("season") == "1" && q.Get("episode") == "3":
			_, _ = w.Write([]byte(`{"tvdb_id":100,"intro":[{"start_ms":null,"end_ms":85000}],"recap":[],"credits":[{"start_ms":2580000,"end_ms":null}],"preview":[]}`))
		case r.URL.Path == "/v4/media" && q.Get("tmdb_id") == "329865" && !q.Has("season") && !q.Has("episode"):
			_, _ = w.Write([]byte(`{"tmdb_id":329865,"intro":[],"credits":[{"start_ms":6600000,"end_ms":null}]}`))
		case r.URL.Path == "/v4/media" && q.Get("tvdb_id") == "81189":
			_, _ = w.Write([]byte(`{"tvdb_id":81189,"intro":[],"recap":[],"credits":[],"preview":[]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	return srv.URL
}

func (f *fakeIntroDB) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.asked)
}

// Without Jellyfin media segments, the player's skip times come from
// TheIntroDB, once the owner saved a key, by the show's TheTVDB id with the
// file's length, and are kept; never while metadata lookups are off.
func TestPlayerSkipFromTheIntroDB(t *testing.T) {
	tidb := &fakeIntroDB{}
	t.Setenv(EnvIntroDBURL, tidb.serve(t))
	kept, off := true, false
	w, _, h := playerWorld(t, &kept)
	h.MetadataOff = func() bool { return off }
	me := playerAs(h, 1)
	show, _ := packShow(t, w)
	id := strconv.FormatInt(show, 10)

	var started struct {
		Play string `json:"play"`
	}
	rec := playerSend(t, me, "POST", "/api/v1/player/titles/"+id+"/start", `{"season":1,"episode":3}`)
	if err := json.Unmarshal(rec.Body.Bytes(), &started); rec.Code != 200 || err != nil {
		t.Fatalf("start S1E3: %d %s", rec.Code, rec.Body)
	}
	skip := func() string {
		return playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/skip").Body.String()
	}
	if body := skip(); !strings.Contains(body, `"source":""`) || tidb.count() != 0 {
		t.Fatalf("no key, no TheIntroDB: %s (asked %d)", body, tidb.count())
	}

	owner := settingsAs(h)
	if rec := playerSend(t, owner, "PUT", "/api/v1/settings/skip-times", `{"key":"tidb-key"}`); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"key":true`) || strings.Contains(rec.Body.String(), "tidb-key") {
		t.Fatalf("save the key: %d %s", rec.Code, rec.Body)
	}
	body := skip()
	if !strings.Contains(body, `"source":"theintrodb"`) || !strings.Contains(body, `"intro":{"start_ticks":0,"end_ticks":850000000}`) || !strings.Contains(body, `"credits":{"start_ticks":25800000000,"end_ticks":0}`) {
		t.Fatalf("from TheIntroDB: %s", body)
	}
	tidb.mu.Lock()
	q := tidb.asked[0]
	tidb.mu.Unlock()
	if !strings.Contains(q, "tvdb_id=100") || !strings.Contains(q, "duration_ms=3000000") || strings.Contains(q, "tmdb_id") {
		t.Fatalf("asked %s", q)
	}
	skip()
	if tidb.count() != 1 {
		t.Fatalf("the answer is kept: asked %d times", tidb.count())
	}

	off = true
	if body := skip(); !strings.Contains(body, `"source":""`) {
		t.Fatalf("metadata off turns TheIntroDB off: %s", body)
	}
	if rec := playerSend(t, owner, "PUT", "/api/v1/settings/skip-times", `{"key":"other"}`); rec.Code != 409 {
		t.Fatalf("no new key while metadata is off: %d %s", rec.Code, rec.Body)
	}
	if rec := playerCall(t, owner, "GET", "/api/v1/settings/skip-times"); !strings.Contains(rec.Body.String(), `"metadata_off":true`) || !strings.Contains(rec.Body.String(), `"servers":true`) {
		t.Fatalf("settings answer: %s", rec.Body)
	}
	if rec := playerSend(t, owner, "PUT", "/api/v1/settings/skip-times", `{"key":""}`); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"key":false`) {
		t.Fatalf("a key can always be removed: %d %s", rec.Code, rec.Body)
	}
}

// A movie's play asks TheIntroDB by its TMDB id, with no season or episode,
// and gets where its credits start.
func TestPlayerSkipForAMovie(t *testing.T) {
	tidb := &fakeIntroDB{}
	t.Setenv(EnvIntroDBURL, tidb.serve(t))
	kept := true
	w, _, h := playerWorld(t, &kept)
	h.MetadataOff = func() bool { return false }
	me := playerAs(h, 1)
	if rec := playerSend(t, settingsAs(h), "PUT", "/api/v1/settings/skip-times", `{"key":"tidb-key"}`); rec.Code != 200 {
		t.Fatalf("save the key: %d %s", rec.Code, rec.Body)
	}
	var started struct {
		Play string `json:"play"`
	}
	rec := playerCall(t, me, "POST", "/api/v1/player/titles/"+strconv.FormatInt(w.title, 10)+"/start")
	if err := json.Unmarshal(rec.Body.Bytes(), &started); rec.Code != 200 || err != nil {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}
	body := playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/skip").Body.String()
	if !strings.Contains(body, `"source":"theintrodb"`) || !strings.Contains(body, `"credits":{"start_ticks":66000000000,"end_ticks":0}`) || !strings.Contains(body, `"intro":null`) {
		t.Fatalf("a movie's credits: %s", body)
	}
	tidb.mu.Lock()
	q := tidb.asked[len(tidb.asked)-1]
	tidb.mu.Unlock()
	if !strings.Contains(q, "tmdb_id=329865") || !strings.Contains(q, "duration_ms=7200000") || strings.Contains(q, "season") || strings.Contains(q, "mapping") {
		t.Fatalf("asked %s", q)
	}
}

// The key test asks TheIntroDB's submit route with an empty body: a 401 is
// a refused key, a complaint about the body a key it took.
func TestSkipTimesKeyTest(t *testing.T) {
	tidb := &fakeIntroDB{}
	t.Setenv(EnvIntroDBURL, tidb.serve(t))
	kept := true
	_, _, h := playerWorld(t, &kept)
	owner := settingsAs(h)
	for body, want := range map[string]string{
		`{"value":"tidb-key"}`: `"code":"works"`,
		`{"value":"wrong"}`:    `"code":"refused"`,
		`{"value":""}`:         `"code":"no_key"`,
	} {
		if rec := playerSend(t, owner, "POST", "/api/v1/settings/skip-times/test", body); rec.Code != 200 || !strings.Contains(rec.Body.String(), want) {
			t.Errorf("%s: %d %s", body, rec.Code, rec.Body)
		}
	}
}

// With no Jellyfin, Plex or Emby server there is nothing to skip in.
func TestSkipTimesNeedAServer(t *testing.T) {
	w := newWorld(t)
	h := &Handlers{Store: w.s, Vault: w.v, Linker: &Linker{Store: w.s, Vault: w.v}}
	owner := settingsAs(h)
	if rec := playerCall(t, owner, "GET", "/api/v1/settings/skip-times"); !strings.Contains(rec.Body.String(), `"servers":false`) {
		t.Fatalf("no server: %s", rec.Body)
	}
	if rec := playerSend(t, owner, "PUT", "/api/v1/settings/skip-times", `{"key":"tidb-key"}`); rec.Code != 409 {
		t.Fatalf("no key without a server: %d %s", rec.Code, rec.Body)
	}
}

// settingsAs serves h's routes to the owner.
func settingsAs(h *Handlers) http.Handler {
	mux := http.NewServeMux()
	h.Routes(mux)
	c := webserver.Caller{UserID: 1, Via: "session", Role: webserver.RoleOwner}
	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		mux.ServeHTTP(rw, r.WithContext(webserver.ContextWith(r.Context(), c)))
	})
}

// HolyArrsDev: when TheIntroDB fails, the skip answer says so (the player's
// Info tab and warning toast), and the failure isn't kept: the next ask,
// once it's back, gets the times.
func TestPlayerSkipTheIntroDBDown(t *testing.T) {
	tidb := &fakeIntroDB{down: true}
	t.Setenv(EnvIntroDBURL, tidb.serve(t))
	kept := true
	w, _, h := playerWorld(t, &kept)
	h.MetadataOff = func() bool { return false }
	me := playerAs(h, 1)
	if rec := playerSend(t, settingsAs(h), "PUT", "/api/v1/settings/skip-times", `{"key":"tidb-key"}`); rec.Code != 200 {
		t.Fatalf("save the key: %d %s", rec.Code, rec.Body)
	}
	var started struct {
		Play string `json:"play"`
	}
	rec := playerCall(t, me, "POST", "/api/v1/player/titles/"+strconv.FormatInt(w.title, 10)+"/start")
	if err := json.Unmarshal(rec.Body.Bytes(), &started); rec.Code != 200 || err != nil {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}
	skip := func() string {
		return playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/skip").Body.String()
	}
	if body := skip(); !strings.Contains(body, `"problem":"unreachable"`) || !strings.Contains(body, `"source":""`) {
		t.Fatalf("TheIntroDB down: %s", body)
	}
	tidb.mu.Lock()
	tidb.down = false
	tidb.mu.Unlock()
	if body := skip(); strings.Contains(body, "problem") || !strings.Contains(body, `"source":"theintrodb"`) {
		t.Fatalf("back again: %s", body)
	}
}
