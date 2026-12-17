package mediaservers

// The built-in player (HolyArrsDev fork): a play's audio and subtitle tracks
// and its quality, for the player's Settings panel (step 4).
//
// Jellyfin decides as its own apps have it decide: the tracks it picks are
// from the person's Jellyfin profile (preferred audio and subtitle language,
// subtitle mode), or the ones they last used on this film or episode when
// their profile remembers selections. HolyArrs reports the tracks playing
// with each playback report, so Jellyfin keeps remembering them. Text
// subtitles are fetched as WebVTT and drawn by the player (switching them
// needs no restart); picture subtitles (PGS, VobSub) are burned into a
// transcode by Jellyfin. Another audio track or another quality restarts
// the play at the same place.
//
// The next episode of a show starts with the tracks most like the ones the
// episode before used, scored the way Jellyfin's web app scores them, when
// the person's Jellyfin profile remembers audio or subtitle selections.

import (
	"context"
	"encoding/json"
	"io"
	"math/rand/v2"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/HolyArrs/holyarrs/app/backend/internal/accounts"
	"github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"
)

const (
	playerMinBitrate  = 500_000     // the least a transcode is asked for, in bits a second
	playerOriginalMax = 120_000_000 // Quality: Original, when the file can't play as it is
	playerMaxSubs     = 16 << 20    // one subtitle file
	playerSpeedMaxKB  = 8192        // the most the connection test sends at once, in KiB
)

// playWant is how a play is asked to start.
type playWant struct {
	can       browserCan
	transcode bool       // a transcode even when the browser could play the file (another quality)
	original  bool       // Quality: Original: the file as it is, whatever its bit rate
	bitrate   int64      // the most the stream may use, bits a second (0: no limit asked for)
	audio     *int       // the audio track (the server's stream index); nil: the server's pick
	subtitle  *int       // the subtitle track, -1 none; nil: the server's pick
	like      *trackLike // the tracks the episode before used (a show's next episode)
	source    string     // the item on the server, sent with picked tracks (Jellyfin ignores them without it)
}

// directCap is the most a file played as it is may use.
func (w playWant) directCap() int64 {
	if w.original || w.bitrate <= 0 {
		return playerDirectMax
	}
	return w.bitrate
}

// autoSteps are the Quality menu's rates, highest first: under Auto a
// transcode takes the highest one the connection's limit holds.
var autoSteps = []int64{40_000_000, 20_000_000, 10_000_000, 4_000_000, 1_500_000}

// autoStep is the highest Quality rate within limit (the limit itself below
// the lowest rate). Jellyfin keeps a transcode at or below the file's own rate
// (higher only to make up for a less efficient codec, as HEVC to H.264), so a
// step above the file's rate costs nothing.
func autoStep(limit int64) int64 {
	for _, s := range autoSteps {
		if limit >= s {
			return s
		}
	}
	return limit
}

// transcodeCap is the most a transcode may use.
func (w playWant) transcodeCap() int64 {
	b := w.bitrate
	switch {
	case w.original:
		b = playerOriginalMax
	case b <= 0:
		b = playerBitrate // Auto, connection not measured
	case !w.transcode:
		b = autoStep(b) // Auto: the highest Quality rate the connection's limit holds
	}
	return min(max(b, playerMinBitrate), playerOriginalMax)
}

// remuxCap is the most a stream that copies the picture may use. Under Auto
// that is the connection's whole limit, more than a transcode gets (the
// Quality rate below it): copying costs the server nothing, and capping it at
// the transcode's rate turned every file above that rate into a transcode. 0:
// no more than transcodeCap (any other quality, or no measured connection).
func (w playWant) remuxCap() int64 {
	if w.original || w.transcode || w.bitrate <= 0 {
		return 0
	}
	return min(w.bitrate, playerOriginalMax)
}

// likeTrack describes a track the episode before played.
type likeTrack struct {
	Codec    string `json:"codec"`
	Title    string `json:"title"`
	Language string `json:"language"`
	Rel      int    `json:"rel"` // its place among the tracks of its kind, from 0
}

