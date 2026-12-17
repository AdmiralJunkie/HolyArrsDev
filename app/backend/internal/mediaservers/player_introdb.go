package mediaservers

// HolyArrsDev: TheIntroDB (theintrodb.org), a shared list of where intros,
// recaps and credits are in TV episodes. The player asks it only when
// Jellyfin has no media segments for an episode, and only while the owner
// has saved a key in Settings > Metadata and metadata lookups are not off.
// Its reads need no key; the key ties the requests to the owner's account
// (with higher limits). Answers are kept for a while, "nothing known" too.

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/core/database"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/outbound"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/secrets"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

const (
	// IntroDBKey is the owner's TheIntroDB key in the vault (links group, as
	// the metadata keys).
	IntroDBKey   = "theintrodb_key"
	introDBGroup = "links"
	// EnvIntroDBURL points TheIntroDB at a stand-in (tests).
	EnvIntroDBURL  = "HOLYARRS_THEINTRODB_URL"
	introDBBase    = "https://api.theintrodb.org"
	introDBKept    = 7 * 24 * time.Hour // an answer with parts
	introDBNone    = 12 * time.Hour     // "nothing known" (someone may add it)
	introDBMaxKept = 4000
)

// introDB asks TheIntroDB and keeps its answers.
type introDB struct {
	vault *secrets.Vault
	off   func() bool // metadata lookups are off
	base  string
	http  *http.Client
	mu    sync.Mutex
	kept  map[string]introKept
}

type introKept struct {
	times skipTimes
	until time.Time
}

func newIntroDB(v *secrets.Vault, off func() bool) *introDB {
	base, stand := os.Getenv(EnvIntroDBURL), true
	if base == "" {
		base, stand = introDBBase, false
	}
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.Proxy = nil
	if !stand {
		t.DialContext = outbound.PolicyDialer(outbound.PublicOnly).DialContext
	}
	return &introDB{vault: v, off: off, base: strings.TrimRight(base, "/"), http: &http.Client{Timeout: 10 * time.Second, Transport: t}, kept: map[string]introKept{}}
}

// key is the saved key; "" when none, or while metadata lookups are off.
func (d *introDB) key(ctx context.Context) string {
	if d.vault == nil || d.off != nil && d.off() {
		return ""
	}
	k, err := d.vault.Setting(ctx, introDBGroup, IntroDBKey)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(k)
}

// lookup asks TheIntroDB about a play. An episode: by TheTVDB id when the
// title has one (the only id TheIntroDB reads Jellyfin's other episode
// orders for), else TMDB, else IMDb. A movie: by TMDB, else IMDb. Either
// with the file's length, so the right cut answers.
func (d *introDB) lookup(ctx context.Context, ps *playSession) skipTimes {
	key := d.key(ctx)
	if key == "" || ps.skip == nil {
		return skipTimes{}
	}
	q := url.Values{}
	if !ps.skip.movie() {
		q.Set("season", strconv.Itoa(ps.skip.season))
		q.Set("episode", strconv.Itoa(ps.skip.number))
	}
	switch ids := ps.skip.ids; {
	case ids["tvdb"] != "" && !ps.skip.movie():
		q.Set("tvdb_id", ids["tvdb"])
		if m := jellyfinOrder(ctx, ps); m != "" {
			q.Set("mapping", m)
		}
	case ids["tmdb"] != "":
		q.Set("tmdb_id", ids["tmdb"])
	case ids["imdb"] != "":
		q.Set("imdb_id", ids["imdb"])
	default:
		return skipTimes{}
	}
	if ps.runtime > 0 {
		q.Set("duration_ms", strconv.FormatInt(ps.runtime/10_000, 10))
	}
	return d.media(ctx, key, q)
}

var errIntroRefused = errors.New("TheIntroDB refused the key")

