package mediaservers

import (
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"
)

// showEpisodes is the fake Jellyfin's show sr-1 as the player's sign-in sees
// it: a special, S1E1 watched, S1E2 stopped part way, S1E3 not started, and
// S1E4, which the server only knows of (no file).
const showEpisodes = `{"Items":[
 {"Id":"ep-01","Name":"Behind the scenes","ParentIndexNumber":0,"IndexNumber":1,"RunTimeTicks":12000000000,"LocationType":"FileSystem","UserData":{"PlaybackPositionTicks":0,"Played":false}},
 {"Id":"ep-11","Name":"Good News About Hell","ParentIndexNumber":1,"IndexNumber":1,"RunTimeTicks":30000000000,"LocationType":"FileSystem","UserData":{"PlaybackPositionTicks":0,"Played":true,"LastPlayedDate":"2026-11-01T20:00:00.0000000Z"}},
 {"Id":"ep-12","Name":"Half Loop","ParentIndexNumber":1,"IndexNumber":2,"RunTimeTicks":30000000000,"LocationType":"FileSystem","UserData":{"PlaybackPositionTicks":600000000,"Played":false,"LastPlayedDate":"2026-11-02T20:00:00.0000000Z"}},
 {"Id":"ep-13","Name":"In Perpetuity","ParentIndexNumber":1,"IndexNumber":3,"RunTimeTicks":30000000000,"LocationType":"FileSystem","UserData":{"PlaybackPositionTicks":0,"Played":false}},
 {"Id":"ep-14","Name":"The You You Are","ParentIndexNumber":1,"IndexNumber":4,"LocationType":"Virtual","UserData":{"Played":false}}
]}`

type epView struct {
	Season  int    `json:"season"`
	Episode int    `json:"episode"`
	Name    string `json:"name"`
	Resume  int64  `json:"resume_ticks"`
}

