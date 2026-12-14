package mediaservers

import (
	"encoding/json"
	"net/url"
	"sort"
	"strings"
)

// HolyArrsDev: one log line at each stream start, naming what the browser
// said it plays and what Jellyfin's stream address asks of ffmpeg. Jellyfin
// decides again when the stream starts, so a "copy" plan can still end as a
// transcode; this line shows the request that decision was made from.
// Only codec choices and conditions are kept: never keys, tokens or ids.

// streamWords keeps a transcode address's codec choices and conditions.
func streamWords(transcodingURL string) string {
	u, err := url.Parse(transcodingURL)
	if err != nil {
		return "?"
	}
	keep := []string{}
	for k, v := range u.Query() {
		if len(v) == 0 || !streamKey(k) {
			continue
		}
		keep = append(keep, k+"="+v[0])
	}
	sort.Strings(keep)
	return strings.Join(keep, " ")
}

// streamKey is a query key worth logging: a codec, a reason, a subtitle
// method, a size or rate limit, or a per-codec condition (hevc-rangetype).
func streamKey(k string) bool {
	switch strings.ToLower(k) {
	case "videocodec", "audiocodec", "transcodereasons", "subtitlemethod", "subtitlecodec", "videobitrate",
		"audiobitrate", "maxaudiochannels", "maxwidth", "maxheight", "requireavc", "segmentcontainer",
		"enableaudiovbrencoding", "allowvideostreamcopy", "allowaudiostreamcopy", "subtitlestreamindex",
		"audiostreamindex", "transcodingmaxaudiochannels":
		return true
	}
	return strings.Contains(k, "-") && !strings.Contains(strings.ToLower(k), "key")
}

// canWords is the browser's answer as the server got it.
func canWords(c browserCan) string {
	b, err := json.Marshal(c)
	if err != nil {
		return "?"
	}
	return string(b)
}
