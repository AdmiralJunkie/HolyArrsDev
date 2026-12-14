package mediaservers

// HolyArrsDev: the player's audio and subtitle tracks and its quality (player_tracks.go).

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// trackServer answers the fake movie's PlaybackInfo with tracks: Japanese
// (1, Jellyfin's pick) and English 5.1 audio (2), English text subtitles
// (3, Jellyfin's pick) and French picture ones (4, burned when asked for),
// its WebVTT and the person's remember settings.
type trackServer struct {
	mu       sync.Mutex
	bodies   []map[string]any
	remember bool
	reasons  func(maxBitrate float64) string // Jellyfin's TranscodeReasons for a request's limit; nil: none
}

func (ts *trackServer) serve(w http.ResponseWriter, r *http.Request) bool {
	switch {
	case r.Method == http.MethodPost && r.URL.Path == "/Items/mv-9/PlaybackInfo":
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		ts.mu.Lock()
		ts.bodies = append(ts.bodies, body)
		ts.mu.Unlock()
		audio, sub, frDelivery := 1, 3, "External"
		// As Jellyfin: picked tracks count only for the media source named.
		if body["MediaSourceId"] == "mv-9" {
			if v, ok := body["AudioStreamIndex"].(float64); ok {
				audio = int(v)
			}
			if v, ok := body["SubtitleStreamIndex"].(float64); ok {
				sub = int(v)
			}
		}
		if sub == 4 {
			frDelivery = "Encode"
		}
		why := ""
		if ts.reasons != nil {
			limit, _ := body["MaxStreamingBitrate"].(float64)
			why = "&TranscodeReasons=" + ts.reasons(limit)
		}
		_, _ = fmt.Fprintf(w, `{"MediaSources":[{"Id":"mv-9","RunTimeTicks":72000000000,"Bitrate":9000000,
"TranscodingUrl":"/videos/mv-9/master.m3u8?DeviceId=dev-player-1&MediaSourceId=mv-9&PlaySessionId=ps-1&ApiKey=secret-key%s",
"DefaultAudioStreamIndex":%d,"DefaultSubtitleStreamIndex":%d,"MediaStreams":[
{"Type":"Video","Index":0,"Codec":"hevc","Height":1080},
{"Type":"Audio","Index":1,"Codec":"ac3","Language":"jpn","DisplayTitle":"Japanese 5.1","Channels":6,"IsDefault":true},
{"Type":"Audio","Index":2,"Codec":"eac3","Language":"eng","DisplayTitle":"English 5.1","Channels":6},
{"Type":"Subtitle","Index":3,"Codec":"subrip","Language":"eng","DisplayTitle":"English","IsTextSubtitleStream":true,"DeliveryMethod":"External"},
{"Type":"Subtitle","Index":4,"Codec":"PGSSUB","Language":"fre","DisplayTitle":"French","IsForced":true,"DeliveryMethod":"%s"}]}],"PlaySessionId":"ps-1"}`, why, audio, sub, frDelivery)
		return true
	case r.Method == http.MethodGet && r.URL.Path == "/Videos/mv-9/mv-9/Subtitles/3/Stream.vtt":
		w.Header().Set("Content-Type", "text/vtt")
		_, _ = w.Write([]byte("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nWe should have turned back.\n"))
		return true
	case r.Method == http.MethodGet && r.URL.Path == "/Users/jf-user-1":
		ts.mu.Lock()
		on := ts.remember
		ts.mu.Unlock()
		_, _ = fmt.Fprintf(w, `{"Id":"jf-user-1","Configuration":{"RememberAudioSelections":%t,"RememberSubtitleSelections":%t}}`, on, on)
		return true
	}
	return false
}

func (ts *trackServer) asked() []map[string]any {
	ts.mu.Lock()
	defer ts.mu.Unlock()
	return append([]map[string]any(nil), ts.bodies...)
}

type startedTracks struct {
	Play   string `json:"play"`
	Tracks struct {
		Audio         []playTrack `json:"audio"`
		Subtitles     []playTrack `json:"subtitles"`
		AudioIndex    int         `json:"audio_index"`
		SubtitleIndex int         `json:"subtitle_index"`
		Burned        bool        `json:"burned"`
		Video         string      `json:"video"`
		SourceBitrate int64       `json:"source_bitrate"`
		MaxBitrate    int64       `json:"max_bitrate"`
		Remux         bool        `json:"remux"`
	} `json:"tracks"`
}

func startTracks(t *testing.T, h http.Handler, title int64, body string) startedTracks {
	t.Helper()
	rec := playerSend(t, h, "POST", "/api/v1/player/titles/"+strconv.FormatInt(title, 10)+"/start", body)
	var s startedTracks
	if err := json.Unmarshal(rec.Body.Bytes(), &s); rec.Code != 200 || err != nil {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}
	return s
}

