package mediaservers

// HolyArrsDev: what the player tells Jellyfin the browser plays (player_profiles.go).

import (
	"encoding/json"
	"strings"
	"testing"
)

func profileJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestPlayerProfilesPlainBrowser(t *testing.T) {
	// HEVC without a limit (not smooth and in hardware) is not taken.
	c := browserCan{Video: []string{"h264", "hevc"}, Audio: []string{"aac", "ac3"}}
	if got := strings.Join(c.videoCodecs(), ","); got != "h264" || c.remuxes() {
		t.Fatalf("codecs %q remux %v", got, c.remuxes())
	}
	tp := profileJSON(t, transcodingProfiles(c))
	if !strings.HasPrefix(tp, `[{"AudioCodec":"aac","BreakOnNonKeyFrames":true,"Container":"ts"`) || strings.Count(tp, "Container") != 1 {
		t.Fatalf("transcoding: %s", tp)
	}
	cp := profileJSON(t, codecProfiles(c))
	if !strings.Contains(cp, `"Codec":"h264"`) || strings.Contains(cp, "hevc") || !strings.Contains(cp, `"Property":"VideoRangeType","Value":"SDR"`) || !strings.Contains(cp, "IsSecondaryAudio") {
		t.Fatalf("codec profiles: %s", cp)
	}
	if dp := profileJSON(t, directPlayProfiles(c)); dp != `[{"AudioCodec":"aac,ac3","Container":"mp4,m4v","Type":"Video","VideoCodec":"h264"}]` {
		t.Fatalf("direct: %s", dp)
	}
	if directPlayProfiles(browserCan{}) != nil {
		t.Fatal("a browser that plays nothing")
	}
}

func TestPlayerProfilesRemux(t *testing.T) {
	c := browserCan{
		Video:  []string{"h264", "hevc", "av1", "vp9"},
		Audio:  []string{"aac", "eac3", "opus"},
		Limits: map[string]codecLimit{"hevc": {Height: 2160, Bits: 10, HDR: true}, "av1": {Height: 1080, Bits: 8}, "vp9": {Height: 1080, Bits: 8}},
	}
	tp := transcodingProfiles(c)
	if len(tp) != 2 {
		t.Fatalf("profiles: %v", tp)
	}
	first := tp[0].(map[string]any)
	if first["Container"] != "mp4" || first["VideoCodec"] != "h264,hevc,av1" || first["AudioCodec"] != "aac,eac3,opus" || first["MaxAudioChannels"] != "6" {
		t.Fatalf("fMP4: %v", first)
	}
	if tp[1].(map[string]any)["Container"] != "ts" {
		t.Fatalf("TS after: %v", tp[1])
	}
	cp := profileJSON(t, codecProfiles(c))
	for _, want := range []string{
		`{"Codec":"hevc","Conditions":[{"Condition":"LessThanEqual","IsRequired":false,"Property":"VideoBitDepth","Value":"10"},{"Condition":"EqualsAny","IsRequired":false,"Property":"VideoRangeType","Value":"SDR|HDR10|HDR10Plus|HLG|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithHLG"},{"Condition":"LessThanEqual","IsRequired":false,"Property":"Height","Value":"2160"},{"Condition":"EqualsAny","IsRequired":false,"Property":"VideoProfile","Value":"main|main 10"},{"Condition":"LessThanEqual","IsRequired":false,"Property":"VideoLevel","Value":"153"}],"Type":"Video"}`,
		`{"Codec":"av1","Conditions":[{"Condition":"LessThanEqual","IsRequired":false,"Property":"VideoBitDepth","Value":"8"},{"Condition":"EqualsAny","IsRequired":false,"Property":"VideoRangeType","Value":"SDR"},{"Condition":"LessThanEqual","IsRequired":false,"Property":"Height","Value":"1080"}],"Type":"Video"}`,
	} {
		if !strings.Contains(cp, want) {
			t.Fatalf("codec profiles %s\nmissing %s", cp, want)
		}
	}
	if strings.Contains(cp, "|DOVI|") || strings.Contains(cp, "DOVIWithEL") {
		t.Fatal("Dolby Vision without an HDR base layer stays a transcode")
	}
	dp := profileJSON(t, directPlayProfiles(c))
	if !strings.Contains(dp, `"VideoCodec":"h264,hevc,av1"`) || !strings.Contains(dp, `"AudioCodec":"opus","Container":"webm","Type":"Video","VideoCodec":"av1,vp9"`) {
		t.Fatalf("direct: %s", dp)
	}
}

