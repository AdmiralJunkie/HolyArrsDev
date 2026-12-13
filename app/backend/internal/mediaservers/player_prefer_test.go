package mediaservers

// HolyArrsDev: tracks the device plays as they are (player_prefer.go).

import "testing"

func TestPreferTracks(t *testing.T) {
	t.Parallel()
	src := mediaSource{MediaStreams: []mediaStream{
		{Type: "Audio", Index: 1, Codec: "truehd", Language: "eng", Title: "Dolby Atmos 7.1 Mix", Channels: 8},
		{Type: "Audio", Index: 2, Codec: "eac3", Language: "eng", Title: "Dolby Atmos 7.1 Mix", Channels: 6},
		{Type: "Audio", Index: 3, Codec: "ac3", Language: "eng", Title: "Commentary by the director", Channels: 2},
		{Type: "Audio", Index: 4, Codec: "ac3", Language: "fre", Channels: 6},
		{Type: "Subtitle", Index: 5, Codec: "pgssub", Language: "eng", IsForced: true},
		{Type: "Subtitle", Index: 6, Codec: "subrip", Language: "eng", IsForced: true, IsTextSubtitleStream: true},
		{Type: "Subtitle", Index: 7, Codec: "subrip", Language: "eng", IsTextSubtitleStream: true},
		{Type: "Subtitle", Index: 8, Codec: "pgssub", Language: "eng", IsHearingImpaired: true},
	}}
	tv := browserCan{Audio: []string{"aac", "ac3", "eac3"}}
	val := func(p *int) int {
		if p == nil {
			return -1
		}
		return *p
	}

	a, s, changed := preferTracks(src, playTracks{AudioIndex: 1, SubtitleIndex: 5}, tv, false, false)
	if !changed || val(a) != 2 || val(s) != 6 {
		t.Fatalf("TrueHD and forced PGS: audio %d, subtitles %d, changed %v; want 2, 6", val(a), val(s), changed)
	}
	// The commentary's AC3 is never taken for a film's main track.
	a, _, _ = preferTracks(src, playTracks{AudioIndex: 1, SubtitleIndex: -1}, browserCan{Audio: []string{"aac", "ac3"}}, false, false)
	if val(a) != -1 {
		t.Fatalf("only a commentary plays: got audio %d, want none", val(a))
	}
	// A track that already plays, subtitles off, or the person's own picks stay.
	if a, s, changed := preferTracks(src, playTracks{AudioIndex: 2, SubtitleIndex: -1}, tv, false, false); changed || a != nil || s != nil {
		t.Fatal("tracks that play as they are were changed")
	}
	if _, _, changed := preferTracks(src, playTracks{AudioIndex: 1, SubtitleIndex: 5}, tv, true, true); changed {
		t.Fatal("the person's picks were changed")
	}
	// Picture subtitles with no text twin (SDH PGS) stay.
	if _, s, _ := preferTracks(src, playTracks{AudioIndex: 2, SubtitleIndex: 8}, tv, false, false); s != nil {
		t.Fatalf("SDH PGS swapped for %d", val(s))
	}
}