func TestPlayerTracks(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	ts := &trackServer{}
	f.extra = ts.serve
	me := playerAs(h, 1)
	s := startTracks(t, me, w.title, `{}`)
	tr := s.Tracks
	if len(tr.Audio) != 2 || len(tr.Subtitles) != 2 || tr.AudioIndex != 1 || tr.SubtitleIndex != 3 || tr.Burned || tr.Video != "1080p · HEVC" ||
		tr.SourceBitrate != 9000000 || tr.MaxBitrate != playerBitrate {
		t.Fatalf("tracks: %+v", tr)
	}
	if a := tr.Audio[1]; a.Title != "English 5.1" || a.Language != "eng" || a.Channels != 6 || a.Codec != "eac3" {
		t.Fatalf("English audio: %+v", a)
	}
	if fr := tr.Subtitles[1]; fr.Text || !fr.Forced || fr.Codec != "pgssub" {
		t.Fatalf("French subtitles: %+v", fr)
	}
	// Jellyfin picks the tracks: none are named in the request.
	if b := ts.asked()[0]; b["AudioStreamIndex"] != nil || b["SubtitleStreamIndex"] != nil {
		t.Fatalf("asked for tracks: %v", b)
	}
	base := "/api/v1/player/plays/" + s.Play
	if rec := playerCall(t, me, "GET", base+"/subtitles/3"); rec.Code != 200 || !strings.HasPrefix(rec.Body.String(), "WEBVTT") ||
		rec.Header().Get("Content-Type") != "text/vtt; charset=utf-8" || rec.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("subtitles: %d %v %s", rec.Code, rec.Header(), rec.Body)
	}
	// Picture subtitles are burned in, never relayed; nor are another person's.
	if rec := playerCall(t, me, "GET", base+"/subtitles/4"); rec.Code != 404 {
		t.Fatalf("picture subtitles: %d", rec.Code)
	}
	if rec := playerCall(t, playerAs(h, 2), "GET", base+"/subtitles/3"); rec.Code != 404 {
		t.Fatalf("someone else's subtitles: %d", rec.Code)
	}
	// The reports name the tracks; switching text subtitles off is reported without a restart.
	waitFor(t, func() bool { return len(f.reported()) >= 1 })
	if r := f.reported()[0]; !strings.Contains(r, `"AudioStreamIndex":1`) || !strings.Contains(r, `"SubtitleStreamIndex":3`) {
		t.Fatalf("started report: %s", r)
	}
	if rec := playerSend(t, me, "POST", base+"/progress", `{"position_ticks":900000000,"subtitle_index":-1}`); rec.Code != 204 {
		t.Fatalf("progress: %d", rec.Code)
	}
	if r := f.reported(); !strings.Contains(r[len(r)-1], `"SubtitleStreamIndex":-1`) {
		t.Fatalf("progress report: %v", r)
	}

	// Another audio track, the French subtitles and 4 Mbps: asked for, and the subtitles come burned in.
	s = startTracks(t, me, w.title, `{"start_ticks":900000000,"transcode":true,"audio":2,"subtitle":4,"max_bitrate":4000000}`)
	b := ts.asked()[len(ts.asked())-1]
	if b["AudioStreamIndex"] != float64(2) || b["SubtitleStreamIndex"] != float64(4) || b["MaxStreamingBitrate"] != float64(4000000) || b["MediaSourceId"] != "mv-9" {
		t.Fatalf("asked: %v", b)
	}
	if !s.Tracks.Burned || s.Tracks.AudioIndex != 2 || s.Tracks.SubtitleIndex != 4 || s.Tracks.MaxBitrate != 4000000 {
		t.Fatalf("switched: %+v", s.Tracks)
	}
	if rec := playerSend(t, me, "POST", "/api/v1/player/plays/"+s.Play+"/progress", `{"position_ticks":1,"subtitle_index":3}`); rec.Code != 204 {
		t.Fatalf("progress: %d", rec.Code)
	}
}

// The next episode starts with the tracks most like the episode before's,
// only when the person's Jellyfin profile remembers selections.
func TestPlayerLikeTracks(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	ts := &trackServer{}
	f.extra = ts.serve
	me := playerAs(h, 1)
	like := `{"like":{"audio":{"codec":"eac3","title":"English 5.1","language":"eng","rel":1},"subtitle_off":true}}`
	s := startTracks(t, me, w.title, like)
	if n := len(ts.asked()); n != 1 || s.Tracks.AudioIndex != 1 || s.Tracks.SubtitleIndex != 3 {
		t.Fatalf("not remembered: asked %d, %+v", n, s.Tracks)
	}
	ts.remember = true
	s = startTracks(t, me, w.title, like)
	b := ts.asked()
	if len(b) != 3 || b[2]["AudioStreamIndex"] != float64(2) || b[2]["SubtitleStreamIndex"] != float64(-1) {
		t.Fatalf("remembered: %v", b)
	}
	if s.Tracks.AudioIndex != 2 || s.Tracks.SubtitleIndex != -1 {
		t.Fatalf("tracks: %+v", s.Tracks)
	}
}

