package mediaservers

// HolyArrsDev: where an episode's end credits start, for the player's end of
// episode screen (the next episode shows while the credits roll). Jellyfin
// 10.10 and later keep media segments for an item when a plugin fills them in
// (Intro Skipper, for one); the credits are its Outro segment. Without one the
// player shows the screen when the episode ends.

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/HolyArrs/holyarrs/app/backend/internal/accounts"
)

// creditsWait bounds the lookup, which only adds to a play's start.
const creditsWait = 2 * time.Second

// jellyfinCredits is where tg's credits start, in ticks; 0 when Jellyfin has
// no Outro segment for it, is older than media segments, or does not answer.
func jellyfinCredits(ctx context.Context, tg playerTarget, in accounts.PlayerSignIn) int64 {
	ctx, cancel := context.WithTimeout(ctx, creditsWait)
	defer cancel()
	addr := strings.TrimRight(tg.server.URL, "/") + "/MediaSegments/" + url.PathEscape(tg.item) + "?" + url.Values{"includeSegmentTypes": {"Outro"}}.Encode()
	res, err := playerFetch(ctx, tg.server, in, http.MethodGet, addr, nil)
	if err != nil {
		return 0
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return 0
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	if err != nil {
		return 0
	}
	return outroStart(body)
}

// outroStart reads Jellyfin's media segments and returns where the first
// Outro starts, in ticks (0 when there is none). Jellyfin names a segment's
// type (Outro); a segment written straight into its database may carry the
// type's number instead (4).
func outroStart(body []byte) int64 {
	var page struct {
		Items []struct {
			Type       json.RawMessage `json:"Type"`
			StartTicks int64           `json:"StartTicks"`
		} `json:"Items"`
	}
	if json.Unmarshal(body, &page) != nil {
		return 0
	}
	var first int64
	for _, s := range page.Items {
		kind := strings.Trim(string(s.Type), `"`)
		if (strings.EqualFold(kind, "Outro") || kind == "4") && s.StartTicks > 0 && (first == 0 || s.StartTicks < first) {
			first = s.StartTicks
		}
	}
	return first
}
