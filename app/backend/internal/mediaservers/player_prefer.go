package mediaservers

// HolyArrsDev: when the file's default tracks would make Jellyfin convert
// the stream, another track of the same language that the device plays as
// it is takes their place.

import "strings"

// audioRank orders the codecs a device may take as they are: Dolby Digital
// Plus first (it carries Atmos), then Dolby Digital, then the rest.
var audioRank = map[string]int{"eac3": 4, "ac3": 3, "aac": 2, "flac": 1, "opus": 1, "mp3": 1, "vorbis": 1}

// commentary tells a commentary or description track by its name.
func commentary(s mediaStream) bool {
	n := strings.ToLower(s.Title + " " + s.DisplayTitle)
	return strings.Contains(n, "comment") || strings.Contains(n, "descri")
}

// preferTracks looks at the tracks the server picked for a device that plays
// the audio codecs in can. Audio the device can't take as it is would be
// converted, and picture subtitles would be painted into the video, which
// means converting the whole picture (Dolby Vision included). For each, a
// track of the same language that avoids it is answered: audio the device
// plays (not a commentary), subtitles in text with the same forced and
// hearing-impaired marks. A kind the person picked (pickedAudio, pickedSubs)
// is left as it is.
func preferTracks(src mediaSource, picked playTracks, can browserCan, pickedAudio, pickedSubs bool) (audio, subtitle *int, changed bool) {
	plays := map[string]bool{}
	for _, c := range can.Audio {
		plays[strings.ToLower(c)] = true
	}
	if cur := streamOf(src, "Audio", picked.AudioIndex); !pickedAudio && cur != nil && !plays[strings.ToLower(cur.Codec)] {
		best, rank := -1, 0
		for _, s := range src.MediaStreams {
			c := strings.ToLower(s.Codec)
			if s.Type != "Audio" || !plays[c] || commentary(s) || !strings.EqualFold(s.Language, cur.Language) {
				continue
			}
			if r := audioRank[c]*100 + s.Channels; best < 0 || r > rank {
				best, rank = s.Index, r
			}
		}
		if best >= 0 {
			audio, changed = &best, true
		}
	}
	if cur := streamOf(src, "Subtitle", picked.SubtitleIndex); !pickedSubs && cur != nil && !cur.IsTextSubtitleStream {
		for _, s := range src.MediaStreams {
			if s.Type == "Subtitle" && s.IsTextSubtitleStream && strings.EqualFold(s.Language, cur.Language) && s.IsForced == cur.IsForced && s.IsHearingImpaired == cur.IsHearingImpaired {
				i := s.Index
				subtitle, changed = &i, true
				break
			}
		}
	}
	return audio, subtitle, changed
}
