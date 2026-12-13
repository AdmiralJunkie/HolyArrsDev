package parts

// The built-in player's routes (HolyArrsDev fork) belong to the Media part:
// playing goes through a connected media server. Added here rather than in
// table.go so that file stays upstream's own.
func init() {
	for _, r := range []string{
		"GET /api/v1/player/titles",
		"GET /api/v1/player/titles/{id}",
		"POST /api/v1/player/titles/{id}/start",
		"GET /api/v1/player/plays/{play}/master.m3u8",
		"GET /api/v1/player/plays/{play}/part/{n}",
		"GET /api/v1/player/plays/{play}/file",
		"POST /api/v1/player/plays/{play}/progress",
		"POST /api/v1/player/plays/{play}/stop",
		"GET /api/v1/player/plays/{play}/skip",
		"GET /api/v1/player/plays/{play}/subtitles/{index}",
		"GET /api/v1/player/plays/{play}/trickplay",
		"GET /api/v1/player/plays/{play}/trickplay/{width}/{n}",
		"GET /api/v1/player/speed",
		"GET /api/v1/settings/skip-times",
		"PUT /api/v1/settings/skip-times",
		"POST /api/v1/settings/skip-times/test",
	} {
		routeOwners[r] = Media
	}
}