func (d *introDB) media(ctx context.Context, key string, q url.Values) skipTimes {
	at := q.Encode()
	d.mu.Lock()
	k, ok := d.kept[at]
	d.mu.Unlock()
	if ok && time.Now().Before(k.until) {
		return k.times
	}
	times, err := d.ask(ctx, key, at)
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return skipTimes{}
		}
		log.Printf("player: TheIntroDB: %v", err)
		if errors.Is(err, errIntroRefused) {
			return skipTimes{Problem: "refused"}
		}
		return skipTimes{Problem: "unreachable"} // not kept: the next play asks again
	}
	keep := introDBKept
	if times.none() {
		keep = introDBNone
	}
	d.mu.Lock()
	if len(d.kept) >= introDBMaxKept {
		now := time.Now()
		for a, k := range d.kept {
			if now.After(k.until) || len(d.kept) >= introDBMaxKept {
				delete(d.kept, a)
			}
		}
	}
	d.kept[at] = introKept{times, time.Now().Add(keep)}
	d.mu.Unlock()
	return times
}

// ask sends one request: a 404 is "nothing known", 401 or 403 a refused key.
func (d *introDB) ask(ctx context.Context, key, query string) (skipTimes, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, d.base+"/v4/media?"+query, nil)
	if err != nil {
		return skipTimes{}, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+key)
	res, err := d.http.Do(req)
	if err != nil {
		return skipTimes{}, err
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == http.StatusNotFound:
		return skipTimes{}, nil
	case res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden:
		return skipTimes{}, errIntroRefused
	case res.StatusCode != http.StatusOK:
		return skipTimes{}, errors.New("TheIntroDB answered " + res.Status)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return skipTimes{}, err
	}
	return readIntroDB(body), nil
}

// check tells whether TheIntroDB takes key. Its lookups take any key (a key
// it doesn't know is read as none), so this asks the submit route, which
// checks the key before the body: an empty body never submits anything, and
// answers 401 or 403 for a key it refuses, else a complaint about the body
// (400 or 422).
func (d *introDB) check(ctx context.Context, key string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, d.base+"/v4/submit", strings.NewReader("{}"))
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+key)
	res, err := d.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10))
	switch res.StatusCode {
	case http.StatusUnauthorized, http.StatusForbidden:
		return errIntroRefused
	case http.StatusBadRequest, http.StatusUnprocessableEntity:
		return nil
	}
	return errors.New("TheIntroDB answered " + res.Status)
}

// introSpan is one of TheIntroDB's timestamps, in milliseconds: no start
// means the very start, no end the end of the file.
type introSpan struct {
	Start *int64 `json:"start_ms"`
	End   *int64 `json:"end_ms"`
}

type introParts struct {
	Intro   []introSpan `json:"intro"`
	Recap   []introSpan `json:"recap"`
	Credits []introSpan `json:"credits"`
}

// readIntroDB reads TheIntroDB's answer: the first of each part.
func readIntroDB(body []byte) skipTimes {
	var a introParts
	if json.Unmarshal(body, &a) != nil {
		return skipTimes{}
	}
	out := skipTimes{Intro: introPart(a.Intro), Recap: introPart(a.Recap), Credits: introPart(a.Credits)}
	if out.Credits != nil && out.Credits.Start == 0 {
		out.Credits = nil // credits from the very start are not credits
	}
	if !out.none() {
		out.Source = "theintrodb"
	}
	return out
}

func introPart(spans []introSpan) *skipPart {
	var first *skipPart
	for _, s := range spans {
		p := &skipPart{}
		if s.Start != nil {
			p.Start = max(*s.Start, 0) * 10_000
		}
		if s.End != nil {
			p.End = *s.End * 10_000
			if p.End <= p.Start {
				continue
			}
		}
		first = earlier(first, p)
	}
	return first
}

// Settings > Metadata > Skip times: the owner's TheIntroDB key.

