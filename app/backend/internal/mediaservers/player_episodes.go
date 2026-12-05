package mediaservers

// The built-in player (HolyArrsDev fork): shows. A show plays episode by
// episode. HolyArrs finds the show on the server as it finds a movie (by its
// provider ids), then reads the show's episodes with the person's own sign-in:
// the ones the server has a file for, with the person's resume point and
// watched mark on each. From that list it plays the episode asked for (season
// and number), or, when none is asked for, the person's next one:
//
//   - the episode they last played, when they stopped part way through it;
//   - else the first one not watched after the last one they watched;
//   - else the first one not watched; else the first episode.
//
// Specials (season 0) play when asked for by number, but are never "next".
// Episodes are matched by the server's season and episode numbers, which
// follow the server's own episode order.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/accounts"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

// maxEpisodeList is the most one show's episode list may weigh.
const maxEpisodeList = 16 << 20

// playEpisode is one episode a person can play from a server.
type playEpisode struct {
	item    string // the server's id for the episode
	season  int
	number  int
	last    int // the last episode a file holding several covers; else number
	name    string
	resume  int64 // the person's resume point, in ticks
	runtime int64 // the episode's length, in ticks
	played  bool  // the person has watched it
	when    time.Time
}

// view is an episode as the web app reads it.
func (e playEpisode) view() map[string]any {
	return map[string]any{"season": e.season, "episode": e.number, "last": e.last, "name": e.name, "resume_ticks": e.resume, "runtime_ticks": e.runtime, "played": e.played}
}

// is says whether e is (or holds) episode number of season.
func (e playEpisode) is(season, number int) bool {
	return e.season == season && number >= e.number && number <= e.last
}