func TestPlayerPictureCopied(t *testing.T) {
	for in, want := range map[string]bool{
		"/videos/x/master.m3u8?ApiKey=k&TranscodeReasons=ContainerNotSupported,%20AudioCodecNotSupported": true,
		"/videos/x/master.m3u8?TranscodeReasons=ContainerNotSupported,VideoRangeTypeNotSupported":         false,
		"/videos/x/master.m3u8?transcodeReasons=ContainerBitrateExceedsLimit":                             false,
		"/videos/x/master.m3u8?ApiKey=k": false,
	} {
		if got := pictureCopied(in); got != want {
			t.Errorf("%s: %v", in, got)
		}
	}
	// Picture subtitles burned in: Jellyfin names only the audio, but the whole picture is encoded again.
	sub := 4
	burned := mediaSource{
		TranscodingURL:             "/videos/x/master.m3u8?TranscodeReasons=AudioCodecNotSupported,DirectPlayError",
		DefaultSubtitleStreamIndex: &sub,
		MediaStreams:               []mediaStream{{Type: "Subtitle", Index: 4, Codec: "PGSSUB", DeliveryMethod: "Encode"}},
	}
	if copiesPicture(burned) {
		t.Error("a stream with burned subtitles counted as copying the picture")
	}
	burned.MediaStreams[0].DeliveryMethod = "External"
	if !copiesPicture(burned) {
		t.Error("a stream with subtitles beside it should copy the picture")
	}
	if got := videoWords(mediaStream{Codec: "hevc", Height: 2160, VideoRangeType: "DOVIWithHDR10"}); got != "2160p · HEVC · Dolby Vision" {
		t.Errorf("words %q", got)
	}
	if got := videoWords(mediaStream{Codec: "av1", Height: 1080, VideoRangeType: "SDR"}); got != "1080p · AV1" {
		t.Errorf("words %q", got)
	}
}

// A browser that plays HEVC in hardware gets the fMP4 stream offered first.
func TestPlayerRemuxRequest(t *testing.T) {
	kept := true
	w, f, h := playerWorld(t, &kept)
	ts := &trackServer{}
	f.extra = ts.serve
	startTracks(t, playerAs(h, 1), w.title, `{"can":{"video":["h264","hevc"],"audio":["aac"],"limits":{"hevc":{"height":2160,"bits":10,"hdr":false}}}}`)
	b := ts.asked()
	last := profileJSON(t, b[len(b)-1]["DeviceProfile"])
	if !strings.Contains(last, `"TranscodingProfiles":[{"AudioCodec":"aac","BreakOnNonKeyFrames":true,"Container":"mp4"`) || !strings.Contains(last, `"VideoCodec":"h264,hevc"`) {
		t.Fatalf("transcode profile: %s", last)
	}
	if first := profileJSON(t, b[0]["DeviceProfile"]); !strings.Contains(first, `"DirectPlayProfiles":[{"AudioCodec":"aac","Container":"mp4,m4v","Type":"Video","VideoCodec":"h264,hevc"}]`) {
		t.Fatalf("direct profile: %s", first)
	}
}

