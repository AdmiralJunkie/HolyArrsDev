package mediaservers

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"
)

func TestReadTrickplay(t *testing.T) {
	two := `{"Trickplay":{"src-a":{"320":{"Width":320,"Height":180,"TileWidth":10,"TileHeight":10,"ThumbnailCount":540,"Interval":10000},"640":{"Width":640,"Height":360,"TileWidth":5,"TileHeight":5,"ThumbnailCount":540,"Interval":10000}},"src-b":{"480":{"Width":480,"Height":270,"TileWidth":8,"TileHeight":8,"ThumbnailCount":90,"Interval":5000}}}}`
	for _, c := range []struct {
		name, body, source string
		ok                 bool
		want               trickplayInfo
	}{
		{"the size nearest 320", two, "src-a", true, trickplayInfo{320, 180, 10, 10, 540, 10000}},
		{"the playing version", two, "src-b", true, trickplayInfo{480, 270, 8, 8, 90, 5000}},
		{"an unknown version among several", two, "src-c", false, trickplayInfo{}},
		{"the only version", `{"Trickplay":{"x":{"240":{"Width":240,"Height":100,"TileWidth":10,"TileHeight":10,"ThumbnailCount":3,"Interval":1000}}}}`, "src-c", true, trickplayInfo{240, 100, 10, 10, 3, 1000}},
		{"a tie goes to the larger", `{"Trickplay":{"s":{"220":{"Width":220,"Height":90,"TileWidth":1,"TileHeight":1,"ThumbnailCount":1,"Interval":1},"420":{"Width":420,"Height":180,"TileWidth":1,"TileHeight":1,"ThumbnailCount":1,"Interval":1}}}}`, "s", true, trickplayInfo{420, 180, 1, 1, 1, 1}},
		{"a size missing parts is left out", `{"Trickplay":{"s":{"320":{"Width":320,"Height":180,"TileWidth":10,"TileHeight":10,"ThumbnailCount":0,"Interval":10000}}}}`, "s", false, trickplayInfo{}},
		{"none", `{"Id":"mv-9"}`, "s", false, trickplayInfo{}},
		{"not json", `<html>`, "s", false, trickplayInfo{}},
	} {
		got, ok := readTrickplay([]byte(c.body), c.source)
		if ok != c.ok || got != c.want {
			t.Errorf("%s: got %+v %v, want %+v %v", c.name, got, ok, c.want, c.ok)
		}
	}
}

// The player asks how a play's frames lie in their tiles, then fetches a
// tile through HolyArrs; another person cannot.
func TestPlayerTrickplay(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	tile := []byte("\xff\xd8 a tile \xff\xd9")
	var asked []string
	f.extra = func(rw http.ResponseWriter, r *http.Request) bool {
		switch {
		case r.URL.Path == "/Items/mv-9" && r.URL.Query().Get("fields") == "Trickplay":
			asked = append(asked, r.URL.String())
			_, _ = rw.Write([]byte(`{"Id":"mv-9","Trickplay":{"mv-9":{"320":{"Width":320,"Height":134,"TileWidth":10,"TileHeight":10,"ThumbnailCount":720,"Interval":10000}}}}`))
			return true
		case r.URL.Path == "/Videos/mv-9/Trickplay/320/3.jpg":
			asked = append(asked, r.URL.String())
			rw.Header().Set("Content-Type", "image/jpeg")
			_, _ = rw.Write(tile)
			return true
		}
		return false
	}
	me := playerAs(h, 1)
	var started struct {
		Play string `json:"play"`
	}
	rec := playerCall(t, me, "POST", "/api/v1/player/titles/"+strconv.FormatInt(w.title, 10)+"/start")
	if err := json.Unmarshal(rec.Body.Bytes(), &started); rec.Code != 200 || err != nil {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}
	got := playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/trickplay")
	if got.Code != 200 || !strings.Contains(got.Body.String(), `"trickplay":{"width":320,"height":134,"columns":10,"rows":10,"count":720,"interval_ms":10000}`) {
		t.Fatalf("trickplay: %d %s", got.Code, got.Body)
	}
	pic := playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/trickplay/320/3")
	if pic.Code != 200 || pic.Body.String() != string(tile) || pic.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("tile: %d %q %s", pic.Code, pic.Body, pic.Header())
	}
	if len(asked) != 2 || !strings.Contains(asked[1], "mediaSourceId=mv-9") || !strings.Contains(asked[0], "userId=jf-user-1") {
		t.Fatalf("asked the server %v", asked)
	}
	if rec := playerCall(t, me, "GET", "/api/v1/player/plays/"+started.Play+"/trickplay/x/3"); rec.Code != 404 {
		t.Fatalf("a bad width: %d", rec.Code)
	}
	if rec := playerCall(t, playerAs(h, 2), "GET", "/api/v1/player/plays/"+started.Play+"/trickplay"); rec.Code != 404 {
		t.Fatalf("someone else's play: %d", rec.Code)
	}
}