// trackLike is the episode before's audio and subtitles (SubtitleOff: none).
type trackLike struct {
	Audio       *likeTrack `json:"audio"`
	Subtitle    *likeTrack `json:"subtitle"`
	SubtitleOff bool       `json:"subtitle_off"`
}

// mediaStream is one of Jellyfin's MediaStreams.
type mediaStream struct {
	Type                 string `json:"Type"`
	Index                int    `json:"Index"`
	Codec                string `json:"Codec"`
	Language             string `json:"Language"`
	DisplayTitle         string `json:"DisplayTitle"`
	Title                string `json:"Title"`
	Profile              string `json:"Profile"`
	Channels             int    `json:"Channels"`
	Height               int    `json:"Height"`
	VideoRangeType       string `json:"VideoRangeType"`
	IsDefault            bool   `json:"IsDefault"`
	IsForced             bool   `json:"IsForced"`
	IsHearingImpaired    bool   `json:"IsHearingImpaired"`
	IsExternal           bool   `json:"IsExternal"`
	IsTextSubtitleStream bool   `json:"IsTextSubtitleStream"`
	DeliveryMethod       string `json:"DeliveryMethod"`
}

// mediaSource is the part of one of PlaybackInfo's MediaSources the player reads.
type mediaSource struct {
	ID                         string        `json:"Id"`
	RunTimeTicks               int64         `json:"RunTimeTicks"`
	TranscodingURL             string        `json:"TranscodingUrl"`
	SupportsDirectPlay         bool          `json:"SupportsDirectPlay"`
	Container                  string        `json:"Container"`
	ETag                       string        `json:"ETag"`
	Bitrate                    int64         `json:"Bitrate"`
	MediaStreams               []mediaStream `json:"MediaStreams"`
	DefaultAudioStreamIndex    *int          `json:"DefaultAudioStreamIndex"`
	DefaultSubtitleStreamIndex *int          `json:"DefaultSubtitleStreamIndex"`
}

// playTrack is an audio or subtitle track as the player shows it.
type playTrack struct {
	Index           int    `json:"index"`
	Language        string `json:"language,omitempty"`
	Title           string `json:"title"`
	Name            string `json:"name,omitempty"`    // the track's own name in the file: "Dolby Atmos 7.1 Mix", "Commentary"
	Profile         string `json:"profile,omitempty"` // the audio's fuller codec: "Dolby TrueHD + Dolby Atmos"
	Codec           string `json:"codec,omitempty"`
	Channels        int    `json:"channels,omitempty"`
	Default         bool   `json:"default,omitempty"`
	Forced          bool   `json:"forced,omitempty"`
	HearingImpaired bool   `json:"hearing_impaired,omitempty"`
	Text            bool   `json:"text,omitempty"`
	External        bool   `json:"external,omitempty"`
}

// playTracks is a play's tracks and quality, in its start answer.
type playTracks struct {
	Audio         []playTrack `json:"audio"`
	Subtitles     []playTrack `json:"subtitles"`
	AudioIndex    int         `json:"audio_index"`       // -1: none
	SubtitleIndex int         `json:"subtitle_index"`    // -1: off
	Burned        bool        `json:"burned"`            // the subtitles are in the picture (a transcode)
	Video         string      `json:"video"`             // the file's picture: "2160p · HEVC · HDR10"
	Remux         bool        `json:"remux"`             // a transcode that copies the picture as it is (player_profiles.go)
	SourceBitrate int64       `json:"source_bitrate"`    // the file's bit rate
	MaxBitrate    int64       `json:"max_bitrate"`       // a transcode's limit; 0 when played as it is
	Reasons       []string    `json:"reasons,omitempty"` // why Jellyfin converts the stream (transcodeReasons)
}

