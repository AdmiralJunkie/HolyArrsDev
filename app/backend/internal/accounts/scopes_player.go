package accounts

import "github.com/HolyArrs/holyarrs/app/backend/internal/core/webserver"

// The built-in player's routes (HolyArrsDev fork, mediaservers/player*.go).
// They are added here rather than in scopes.go and scope_routes.go so those
// files stay upstream's own (and scopes.go under the 800-line cap). Any
// signed-in person may play, and each play is their own: the handlers check
// the play belongs to the caller. A read key may use the GETs.
func init() {
	for r, need := range map[string]webserver.Perm{
		"GET /api/v1/player/titles":                             webserver.NeedSignedIn,
		"GET /api/v1/player/titles/{id}":                        webserver.NeedSignedIn,
		"POST /api/v1/player/titles/{id}/start":                 webserver.NeedSignedIn,
		"GET /api/v1/player/plays/{play}/master.m3u8":           webserver.NeedSignedIn,
		"GET /api/v1/player/plays/{play}/part/{n}":              webserver.NeedSignedIn,
		"GET /api/v1/player/plays/{play}/file":                  webserver.NeedSignedIn,
		"POST /api/v1/player/plays/{play}/progress":             webserver.NeedSignedIn,
		"POST /api/v1/player/plays/{play}/stop":                 webserver.NeedSignedIn,
		"GET /api/v1/player/plays/{play}/skip":                  webserver.NeedSignedIn,
		"GET /api/v1/player/plays/{play}/subtitles/{index}":     webserver.NeedSignedIn,
		"GET /api/v1/player/plays/{play}/trickplay":             webserver.NeedSignedIn,
		"GET /api/v1/player/plays/{play}/trickplay/{width}/{n}": webserver.NeedSignedIn,
		"GET /api/v1/player/speed":                              webserver.NeedSignedIn,
		// The owner's TheIntroDB key for the player's skip times.
		"GET /api/v1/settings/skip-times":       webserver.PermSettings,
		"PUT /api/v1/settings/skip-times":       webserver.PermSettings,
		"POST /api/v1/settings/skip-times/test": webserver.PermSettings,
	} {
		RoutePerms[r] = need
	}
	for _, r := range []string{
		"GET /api/v1/player/titles",
		"GET /api/v1/player/titles/{id}",
		"GET /api/v1/player/plays/{play}/master.m3u8",
		"GET /api/v1/player/plays/{play}/part/{n}",
		"GET /api/v1/player/plays/{play}/file",
		"GET /api/v1/player/plays/{play}/skip",
		"GET /api/v1/player/plays/{play}/subtitles/{index}",
		"GET /api/v1/player/plays/{play}/trickplay",
		"GET /api/v1/player/plays/{play}/trickplay/{width}/{n}",
		"GET /api/v1/player/speed",
		"GET /api/v1/settings/skip-times",
	} {
		ReadRoutes[r] = true
	}
}
