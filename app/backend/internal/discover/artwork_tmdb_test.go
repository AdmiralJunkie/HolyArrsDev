package discover

import (
	"bytes"
	"image"
	"image/jpeg"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/HolyArrs/holyarrs/app/backend/internal/library"
	"github.com/HolyArrs/holyarrs/app/backend/internal/metadata"
)

// toServer sends every request to srv, whatever host it names.
type toServer struct{ srv *url.URL }

func (t toServer) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.URL.Scheme, r.URL.Host = t.srv.Scheme, t.srv.Host
	return http.DefaultTransport.RoundTrip(r)
}

// route: GET /api/v1/artwork/tmdb/{size}/{file}
func TestTMDBArtworkFetchesOnceAndCaches(t *testing.T) {
	t.Parallel()
	var hits atomic.Int32
	var asked string
	pics := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		asked = r.URL.Path
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = io.WriteString(w, "JPEGBYTES")
	}))
	defer pics.Close()
	u, _ := url.Parse(pics.URL)
	art := &library.ArtworkCache{Dir: filepath.Join(t.TempDir(), "art"), Allowed: []string{metadata.ImageBase + "/"}, HTTP: &http.Client{Transport: toServer{u}}}
	var misses ArtworkBudget
	m := http.NewServeMux()
	m.HandleFunc("GET /api/v1/artwork/tmdb/{size}/{file}", func(w http.ResponseWriter, r *http.Request) { TMDBArtwork(w, r, art, &misses) })
	srv := httptest.NewServer(m)
	defer srv.Close()

	var etag string
	for i := 0; i < 2; i++ {
		res, err := http.Get(srv.URL + "/api/v1/artwork/tmdb/w342/poster1.jpg")
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if res.StatusCode != 200 || string(b) != "JPEGBYTES" || res.Header.Get("Content-Type") != "image/jpeg" {
			t.Fatalf("answer %d %q %v", res.StatusCode, b, res.Header)
		}
		if res.Header.Get("Cache-Control") != "private, max-age=31536000, immutable" {
			t.Fatalf("cache header %q", res.Header.Get("Cache-Control"))
		}
		etag = res.Header.Get("ETag")
	}
	if hits.Load() != 1 || asked != "/t/p/w342/poster1.jpg" {
		t.Fatalf("TMDB asked %d times for %s", hits.Load(), asked)
	}
	req, _ := http.NewRequest("GET", srv.URL+"/api/v1/artwork/tmdb/w342/poster1.jpg", nil)
	req.Header.Set("If-None-Match", etag)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if etag == "" || res.StatusCode != http.StatusNotModified {
		t.Fatalf("revalidate: etag %q, status %d", etag, res.StatusCode)
	}
	for _, p := range []string{"/api/v1/artwork/tmdb/w999/a.jpg", "/api/v1/artwork/tmdb/w342/a.exe"} {
		if res, _ := http.Get(srv.URL + p); res.StatusCode != 404 {
			t.Errorf("%s: %d", p, res.StatusCode)
		}
	}
}

// route: GET /api/v1/artwork/tmdb/{size}/{file}
func TestTMDBArtworkMakesA1920Copy(t *testing.T) {
	t.Parallel()
	pic := func(w, h int) []byte {
		var b bytes.Buffer
		if err := jpeg.Encode(&b, image.NewRGBA(image.Rect(0, 0, w, h)), nil); err != nil {
			t.Fatal(err)
		}
		return b.Bytes()
	}
	big, small := pic(3840, 2160), pic(1280, 720)
	pics := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/jpeg")
		if r.URL.Path == "/t/p/original/small.jpg" {
			_, _ = w.Write(small)
			return
		}
		_, _ = w.Write(big)
	}))
	defer pics.Close()
	u, _ := url.Parse(pics.URL)
	art := &library.ArtworkCache{Dir: filepath.Join(t.TempDir(), "art"), Allowed: []string{metadata.ImageBase + "/"}, HTTP: &http.Client{Transport: toServer{u}}}
	var misses ArtworkBudget
	m := http.NewServeMux()
	m.HandleFunc("GET /api/v1/artwork/tmdb/{size}/{file}", func(w http.ResponseWriter, r *http.Request) { TMDBArtwork(w, r, art, &misses) })
	srv := httptest.NewServer(m)
	defer srv.Close()

	width := func(path string) int {
		res, err := http.Get(srv.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != 200 {
			t.Fatalf("%s: %d", path, res.StatusCode)
		}
		cfg, _, err := image.DecodeConfig(res.Body)
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		return cfg.Width
	}
	if w := width("/api/v1/artwork/tmdb/original/big.jpg?size=1920"); w != 1920 {
		t.Fatalf("1920 copy is %d wide", w)
	}
	if w := width("/api/v1/artwork/tmdb/original/big.jpg"); w != 3840 {
		t.Fatalf("original is %d wide", w)
	}
	if w := width("/api/v1/artwork/tmdb/original/small.jpg?size=1920"); w != 1280 {
		t.Fatalf("a smaller original is sent as it is, got %d", w)
	}
	if w := width("/api/v1/artwork/tmdb/w1280/big.jpg?size=1920"); w != 3840 {
		t.Fatalf("size=1920 is only for original, got %d", w)
	}
}