func TestPlayerProfilesDolbyVision(t *testing.T) {
	tv := func(dv string) string {
		c := browserCan{
			Video:  []string{"h264", "hevc", "av1"},
			Audio:  []string{"aac"},
			Limits: map[string]codecLimit{"hevc": {Height: 2160, Bits: 10, HDR: true}, "av1": {Height: 2160, Bits: 10, HDR: true}},
			DV:     dv,
		}
		return profileJSON(t, codecProfiles(c))
	}
	full := tv("full")
	if strings.Count(full, `SDR|HDR10|HDR10Plus|HLG|DOVI|DOVIWithHDR10|DOVIWithHLG|DOVIWithSDR|DOVIWithHDR10Plus|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid`) != 2 {
		t.Fatalf("a Dolby Vision TV takes every kind in HEVC and AV1: %s", full)
	}
	fb := tv("fallback")
	if !strings.Contains(fb, `"Value":"SDR|HDR10|HDR10Plus|HLG|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid|DOVIWithHLG"`) || strings.Contains(fb, "|DOVI|") {
		t.Fatalf("an HDR TV without it takes the HDR10 and HLG layers, not profile 5: %s", fb)
	}
	if b := tv(""); strings.Contains(b, "|DOVI|") || strings.Contains(b, "DOVIWithEL") || !strings.Contains(b, "DOVIWithHDR10") {
		t.Fatalf("a browser takes the base-layer kinds only: %s", b)
	}
	// No HDR limit (an SDR screen): no Dolby Vision either, whatever it says.
	sdr := browserCan{Video: []string{"h264", "hevc"}, Limits: map[string]codecLimit{"hevc": {Height: 2160, Bits: 10}}, DV: "full"}
	if strings.Contains(profileJSON(t, codecProfiles(sdr)), "DOVI") {
		t.Fatal("Dolby Vision needs an HDR limit")
	}
	var c browserCan
	if err := json.Unmarshal([]byte(`{"video":["h264"],"dv":"full"}`), &c); err != nil || c.DV != "full" {
		t.Fatalf("dv from the request: %+v %v", c, err)
	}
}

// The browser's HEVC level goes with its size: 5.1 (153) for 4K, 4 (120) for
// 1080p, as Jellyfin's web app sends it.
func TestPlayerProfilesHEVCLevel(t *testing.T) {
	for _, c := range []struct {
		limit codecLimit
		want  string
	}{
		{codecLimit{Height: 2160, Bits: 10, HDR: true}, `"Property":"VideoLevel","Value":"153"`},
		{codecLimit{Height: 1080, Bits: 8}, `"Property":"VideoLevel","Value":"120"`},
	} {
		cp := profileJSON(t, codecProfiles(browserCan{Video: []string{"h264", "hevc"}, Limits: map[string]codecLimit{"hevc": c.limit}}))
		if !strings.Contains(cp, c.want) {
			t.Errorf("%+v: %s", c.limit, cp)
		}
	}
}

func TestPlayerProfilesBaseLayer(t *testing.T) {
	can := func(hdr bool) string {
		c := browserCan{Video: []string{"h264", "hevc", "av1"}, Audio: []string{"aac"},
			Limits: map[string]codecLimit{"hevc": {Height: 2160, Bits: 10, HDR: hdr}, "av1": {Height: 2160, Bits: 10, HDR: hdr}}}
		return profileJSON(t, codecProfiles(c))
	}
	hdr := can(true)
	if !strings.Contains(hdr, `"Value":"SDR|HDR10|HDR10Plus|HLG|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithHLG"`) ||
		!strings.Contains(hdr, `"Value":"SDR|HDR10|HDR10Plus|HLG|DOVIWithHDR10|DOVIWithHDR10Plus"`) {
		t.Fatalf("an HDR browser takes Dolby Vision with an HDR base layer in HEVC and AV1: %s", hdr)
	}
	if strings.Contains(hdr, "|DOVI|") || strings.Contains(hdr, "DOVIWithEL") || strings.Contains(hdr, "DOVIInvalid") {
		t.Fatalf("profiles 5 and 7 stay a transcode in a browser: %s", hdr)
	}
	if strings.Contains(can(false), "DOVI") {
		t.Fatal("no HDR limit, no Dolby Vision")
	}
}
