package mediaservers

// The built-in player (HolyArrsDev fork): relaying a play to the browser.
// Playlists are rewritten so every address in them becomes a number into the
// play's own list; a file played as it is is passed through by ranges. See
// player.go.

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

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