type skipTimesAnswer struct {
	Key         bool `json:"key"`          // a key is saved (never the key itself)
	Servers     bool `json:"servers"`      // a Jellyfin, Plex or Emby server is connected
	MetadataOff bool `json:"metadata_off"` // metadata lookups are off, so TheIntroDB is too
}

func (h *Handlers) skipTimesAnswer(ctx context.Context) (skipTimesAnswer, error) {
	ms, err := enabledServers(ctx, h.Store.Read())
	if err != nil {
		return skipTimesAnswer{}, err
	}
	a := skipTimesAnswer{MetadataOff: h.MetadataOff != nil && h.MetadataOff()}
	for _, m := range ms {
		if m.Kind == "jellyfin" || m.Kind == "plex" || m.Kind == "emby" {
			a.Servers = true
		}
	}
	k, err := h.Vault.Setting(ctx, introDBGroup, IntroDBKey)
	a.Key = err == nil && strings.TrimSpace(k) != ""
	return a, nil
}

func (h *Handlers) getSkipTimes(w http.ResponseWriter, r *http.Request) {
	a, err := h.skipTimesAnswer(r.Context())
	if err != nil {
		internalError(w, err)
		return
	}
	webserver.WriteJSON(w, http.StatusOK, a)
}

const skipTimesHelp = `send {"key": "<TheIntroDB key>"}; an empty key removes it`

func (h *Handlers) putSkipTimes(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Key *string `json:"key"`
	}
	if !webserver.Decode(w, r, &in, skipTimesHelp) {
		return
	}
	if in.Key == nil || len(*in.Key) > 4096 || strings.ContainsAny(*in.Key, "\r\n") {
		webserver.Fail(w, http.StatusBadRequest, skipTimesHelp)
		return
	}
	v := strings.TrimSpace(*in.Key)
	if v != "" && v != secrets.Masked {
		a, err := h.skipTimesAnswer(r.Context())
		if err != nil {
			internalError(w, err)
			return
		}
		switch {
		case a.MetadataOff:
			webserver.Fail(w, http.StatusConflict, "metadata lookups are off, so TheIntroDB is too")
			return
		case !a.Servers:
			webserver.Fail(w, http.StatusConflict, "connect a Jellyfin, Plex or Emby server first")
			return
		}
	}
	if v != secrets.Masked {
		if err := h.Vault.SetSetting(r.Context(), introDBGroup, IntroDBKey, v, webserver.ActorOr(r, database.System)); err != nil {
			internalError(w, err)
			return
		}
	}
	h.getSkipTimes(w, r)
}

const testSkipTimesHelp = `send {"value": "<TheIntroDB key, or empty for the saved one>"}`

// testSkipTimes checks a key with TheIntroDB (introDB.check). The owner
// asked for it, so it goes out whatever the metadata mode.
func (h *Handlers) testSkipTimes(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Value string `json:"value"`
	}
	if !webserver.Decode(w, r, &in, testSkipTimesHelp) {
		return
	}
	v := strings.TrimSpace(in.Value)
	if v == "" || v == secrets.Masked {
		v, _ = h.Vault.Setting(r.Context(), introDBGroup, IntroDBKey)
		v = strings.TrimSpace(v)
	}
	answer := map[string]any{"ok": false}
	set := func(code, msg string) { answer["code"], answer["message"] = code, msg }
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	switch {
	case v == "":
		set("no_key", "Enter a key first")
	case strings.ContainsAny(v, "\r\n"):
		set("refused", "Key refused")
	default:
		d := h.introDB
		if d == nil {
			d = newIntroDB(nil, nil)
		}
		switch err := d.check(ctx, v); {
		case err == nil:
			answer["ok"] = true
			set("works", "Key works")
		case errors.Is(err, errIntroRefused):
			set("refused", "Key refused")
		default:
			set("unreachable", "Could not reach the service; try again")
		}
	}
	webserver.WriteJSON(w, http.StatusOK, answer)
}
