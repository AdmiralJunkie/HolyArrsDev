package mediaservers

// The built-in player (HolyArrsDev fork): what HolyArrs tells Jellyfin this
// browser plays, so Jellyfin sends the file as it is, or copies its picture
// into the stream (a remux), whenever the browser can show it; and transcodes
// only what it can't.
//
// H.264 (8 bits, SDR) is always taken. HEVC, AV1 and VP9 are taken only when
// the browser said how far it plays them smoothly and power-efficiently (in
// hardware: navigator.mediaCapabilities), up to that height, bit depth and
// HDR; anything beyond is transcoded as before, so a browser never ends up
// decoding a heavy film in software. A browser that takes HDR also takes Dolby
// Vision films with an HDR10, HDR10+ or HLG base layer (profiles 8.1, 8.4 and
// AV1's 10.1): it shows that base layer and passes over the Dolby Vision data
// (baseLayerRanges). The TV app says what its TV shows of it (browserCan.DV),
// and its HDR codecs then take Dolby Vision as Jellyfin's own LG app does
// (dvRanges).
//
// A remux needs fMP4 segments (browsers play HEVC and AV1 in HLS only in
// fMP4); when the browser takes neither, the stream stays the MPEG-TS
// H.264/AAC one it always was. The fMP4 stream also keeps the film's own
// surround audio (AC3, E-AC3) for browsers that play it. H.264 is listed
// first, so what Jellyfin does transcode is still H.264.

import (
	"net/url"
	"strconv"
	"strings"
)

// codecLimit is how far the browser plays a codec smoothly and in hardware.
type codecLimit struct {
	Height int  `json:"height"` // 0: no limit given
	Bits   int  `json:"bits"`   // 8 or 10
	HDR    bool `json:"hdr"`    // HDR10, HDR10+ and HLG (the browser shows or tone-maps them)
}

// videoCodecs is what the browser plays of H.264, HEVC, AV1 and VP9: H.264
// when it says so, the others only with a limit.
func (c browserCan) videoCodecs() []string {
	var out []string
	for _, v := range strings.Split(codecList(c.Video, directVideo), ",") {
		if _, ok := c.Limits[v]; v == "h264" || (v != "" && ok) {
			out = append(out, v)
		}
	}
	return out
}

func (c browserCan) plays(codec string) bool {
	for _, v := range c.videoCodecs() {
		if v == codec {
			return true
		}
	}
	return false
}

// limitOf is a codec's limit (H.264: 8 bits SDR, any size).
func (c browserCan) limitOf(codec string) codecLimit {
	l := c.Limits[codec]
	if codec == "h264" {
		return codecLimit{Height: l.Height, Bits: 8}
	}
	if l.Bits != 10 {
		l.Bits = 8
	}
	return l
}

// only keeps the codecs of a list that are in some.
func only(list []string, some ...string) []string {
	var out []string
	for _, c := range list {
		for _, s := range some {
			if c == s {
				out = append(out, c)
			}
		}
	}
	return out
}

// directPlayProfiles are the files the browser plays as they are: MP4 with
// H.264, HEVC or AV1, and WebM with VP9 or AV1. None when it plays nothing.
func directPlayProfiles(c browserCan) []any {
	video, audio := c.videoCodecs(), strings.Split(codecList(c.Audio, directAudio), ",")
	var out []any
	if v, a := only(video, "h264", "hevc", "av1"), only(audio, "aac", "mp3", "opus", "flac", "ac3", "eac3"); len(v) > 0 && len(a) > 0 {
		out = append(out, map[string]any{"Container": "mp4,m4v", "Type": "Video", "VideoCodec": strings.Join(v, ","), "AudioCodec": strings.Join(a, ",")})
	}
	if v, a := only(video, "vp9", "av1"), only(audio, "opus", "vorbis"); len(v) > 0 && len(a) > 0 {
		out = append(out, map[string]any{"Container": "webm", "Type": "Video", "VideoCodec": strings.Join(v, ","), "AudioCodec": strings.Join(a, ",")})
	}
	return out
}

