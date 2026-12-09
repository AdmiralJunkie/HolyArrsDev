package webserver

import (
	"strings"
	"testing"
	"testing/fstest"
)

// HolyArrsDev: the webOS wrapper opens /_app/tv/index.html; http.FileServer
// alone would redirect it to /_app/tv/, which the handler answers with 404.
func TestServesTheTVAppsIndex(t *testing.T) {
	was := Files
	t.Cleanup(func() { Files = was })
	Files = fstest.MapFS{
		"index.html":          {Data: []byte("<html>web</html>")},
		"_app/tv/index.html":  {Data: []byte("<html>tv</html>")},
		"_app/tv/ping.png":    {Data: []byte("png")},
		"_app/tv/assets/a.js": {Data: []byte("js")},
	}
	w := get(t, "/_app/tv/index.html")
	if w.Code != 200 || w.Body.String() != "<html>tv</html>" || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/html") {
		t.Fatalf("/_app/tv/index.html: %d %q %q", w.Code, w.Header().Get("Location"), w.Body.String())
	}
	if c := w.Header().Get("Cache-Control"); c != "no-cache" {
		t.Errorf("cache %q, want no-cache", c)
	}
	for _, p := range []string{"/_app/tv/ping.png", "/_app/tv/assets/a.js"} {
		if w := get(t, p); w.Code != 200 {
			t.Errorf("%s: %d", p, w.Code)
		}
	}
}