// A show plays episode by episode: Play offers the person's next one (the
// one they stopped part way through), any episode with a file plays when
// asked for, the start answers the episode after it for Next episode, and
// the play is reported to Jellyfin as that episode.
func TestPlayerPlaysAnEpisode(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	me := playerAs(h, 1)
	show, _ := packShow(t, w)
	id := strconv.FormatInt(show, 10)

	var can struct {
		Playable bool    `json:"playable"`
		Reason   string  `json:"reason"`
		Resume   int64   `json:"resume_ticks"`
		Episode  *epView `json:"episode"`
		Servers  []struct {
			Episode *epView `json:"episode"`
		} `json:"servers"`
	}
	rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+id)
	if err := json.Unmarshal(rec.Body.Bytes(), &can); err != nil || !can.Playable || can.Episode == nil || can.Episode.Season != 1 || can.Episode.Episode != 2 || can.Resume != 600000000 || len(can.Servers) != 1 || can.Servers[0].Episode == nil {
		t.Fatalf("next up is S1E2, stopped at a minute: %s", rec.Body)
	}
	// ?episodes=1 lists what the server has, for the title page's episode cards: S1E4 has no file there.
	var all struct {
		Episodes []struct {
			Season  int   `json:"season"`
			Episode int   `json:"episode"`
			Resume  int64 `json:"resume_ticks"`
			Played  bool  `json:"played"`
		} `json:"episodes"`
	}
	rec = playerCall(t, me, "GET", "/api/v1/player/titles/"+id+"?episodes=1")
	if err := json.Unmarshal(rec.Body.Bytes(), &all); err != nil || len(all.Episodes) != 4 || all.Episodes[0].Season != 0 || !all.Episodes[1].Played || all.Episodes[2].Resume != 600000000 || all.Episodes[3].Episode != 3 {
		t.Fatalf("the episode list: %s", rec.Body)
	}
	if rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+id); strings.Contains(rec.Body.String(), `"episodes"`) {
		t.Fatalf("no list unless asked: %s", rec.Body)
	}
	rec = playerCall(t, me, "GET", "/api/v1/player/titles/"+id+"?season=1&episode=3")
	can.Episode = nil
	if err := json.Unmarshal(rec.Body.Bytes(), &can); err != nil || can.Episode == nil || can.Episode.Episode != 3 || can.Episode.Name != "In Perpetuity" || can.Resume != 0 {
		t.Fatalf("S1E3 asked for: %s", rec.Body)
	}
	if rec := playerCall(t, me, "GET", "/api/v1/player/titles/"+id+"?season=1&episode=4"); !strings.Contains(rec.Body.String(), `"playable":false`) || !strings.Contains(rec.Body.String(), `"reason":"not_found"`) {
		t.Fatalf("S1E4 has no file on the server: %s", rec.Body)
	}

	var started struct {
		Play    string  `json:"play"`
		URL     string  `json:"url"`
		Title   string  `json:"title"`
		Episode *epView `json:"episode"`
		Next    *epView `json:"next"`
	}
	rec = playerSend(t, me, "POST", "/api/v1/player/titles/"+id+"/start", `{"start_ticks":600000000}`)
	if err := json.Unmarshal(rec.Body.Bytes(), &started); rec.Code != 200 || err != nil || started.Episode == nil || started.Episode.Episode != 2 || started.Next == nil || started.Next.Episode != 3 || started.Title != "Severance" {
		t.Fatalf("start next up: %d %s", rec.Code, rec.Body)
	}
	// HolyArrsDev: the episode's intro and credits, from Jellyfin's media segments.
	rec = playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/skip")
	if body := rec.Body.String(); rec.Code != 200 || !strings.Contains(body, `"source":"jellyfin"`) || !strings.Contains(body, `"intro":{"start_ticks":300000000,"end_ticks":900000000}`) ||
		!strings.Contains(body, `"credits":{"start_ticks":27000000000,"end_ticks":30000000000}`) || !strings.Contains(body, `"recap":null`) {
		t.Fatalf("skip times from the media segments: %d %s", rec.Code, body)
	}
	if rec := playerCall(t, playerAs(h, 2), "GET", "/api/v1/player/plays/"+started.Play+"/skip"); rec.Code != 404 {
		t.Fatalf("someone else's play: %d", rec.Code)
	}
	if !strings.Contains(f.askedAll(), "POST /Items/ep-12/PlaybackInfo") {
		t.Fatalf("PlaybackInfo is asked of the episode: %s", f.askedAll())
	}
	waitFor(t, func() bool { return strings.Contains(strings.Join(f.reported(), "\n"), `"ItemId":"ep-12"`) })
	if rec := playerSend(t, me, "POST", "/api/v1/player/plays/"+started.Play+"/stop", `{"position_ticks":900000000}`); rec.Code != 204 {
		t.Fatalf("stop: %d %s", rec.Code, rec.Body)
	}

	started.Next = nil
	rec = playerSend(t, me, "POST", "/api/v1/player/titles/"+id+"/start", `{"season":1,"episode":3}`)
	if err := json.Unmarshal(rec.Body.Bytes(), &started); rec.Code != 200 || err != nil || started.Episode == nil || started.Episode.Episode != 3 || started.Next != nil || !strings.Contains(rec.Body.String(), `"next":null`) || strings.Contains(rec.Body.String(), "credits") {
		t.Fatalf("the last episode with a file has no next one: %d %s", rec.Code, rec.Body)
	}
	rec = playerSend(t, me, "POST", "/api/v1/player/titles/"+id+"/start", `{"season":0,"episode":1}`)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"name":"Behind the scenes"`) || !strings.Contains(rec.Body.String(), `"next":null`) {
		t.Fatalf("a special plays when asked for, with no next one: %d %s", rec.Code, rec.Body)
	}
	if rec := playerSend(t, me, "POST", "/api/v1/player/titles/"+id+"/start", `{"season":2,"episode":1}`); rec.Code != 404 || !strings.Contains(rec.Body.String(), `"reason":"not_found"`) {
		t.Fatalf("an episode the server lacks: %d %s", rec.Code, rec.Body)
	}
	if !strings.Contains(f.askedAll(), "/Shows/sr-1/Episodes?") {
		t.Fatalf("episodes are read with the person's sign-in: %s", f.askedAll())
	}
}

// askedAll is every request the fake was sent, one a line (reports are sent in the background).
func (f *fakeJellyfinPlayer) askedAll() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return strings.Join(f.asked, "\n")
}

func TestPlayerNextUp(t *testing.T) {
	day := func(d int) time.Time { return time.Date(2026, 11, d, 20, 0, 0, 0, time.UTC) }
	ep := func(s, n int, played bool, resume int64, when time.Time) playEpisode {
		return playEpisode{item: "e" + strconv.Itoa(s) + "-" + strconv.Itoa(n), season: s, number: n, last: n, played: played, resume: resume, when: when}
	}
	code := func(e playEpisode, ok bool) string {
		if !ok {
			return "none"
		}
		return "S" + strconv.Itoa(e.season) + "E" + strconv.Itoa(e.number)
	}
	cases := []struct {
		name string
		eps  []playEpisode
		want string
	}{
		{"nothing watched: the first episode, not the special", []playEpisode{ep(0, 1, false, 0, time.Time{}), ep(1, 1, false, 0, time.Time{}), ep(1, 2, false, 0, time.Time{})}, "S1E1"},
		{"stopped part way: that one", []playEpisode{ep(1, 1, true, 0, day(1)), ep(1, 2, false, 5, day(2)), ep(1, 3, false, 0, time.Time{})}, "S1E2"},
		{"watched one: the next not watched", []playEpisode{ep(1, 1, true, 0, day(1)), ep(1, 2, true, 0, day(2)), ep(1, 3, false, 0, time.Time{})}, "S1E3"},
		{"across seasons", []playEpisode{ep(1, 1, true, 0, day(1)), ep(2, 1, false, 0, time.Time{})}, "S2E1"},
		{"the latest played counts, not the furthest", []playEpisode{ep(1, 1, false, 0, time.Time{}), ep(1, 2, true, 0, day(5)), ep(1, 3, true, 0, day(1)), ep(1, 4, false, 0, time.Time{})}, "S1E4"},
		{"rewatched an early one: the next not watched after it", []playEpisode{ep(1, 1, true, 0, day(9)), ep(1, 2, true, 0, day(2)), ep(1, 3, false, 0, time.Time{})}, "S1E3"},
		{"the last watched: back to the first not watched", []playEpisode{ep(1, 1, false, 0, time.Time{}), ep(1, 2, true, 0, day(3))}, "S1E1"},
		{"all watched: the first episode", []playEpisode{ep(1, 1, true, 0, day(1)), ep(1, 2, true, 0, day(2))}, "S1E1"},
		{"only specials", []playEpisode{ep(0, 1, false, 0, time.Time{})}, "S0E1"},
		{"no episodes", nil, "none"},
	}
	for _, c := range cases {
		if got := code(nextUp(c.eps)); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}

	// A file holding two episodes is found by either number, and the next one comes after both.
	two := playEpisode{item: "d", season: 1, number: 1, last: 2}
	eps := []playEpisode{ep(0, 1, false, 0, time.Time{}), two, ep(1, 3, false, 0, time.Time{}), ep(2, 1, false, 0, time.Time{})}
	s, n := 1, 2
	if got, ok := pickEpisode(eps, &s, &n); !ok || got.item != "d" {
		t.Errorf("S1E2 is in the double episode: %+v %v", got, ok)
	}
	if got := code(following(eps, two)); got != "S1E3" {
		t.Errorf("after the double episode: %s", got)
	}
	if got := code(following(eps, eps[2])); got != "S2E1" {
		t.Errorf("after a season's last: %s", got)
	}
	if got := code(following(eps, eps[3])); got != "none" {
		t.Errorf("after the last: %s", got)
	}
	if got := code(following(eps, eps[0])); got != "none" {
		t.Errorf("after a special: %s", got)
	}
}