// remuxes tells whether the browser plays a codec beyond H.264 in HLS (fMP4).
func (c browserCan) remuxes() bool { return c.plays("hevc") || c.plays("av1") }

// transcodingProfiles: fMP4 HLS first when the browser plays HEVC or AV1
// (Jellyfin uses the first), then the MPEG-TS H.264/AAC stream as always.
func transcodingProfiles(c browserCan) []any {
	ts := map[string]any{
		"Container": "ts", "Type": "Video", "VideoCodec": "h264", "AudioCodec": "aac", "Context": "Streaming",
		"Protocol": "hls", "MaxAudioChannels": "2", "MinSegments": "1", "BreakOnNonKeyFrames": true,
	}
	if !c.remuxes() {
		return []any{ts}
	}
	audio := append([]string{"aac"}, only(strings.Split(codecList(c.Audio, directAudio), ","), "mp3", "ac3", "eac3", "flac", "opus")...)
	channels := "2"
	if len(only(audio, "ac3", "eac3")) > 0 {
		channels = "6"
	}
	fmp4 := map[string]any{
		"Container": "mp4", "Type": "Video", "VideoCodec": strings.Join(only(c.videoCodecs(), "h264", "hevc", "av1"), ","), "AudioCodec": strings.Join(audio, ","),
		"Context": "Streaming", "Protocol": "hls", "MaxAudioChannels": channels, "MinSegments": "1", "BreakOnNonKeyFrames": true,
	}
	return []any{fmp4, ts}
}

// codecProfiles hold each codec to what the browser plays of it; anything
// beyond is transcoded. A browser plays a file's first audio track only
// (IsSecondaryAudio, as Jellyfin's web app asks).
func codecProfiles(c browserCan) []any {
	cond := func(kind, prop, value string) map[string]any {
		return map[string]any{"Condition": kind, "Property": prop, "Value": value, "IsRequired": false}
	}
	out := []any{}
	codecs := c.videoCodecs()
	if len(codecs) == 0 {
		codecs = []string{"h264"}
	}
	for _, v := range codecs {
		l := c.limitOf(v)
		ranges := "SDR"
		if l.HDR && v != "h264" {
			ranges = "SDR|HDR10|HDR10Plus|HLG" + dvRanges(c.DV, v)
		}
		conds := []any{cond("LessThanEqual", "VideoBitDepth", strconv.Itoa(l.Bits)), cond("EqualsAny", "VideoRangeType", ranges)}
		if l.Height > 0 {
			conds = append(conds, cond("LessThanEqual", "Height", strconv.Itoa(l.Height)))
		}
		if v == "hevc" {
			profiles := "main"
			if l.Bits >= 10 {
				profiles = "main|main 10"
			}
			conds = append(conds, cond("EqualsAny", "VideoProfile", profiles))
			if l.Height > 0 {
				conds = append(conds, cond("LessThanEqual", "VideoLevel", hevcLevel(l)))
			}
		}
		out = append(out, map[string]any{"Type": "Video", "Codec": v, "Conditions": conds})
	}
	return append(out, map[string]any{"Type": "VideoAudio", "Conditions": []any{cond("Equals", "IsSecondaryAudio", "false")}})
}

// dvRanges are the Dolby Vision kinds an HDR codec takes on a TV, as
// Jellyfin's own web app lists them for LG TVs (browserDeviceProfile.js):
//   - "full", a TV that shows Dolby Vision: every kind, in HEVC and AV1. Jellyfin
//     then copies the picture with its Dolby Vision kept and labelled (dvh1, or
//     hvc1 with the Dolby Vision codec added for profile 8), so the TV switches
//     to Dolby Vision. LG TVs also play the HDR10 layer of profile 7 (with an
//     enhancement layer) and of files whose Dolby Vision setup is odd.
//   - "fallback", an HDR TV without it: the kinds with an HDR10 or HLG layer
//     under the Dolby Vision, in HEVC (and AV1 with HDR10), so they play as
//     HDR10 or HLG instead of being transcoded to SDR. Profile 5 (Dolby Vision
//     alone) is still transcoded.
//
// Browsers send no DV and get the base-layer kinds (baseLayerRanges).
func dvRanges(dv, codec string) string {
	switch {
	case dv == "full" && (codec == "hevc" || codec == "av1"):
		return "|DOVI|DOVIWithHDR10|DOVIWithHLG|DOVIWithSDR|DOVIWithHDR10Plus|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid"
	case dv == "fallback" && codec == "hevc":
		return "|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid|DOVIWithHLG"
	case dv == "fallback" && codec == "av1":
		return "|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithEL|DOVIWithELHDR10Plus|DOVIInvalid"
	}
	return baseLayerRanges(codec)
}