// jellyfinEpisodes reads the episodes of the show tg (a series) that the
// server has a file for, in season and episode order, with the person's
// resume point and watched mark on each.
func jellyfinEpisodes(ctx context.Context, tg playerTarget, in accounts.PlayerSignIn) ([]playEpisode, error) {
	q := url.Values{"userId": {in.AccountID}, "enableUserData": {"true"}, "enableImages": {"false"}}
	addr := strings.TrimRight(tg.server.URL, "/") + "/Shows/" + url.PathEscape(tg.item) + "/Episodes?" + q.Encode()
	res, err := playerFetch(ctx, tg.server, in, http.MethodGet, addr, nil)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusUnauthorized {
		return nil, errEpisodesSignIn
	}
	if res.StatusCode/100 != 2 {
		return nil, fmt.Errorf("the server answered %d", res.StatusCode)
	}
	var body struct {
		Items []struct {
			ID                string `json:"Id"`
			Name              string `json:"Name"`
			ParentIndexNumber *int   `json:"ParentIndexNumber"`
			IndexNumber       *int   `json:"IndexNumber"`
			IndexNumberEnd    *int   `json:"IndexNumberEnd"`
			RunTimeTicks      int64  `json:"RunTimeTicks"`
			LocationType      string `json:"LocationType"`
			UserData          struct {
				PlaybackPositionTicks int64  `json:"PlaybackPositionTicks"`
				Played                bool   `json:"Played"`
				LastPlayedDate        string `json:"LastPlayedDate"`
			} `json:"UserData"`
		} `json:"Items"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, maxEpisodeList)).Decode(&body); err != nil {
		return nil, fmt.Errorf("reading the episodes: %w", err)
	}
	var out []playEpisode
	for _, it := range body.Items {
		// An episode the server only knows of (no file) is "Virtual".
		if it.ID == "" || it.ParentIndexNumber == nil || it.IndexNumber == nil || strings.EqualFold(it.LocationType, "Virtual") {
			continue
		}
		e := playEpisode{item: it.ID, season: *it.ParentIndexNumber, number: *it.IndexNumber, name: it.Name,
			resume: max(it.UserData.PlaybackPositionTicks, 0), runtime: max(it.RunTimeTicks, 0), played: it.UserData.Played}
		e.last = e.number
		if it.IndexNumberEnd != nil && *it.IndexNumberEnd > e.number {
			e.last = *it.IndexNumberEnd
		}
		if t, err := time.Parse(time.RFC3339Nano, it.UserData.LastPlayedDate); err == nil {
			e.when = t
		}
		out = append(out, e)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].season != out[j].season {
			return out[i].season < out[j].season
		}
		return out[i].number < out[j].number
	})
	return out, nil
}

var errEpisodesSignIn = errors.New("the server refused the sign-in")

// regular is the episodes outside the specials, in order.
func regular(eps []playEpisode) []playEpisode {
	var out []playEpisode
	for _, e := range eps {
		if e.season > 0 {
			out = append(out, e)
		}
	}
	return out
}

// nextUp is the episode a person plays when they don't name one (see the top
// of this file); false when the server has none.
func nextUp(eps []playEpisode) (playEpisode, bool) {
	reg := regular(eps)
	if len(reg) == 0 {
		if len(eps) > 0 {
			return eps[0], true
		}
		return playEpisode{}, false
	}
	last := -1
	for i, e := range reg {
		if (e.played || e.resume > 0) && (last < 0 || !e.when.Before(reg[last].when)) {
			last = i
		}
	}
	if last < 0 {
		return reg[0], true
	}
	if e := reg[last]; !e.played && e.resume > 0 {
		return e, true
	}
	for _, e := range reg[last+1:] {
		if !e.played {
			return e, true
		}
	}
	for _, e := range reg {
		if !e.played {
			return e, true
		}
	}
	return reg[0], true
}

// pickEpisode is the episode asked for (season and number both set), else
// the person's next one.
func pickEpisode(eps []playEpisode, season, number *int) (playEpisode, bool) {
	if season == nil || number == nil {
		return nextUp(eps)
	}
	for _, e := range eps {
		if e.is(*season, *number) {
			return e, true
		}
	}
	return playEpisode{}, false
}

// following is the episode after cur in order, watched or not; false after
// the last one, and for a special.
func following(eps []playEpisode, cur playEpisode) (playEpisode, bool) {
	if cur.season <= 0 {
		return playEpisode{}, false
	}
	for _, e := range regular(eps) {
		if e.season > cur.season || e.season == cur.season && e.number > cur.last {
			return e, true
		}
	}
	return playEpisode{}, false
}

// episodeQuery reads ?season=&episode= (both, or neither).
func episodeQuery(r *http.Request) (season, number *int) {
	s, err1 := strconv.Atoi(r.URL.Query().Get("season"))
	n, err2 := strconv.Atoi(r.URL.Query().Get("episode"))
	if err1 != nil || err2 != nil || s < 0 || n < 0 {
		return nil, nil
	}
	return &s, &n
}

// playerShowTitle answers GET titles/{id} for a show: each server the person
// can play it from with the episode Play plays there (the one asked for, else
// their next one) and their resume point in it. A server that can't list the
// episodes, or doesn't have the one asked for, is left out. With ?episodes=1
// it also lists every episode the server Play uses has (season, number, name,
// resume point, watched), for the title page's episode cards.
func (h *Handlers) playerShowTitle(ctx context.Context, w http.ResponseWriter, r *http.Request, opts []playOption, first playOption) {
	season, number := episodeQuery(r)
	servers := make([]map[string]any, 0, len(opts))
	var top map[string]any
	var topEps []playEpisode
	var resume, runtime int64
	signIn := false
	for _, o := range opts {
		eps, err := o.srv.episodes(ctx, o.tg, o.in)
		if err != nil {
			signIn = signIn || errors.Is(err, errEpisodesSignIn)
			log.Printf("player: %s: reading a show's episodes: %v", o.tg.server.Name, err)
			continue
		}
		ep, ok := pickEpisode(eps, season, number)
		if !ok {
			continue
		}
		view := ep.view()
		servers = append(servers, map[string]any{"id": o.id(), "kind": o.tg.server.Kind, "name": o.tg.server.Name, "resume_ticks": ep.resume, "runtime_ticks": ep.runtime, "episode": view})
		if top == nil || o.id() == first.id() {
			top, resume, runtime, topEps = view, ep.resume, ep.runtime, eps
		}
	}
	if len(servers) == 0 {
		reason := "not_found"
		if signIn {
			reason = "sign_in"
		}
		webserver.WriteJSONNoStore(w, http.StatusOK, map[string]any{"playable": false, "reason": reason})
		return
	}
	server := first.id()
	if !hasServer(servers, server) {
		server = servers[0]["id"].(int64)
	}
	out := map[string]any{
		"playable": true, "servers": servers, "server": server, "resume_ticks": resume, "runtime_ticks": runtime, "episode": top,
	}
	if r.URL.Query().Get("episodes") == "1" {
		list := make([]map[string]any, 0, len(topEps))
		for _, e := range topEps {
			list = append(list, e.view())
		}
		out["episodes"] = list
	}
	webserver.WriteJSONNoStore(w, http.StatusOK, out)
}

func hasServer(servers []map[string]any, id int64) bool {
	for _, s := range servers {
		if s["id"].(int64) == id {
			return true
		}
	}
	return false
}

// startEpisode picks the episode a show's play starts (season and number, or
// the person's next one) and points tg at it; the following episode comes
// with it, for the player's Next episode. On failure it has answered w.
func startEpisode(ctx context.Context, w http.ResponseWriter, opt playOption, tg *playerTarget, season, number *int) (cur, next map[string]any, ok bool) {
	eps, err := opt.srv.episodes(ctx, *tg, opt.in)
	switch {
	case errors.Is(err, errEpisodesSignIn):
		failPlayer(w, http.StatusConflict, "sign_in", "Jellyfin refused your sign-in: reconnect Jellyfin in My account")
		return nil, nil, false
	case err != nil:
		log.Printf("player: %s: reading a show's episodes: %v", tg.server.Name, err)
		failPlayer(w, http.StatusBadGateway, "server", "the Jellyfin server did not list this show's episodes")
		return nil, nil, false
	}
	ep, found := pickEpisode(eps, season, number)
	if !found {
		failPlayer(w, http.StatusNotFound, "not_found", "Jellyfin does not have this episode yet")
		return nil, nil, false
	}
	tg.item, tg.season, tg.number = ep.item, ep.season, ep.number
	if n, ok := following(eps, ep); ok {
		next = n.view()
	}
	return ep.view(), next, true
}