// tracksOf reads a source's tracks and what the server picked.
func tracksOf(src mediaSource, maxBitrate int64) playTracks {
	out := playTracks{Audio: []playTrack{}, Subtitles: []playTrack{}, AudioIndex: -1, SubtitleIndex: -1, SourceBitrate: src.Bitrate, MaxBitrate: maxBitrate}
	for _, s := range src.MediaStreams {
		tr := playTrack{Index: s.Index, Language: s.Language, Title: s.DisplayTitle, Codec: strings.ToLower(s.Codec), Default: s.IsDefault, Forced: s.IsForced, HearingImpaired: s.IsHearingImpaired, External: s.IsExternal, Name: s.Title, Profile: s.Profile}
		if tr.Title == "" {
			tr.Title = s.Title
		}
		switch s.Type {
		case "Audio":
			tr.Channels = s.Channels
			out.Audio = append(out.Audio, tr)
		case "Subtitle":
			tr.Text = s.IsTextSubtitleStream
			out.Subtitles = append(out.Subtitles, tr)
		case "Video":
			if out.Video == "" {
				out.Video = videoWords(s)
			}
		}
	}
	if i := src.DefaultAudioStreamIndex; i != nil && streamOf(src, "Audio", *i) != nil {
		out.AudioIndex = *i
	} else if len(out.Audio) > 0 {
		out.AudioIndex = out.Audio[0].Index
	}
	if i := src.DefaultSubtitleStreamIndex; i != nil {
		if s := streamOf(src, "Subtitle", *i); s != nil {
			out.SubtitleIndex = *i
			out.Burned = strings.EqualFold(s.DeliveryMethod, "Encode")
		}
	}
	return out
}

// streamOf finds a source's stream of a kind by its index.
func streamOf(src mediaSource, kind string, index int) *mediaStream {
	for i := range src.MediaStreams {
		if s := &src.MediaStreams[i]; s.Type == kind && s.Index == index {
			return s
		}
	}
	return nil
}

// videoWords names a picture the way the player shows it: "1080p · HEVC".
func videoWords(s mediaStream) string {
	var parts []string
	if s.Height > 0 {
		parts = append(parts, strconv.Itoa(s.Height)+"p")
	}
	if s.Codec != "" {
		parts = append(parts, codecName(strings.ToLower(s.Codec)))
	}
	if r := rangeWords(s.VideoRangeType); r != "" {
		parts = append(parts, r)
	}
	return strings.Join(parts, " · ")
}

// codecName is a video codec's usual name (a name, not words to translate).
func codecName(c string) string {
	switch c {
	case "h264":
		return "H.264"
	case "h265":
		c = "hevc"
	case "mpeg2video":
		c = "mpeg-2"
	case "vc1":
		c = "vc-1"
	}
	return strings.ToUpper(c)
}

// likeScore scores a stream against the track the episode before played,
// as Jellyfin's web app does: same codec 1, same place 1, same name 2,
// same language 2.
func likeScore(like *likeTrack, s mediaStream, rel int) int {
	score := 0
	if like.Codec != "" && strings.EqualFold(like.Codec, s.Codec) {
		score++
	}
	if like.Rel == rel {
		score++
	}
	if like.Title != "" && like.Title == s.DisplayTitle {
		score += 2
	}
	if like.Language != "" && like.Language != "und" && like.Language == s.Language {
		score += 2
	}
	return score
}

// likeIndex is the stream of a kind most like the one played before; ok
// only when it scores at least 3 (Jellyfin web's threshold).
func likeIndex(like *likeTrack, src mediaSource, kind string) (int, bool) {
	best, bestScore, rel := -1, 0, 0
	for _, s := range src.MediaStreams {
		if s.Type != kind {
			continue
		}
		if sc := likeScore(like, s, rel); sc > bestScore && sc >= 3 {
			best, bestScore = s.Index, sc
		}
		rel++
	}
	return best, best >= 0
}

// likeWant turns the episode before's tracks into this episode's, for the
// kinds the person's Jellyfin profile remembers; changed is false when the
// server already picked them.
func likeWant(like *trackLike, src mediaSource, remAudio, remSubs bool, picked playTracks) (audio, subtitle *int, changed bool) {
	if remAudio && like.Audio != nil {
		if i, ok := likeIndex(like.Audio, src, "Audio"); ok && i != picked.AudioIndex {
			audio, changed = &i, true
		}
	}
	if remSubs {
		off := -1
		switch {
		case like.SubtitleOff:
			if picked.SubtitleIndex != -1 {
				subtitle, changed = &off, true
			}
		case like.Subtitle != nil:
			if i, ok := likeIndex(like.Subtitle, src, "Subtitle"); ok && i != picked.SubtitleIndex {
				subtitle, changed = &i, true
			}
		}
	}
	return audio, subtitle, changed
}