// hevcLevel is the highest HEVC level the browser decodes, from the size it
// passed (player-caps.ts asks for 4K as level 5.1, L153, and 1080p as level
// 4, L120), as Jellyfin's web app sends it.
func hevcLevel(l codecLimit) string {
	if l.Height >= 2160 {
		return "153"
	}
	return "120"
}

// baseLayerRanges are the Dolby Vision kinds a browser that shows HDR still
// plays: those whose base layer is plain HDR10, HDR10+ or HLG. Without them
// Jellyfin 12.4's stream start refuses to copy such a film to a browser that
// lists HDR10 alone and encodes it again, tone-mapped to SDR, although its
// plan said copy; Jellyfin's own web app lists them and gets the copy. Profile
// 5 (no base layer to fall back on) and 7 (two layers) stay a transcode.
func baseLayerRanges(codec string) string {
	switch codec {
	case "hevc":
		return "|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithHLG"
	case "av1":
		return "|DOVIWithHDR10|DOVIWithHDR10Plus"
	}
	return ""
}

// videoReasons are Jellyfin's transcode reasons that mean the picture itself
// is transcoded (any other reason, such as the container or the audio, leaves
// the picture copied as it is: a remux).
var videoReasons = []string{"VideoCodecNotSupported", "VideoProfileNotSupported", "VideoRangeTypeNotSupported", "VideoCodecTagNotSupported",
	"VideoLevelNotSupported", "VideoResolutionNotSupported", "VideoBitDepthNotSupported", "VideoFramerateNotSupported", "VideoRotationNotSupported",
	"RefFramesNotSupported", "AnamorphicVideoNotSupported", "InterlacedVideoNotSupported", "ContainerBitrateExceedsLimit", "VideoBitrateNotSupported",
	"SubtitleCodecNotSupported", "UnknownVideoStreamInfo"}

// copiesPicture is whether a stream copies the picture: its address names no
// picture reason (pictureCopied) and its subtitles aren't burned in. Jellyfin
// leaves burning out of the reasons when the stream is converted anyway (for
// its audio), yet burning means the whole picture is encoded again.
func copiesPicture(src mediaSource) bool {
	return pictureCopied(src.TranscodingURL) && !tracksOf(src, 0).Burned
}

// pictureCopied tells from a transcode's address whether Jellyfin copies the
// picture (its TranscodeReasons name none of videoReasons); false when it
// gives no reasons.
func pictureCopied(transcodingURL string) bool {
	u, err := url.Parse(transcodingURL)
	if err != nil {
		return false
	}
	var reasons string
	for k, v := range u.Query() {
		if strings.EqualFold(k, "TranscodeReasons") && len(v) > 0 {
			reasons = v[0]
		}
	}
	if reasons == "" {
		return false
	}
	for _, r := range strings.Split(reasons, ",") {
		for _, v := range videoReasons {
			if strings.EqualFold(strings.TrimSpace(r), v) {
				return false
			}
		}
	}
	return true
}

// rangeWords names a picture's HDR the way the player shows it ("" for SDR).
func rangeWords(r string) string {
	switch {
	case r == "" || r == "SDR" || r == "Unknown":
		return ""
	case r == "HDR10Plus":
		return "HDR10+"
	case strings.HasPrefix(r, "DOVI"):
		return "Dolby Vision"
	}
	return r
}
