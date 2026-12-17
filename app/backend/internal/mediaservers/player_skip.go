package mediaservers

// HolyArrsDev: the parts of an episode or a movie the player can skip (intro,
// recap) and where its end credits start (the end screen shows while they
// roll).
// Jellyfin 10.10 and later keep media segments for an item when a plugin
// fills them in (Intro Skipper, for one); without them TheIntroDB answers,
// when the owner saved a key for it (player_introdb.go). The player asks
// once a play has started, so the lookup never holds up the picture.

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
	"github.com/HolyArrs/holyarrs/app/backend/internal/mediafiles"
)

// skipWait bounds the whole lookup, Jellyfin and TheIntroDB together.
const skipWait = 6 * time.Second

// skipPart is one part of an episode, in ticks; End 0 runs to the end.
type skipPart struct {
	Start int64 `json:"start_ticks"`
	End   int64 `json:"end_ticks"`
}

// skipTimes are a play's parts; a nil part is not known.
type skipTimes struct {
	Source string `json:"source"` // jellyfin, theintrodb, or "" (none known)
	// Problem says why none are known when TheIntroDB was asked and failed:
	// "unreachable" (down, an error or no answer) or "refused" (the saved key);
	// "" otherwise. The player's Info tab and its warning toast show it.
	Problem string    `json:"problem,omitempty"`
	Intro   *skipPart `json:"intro"`
	Recap   *skipPart `json:"recap"`
	Credits *skipPart `json:"credits"`
}

func (s skipTimes) none() bool { return s.Intro == nil && s.Recap == nil && s.Credits == nil }

// playSkip is what a play keeps to look up its parts: a show's episode
// (season and number set), or a movie (both 0).
type playSkip struct {
	series string            // a show's id on the server ("" for a movie)
	ids    map[string]string // the Library title's source ids (tvdb, tmdb, imdb)
	season int
	number int
}

func (q *playSkip) movie() bool { return q.series == "" }

// skipIDs are the title's ids TheIntroDB may be asked by (a TMDB id
// copied from another source's field is left out).
func skipIDs(t mediafiles.Title) map[string]string {
	return map[string]string{"tvdb": t.SourceIDs["tvdb"], "tmdb": t.TrustedTMDB(), "imdb": t.SourceIDs["imdb"]}
}

// playerSkip answers a play's parts for the player: Jellyfin's media
// segments first, else TheIntroDB.
func (h *Handlers) playerSkip(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	ps, err := h.plays.begin(who.UserID, r.PathValue("play"))
	if err != nil {
		webserver.FailNoStore(w, http.StatusNotFound, "no such play")
		return
	}
	defer h.plays.done(ps)
	var out skipTimes
	if ps.skip != nil {
		ctx, cancel := context.WithTimeout(r.Context(), skipWait)
		defer cancel()
		out = ps.srv.segments(ctx, ps)
		if out.none() && h.introDB != nil {
			out = h.introDB.lookup(ctx, ps)
		}
	}
	webserver.WriteJSONNoStore(w, http.StatusOK, out)
}

// jellyfinSegments reads the episode's Intro, Recap and Outro segments; none
// when Jellyfin has no plugin filling them in, is older than media
// segments, or does not answer.
func jellyfinSegments(ctx context.Context, ps *playSession) skipTimes {
	q := url.Values{"includeSegmentTypes": {"Intro", "Recap", "Outro"}}
	addr := strings.TrimRight(ps.server.URL, "/") + "/MediaSegments/" + url.PathEscape(ps.item) + "?" + q.Encode()
	res, err := playerFetch(ctx, ps.server, ps.in, http.MethodGet, addr, nil)
	if err != nil {
		return skipTimes{}
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return skipTimes{}
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	if err != nil {
		return skipTimes{}
	}
	return readSegments(body)
}

// segmentOf are Jellyfin's segment types by name and by number (a
// segment written straight into its database may carry the number).
var segmentOf = map[string]string{"intro": "intro", "5": "intro", "recap": "recap", "3": "recap", "outro": "credits", "4": "credits"}

// readSegments reads Jellyfin's media segments: the first of each kind.
func readSegments(body []byte) skipTimes {
	var page struct {
		Items []struct {
			Type       json.RawMessage `json:"Type"`
			StartTicks int64           `json:"StartTicks"`
			EndTicks   int64           `json:"EndTicks"`
		} `json:"Items"`
	}
	if json.Unmarshal(body, &page) != nil {
		return skipTimes{}
	}
	var out skipTimes
	for _, s := range page.Items {
		if s.EndTicks > 0 && s.EndTicks <= s.StartTicks {
			continue
		}
		p := &skipPart{Start: max(s.StartTicks, 0), End: s.EndTicks}
		switch segmentOf[strings.ToLower(strings.Trim(string(s.Type), `"`))] {
		case "intro":
			out.Intro = earlier(out.Intro, p)
		case "recap":
			out.Recap = earlier(out.Recap, p)
		case "credits":
			if p.Start > 0 { // credits from the very start are not credits
				out.Credits = earlier(out.Credits, p)
			}
		}
	}
	if !out.none() {
		out.Source = "jellyfin"
	}
	return out
}

func earlier(a, b *skipPart) *skipPart {
	if a == nil || b.Start < a.Start {
		return b
	}
	return a
}

// jellyfinOrder is how TheIntroDB should read the show's season and
// episode numbers (its mapping) given the order Jellyfin shows them in:
// "" for the usual aired order, or when the show can't be read.
func jellyfinOrder(ctx context.Context, ps *playSession) string {
	q := url.Values{"userId": {ps.in.AccountID}}
	res, err := playerFetch(ctx, ps.server, ps.in, http.MethodGet, strings.TrimRight(ps.server.URL, "/")+"/Items/"+url.PathEscape(ps.skip.series)+"?"+q.Encode(), nil)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return ""
	}
	var it struct {
		DisplayOrder string `json:"DisplayOrder"`
	}
	if json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&it) != nil {
		return ""
	}
	return introMapping[strings.ToLower(it.DisplayOrder)]
}

// introMapping turns Jellyfin's display orders into TheIntroDB's mappings;
// any order not listed reads as the aired one.
var introMapping = map[string]string{"absolute": "absolute", "dvd": "dvd", "alternate": "alternate", "regional": "regional", "alternatedvd": "altdvd"}