// jellyfinRemember reads whether the person's Jellyfin profile remembers
// audio and subtitle selections; both off when it can't be read.
func jellyfinRemember(ctx context.Context, tg playerTarget, in accounts.PlayerSignIn) (audio, subs bool) {
	res, err := playerFetch(ctx, tg.server, in, http.MethodGet, strings.TrimRight(tg.server.URL, "/")+"/Users/"+url.PathEscape(in.AccountID), nil)
	if err != nil {
		return false, false
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return false, false
	}
	var u struct {
		Configuration struct {
			RememberAudioSelections    bool `json:"RememberAudioSelections"`
			RememberSubtitleSelections bool `json:"RememberSubtitleSelections"`
		} `json:"Configuration"`
	}
	if json.NewDecoder(io.LimitReader(res.Body, maxAnswer)).Decode(&u) != nil {
		return false, false
	}
	return u.Configuration.RememberAudioSelections, u.Configuration.RememberSubtitleSelections
}

// jellyfinSubtitle is where Jellyfin gives a source's text subtitle track as WebVTT.
func jellyfinSubtitle(ps *playSession, index int) string {
	return strings.TrimRight(ps.server.URL, "/") + "/Videos/" + url.PathEscape(ps.item) + "/" + url.PathEscape(ps.source) + "/Subtitles/" + strconv.Itoa(index) + "/Stream.vtt"
}

// textSubtitle tells whether index is one of the play's text subtitle tracks.
func (ps *playSession) textSubtitle(index int) bool {
	for _, s := range ps.tracks.Subtitles {
		if s.Index == index {
			return s.Text
		}
	}
	return false
}

// playerSubtitle relays one of a play's text subtitle tracks as WebVTT, for
// the player to draw; any of them, so switching needs no restart.
func (h *Handlers) playerSubtitle(w http.ResponseWriter, r *http.Request) {
	who, _ := webserver.From(r.Context())
	ps, err := h.plays.begin(who.UserID, r.PathValue("play"))
	if err != nil {
		webserver.FailNoStore(w, http.StatusNotFound, "no such play")
		return
	}
	defer h.plays.done(ps)
	index, err := strconv.Atoi(r.PathValue("index"))
	if err != nil || !ps.textSubtitle(index) {
		webserver.FailNoStore(w, http.StatusNotFound, "no such subtitle track")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), playerRequest)
	defer cancel()
	res, err := ps.fetch(ctx, http.MethodGet, ps.srv.subtitle(ps, index))
	if err != nil {
		failPlayer(w, http.StatusBadGateway, "server", "the media server did not answer")
		return
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		failPlayer(w, http.StatusBadGateway, "server", "the media server could not give these subtitles")
		return
	}
	w.Header().Set("Content-Type", "text/vtt; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, io.LimitReader(res.Body, playerMaxSubs))
}

// playerSpeed sends kb KiB of noise (256 when not asked, at most
// playerSpeedMaxKB), for the player to time how fast HolyArrs reaches this
// browser (Quality: Auto, and the options too fast for the connection).
func (h *Handlers) playerSpeed(w http.ResponseWriter, r *http.Request) {
	kb := 256
	if n, err := strconv.Atoi(r.URL.Query().Get("kb")); err == nil && n > 0 {
		kb = min(n, playerSpeedMaxKB)
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Length", strconv.Itoa(kb<<10))
	w.WriteHeader(http.StatusOK)
	// Noise, so nothing between here and the browser can compress it.
	rng := rand.NewChaCha8([32]byte{byte(kb), byte(kb >> 8)})
	buf := make([]byte, 64<<10)
	for left := kb << 10; left > 0; left -= len(buf) {
		_, _ = rng.Read(buf)
		if _, err := w.Write(buf[:min(len(buf), left)]); err != nil {
			return
		}
	}
}