func TestPlayerTrackRules(t *testing.T) {
	for _, c := range []struct {
		want           playWant
		direct, stream int64
	}{
		{playWant{}, playerDirectMax, playerBitrate},            // Auto, not measured
		{playWant{bitrate: 8_000_000}, 8_000_000, 4_000_000},    // Auto: the Quality rate below the connection's limit
		{playWant{bitrate: 36_000_000}, 36_000_000, 20_000_000}, // 80% of 45 Mbps
		{playWant{bitrate: 90_000_000}, 90_000_000, 40_000_000}, // the highest rate
		{playWant{bitrate: 1_000_000}, 1_000_000, 1_000_000},    // below the lowest: the limit itself
		{playWant{transcode: true, bitrate: 40_000_000}, 40_000_000, 40_000_000},
		{playWant{transcode: true, bitrate: 1}, 1, playerMinBitrate},
		{playWant{original: true, bitrate: 4_000_000}, playerDirectMax, playerOriginalMax},
	} {
		if d, s := c.want.directCap(), c.want.transcodeCap(); d != c.direct || s != c.stream {
			t.Errorf("%+v: direct %d stream %d", c.want, d, s)
		}
	}
	for _, c := range []struct {
		want  playWant
		remux int64
	}{
		{playWant{bitrate: 95_000_000}, 95_000_000}, // Auto on a fast connection: a copy may use it all
		{playWant{bitrate: 400_000_000}, playerOriginalMax},
		{playWant{bitrate: 8_000_000}, 8_000_000}, // a slow one too: its transcode rate is 4 Mbps
		{playWant{}, 0}, // not measured
		{playWant{transcode: true, bitrate: 40_000_000}, 0},
		{playWant{original: true, bitrate: 90_000_000}, 0},
	} {
		if r := c.want.remuxCap(); r != c.remux {
			t.Errorf("%+v: remux %d", c.want, r)
		}
	}
	like := &likeTrack{Codec: "ac3", Language: "eng", Rel: 0}
	if likeScore(like, mediaStream{Codec: "AC3", Language: "eng"}, 0) != 4 || likeScore(like, mediaStream{Language: "eng"}, 3) != 2 {
		t.Error("scores")
	}
	if likeScore(&likeTrack{Language: "und"}, mediaStream{Language: "und"}, 1) != 0 {
		t.Error("und matched")
	}
}

func TestPlayerSpeed(t *testing.T) {
	kept := true
	_, _, h := playerWorld(t, &kept)
	rec := playerCall(t, playerAs(h, 1), "GET", "/api/v1/player/speed?kb=3")
	if rec.Code != 200 || rec.Body.Len() != 3<<10 || rec.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("speed: %d %d", rec.Code, rec.Body.Len())
	}
}

// Under Auto on a fast connection a stream that copies the picture may use the
// whole connection; when the picture would be transcoded anyway, it is asked
// again with the usual transcode rate.
func TestPlayerAutoRemuxUsesTheConnection(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	me := playerAs(h, 1)

	// A 9 Mbps file over a 95 Mbps connection: remuxed within it, asked once.
	ts := &trackServer{reasons: func(limit float64) string {
		if limit >= 9_000_000 {
			return "ContainerNotSupported"
		}
		return "ContainerBitrateExceedsLimit"
	}}
	f.extra = ts.serve
	s := startTracks(t, me, w.title, `{"max_bitrate":95000000}`)
	if b := ts.asked(); len(b) != 1 || b[0]["MaxStreamingBitrate"] != float64(95_000_000) {
		t.Fatalf("asked: %v", b)
	}
	if !s.Tracks.Remux || s.Tracks.MaxBitrate != 95_000_000 {
		t.Fatalf("remux: %+v", s.Tracks)
	}

	// A file the picture of which is transcoded even then: asked again at the highest Quality rate within it.
	ts = &trackServer{reasons: func(float64) string { return "VideoCodecNotSupported" }}
	f.extra = ts.serve
	s = startTracks(t, me, w.title, `{"max_bitrate":95000000}`)
	b := ts.asked()
	if len(b) != 2 || b[0]["MaxStreamingBitrate"] != float64(95_000_000) || b[1]["MaxStreamingBitrate"] != float64(40_000_000) {
		t.Fatalf("asked: %v", b)
	}
	if s.Tracks.Remux || s.Tracks.MaxBitrate != 40_000_000 {
		t.Fatalf("transcode: %+v", s.Tracks)
	}

	// A slow connection: a remux within its limit, asked once.
	ts = &trackServer{reasons: func(float64) string { return "ContainerNotSupported" }}
	f.extra = ts.serve
	startTracks(t, me, w.title, `{"max_bitrate":8000000}`)
	if b := ts.asked(); len(b) != 1 || b[0]["MaxStreamingBitrate"] != float64(8_000_000) {
		t.Fatalf("slow: %v", b)
	}
}
