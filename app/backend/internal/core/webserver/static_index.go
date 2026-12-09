package webserver

import (
	"io"
	"net/http"
	"path"
)

// HolyArrsDev: serveIndexFile hands out an index.html inside the built app
// (the TV app's /_app/tv/index.html) as it is, where http.FileServer would
// redirect to its folder. It answers false when the file can't be read so,
// and the caller then falls back to the file server.
func serveIndexFile(w http.ResponseWriter, r *http.Request, name string) bool {
	f, err := Files.Open(name)
	if err != nil {
		return false
	}
	defer f.Close()
	rs, ok := f.(io.ReadSeeker)
	if !ok {
		return false
	}
	st, err := f.Stat()
	if err != nil {
		return false
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	http.ServeContent(w, r, path.Base(name), st.ModTime(), rs)
	return true
}
