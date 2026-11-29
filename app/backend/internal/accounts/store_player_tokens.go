package accounts

import (
	"context"
	"database/sql"
)

// The SQL behind the kept player sign-ins (jellyfin_player.go, HolyArrsDev
// fork): a sign-in is a vault id in user_links.token_secret_id on the
// person's Jellyfin link.

// playerLinkOf reads userID's Jellyfin link for the player: the Jellyfin
// user id, the kept sign-in's vault id (null when none) and the person's
// state. sql.ErrNoRows when they have no Jellyfin link.
func playerLinkOf(ctx context.Context, q conn, userID int64) (ext string, ref sql.NullInt64, state string, err error) {
	err = q.QueryRowContext(ctx, `SELECT l.external_id, l.token_secret_id, u.state FROM user_links l JOIN users u ON u.id = l.user_id
		WHERE l.provider = 'jellyfin' AND l.user_id = ?`, userID).Scan(&ext, &ref, &state)
	return ext, ref, state, err
}

// playerTokenRefOf is the vault id of the sign-in kept on userID's Jellyfin
// link, whatever their state (null when none).
func playerTokenRefOf(ctx context.Context, q conn, userID int64) (sql.NullInt64, error) {
	var ref sql.NullInt64
	err := q.QueryRowContext(ctx, "SELECT token_secret_id FROM user_links WHERE provider = 'jellyfin' AND user_id = ?", userID).Scan(&ref)
	return ref, err
}

// linkTokenRefs lists the vault ids kept on one of a person's links.
func linkTokenRefs(ctx context.Context, q conn, userID int64, kind, extID string) ([]int64, error) {
	return tokenIDs(ctx, q, "SELECT token_secret_id FROM user_links WHERE token_secret_id IS NOT NULL AND user_id = ? AND provider = ? AND external_id = ?",
		userID, kind, extID)
}

// setLinkTokenRef points one of a person's links at a vault id (nil keeps
// none).
func setLinkTokenRef(ctx context.Context, q conn, userID int64, kind, extID string, ref any) error {
	_, err := q.ExecContext(ctx, "UPDATE user_links SET token_secret_id = ? WHERE user_id = ? AND provider = ? AND external_id = ?",
		ref, userID, kind, extID)
	return err
}

// keptPlayerToken is one kept player sign-in: whose, and its vault id.
type keptPlayerToken struct{ user, ref int64 }

// keptPlayerTokens lists every kept player sign-in on a Jellyfin link.
func keptPlayerTokens(ctx context.Context, q conn) ([]keptPlayerToken, error) {
	rows, err := q.QueryContext(ctx, "SELECT user_id, token_secret_id FROM user_links WHERE provider = 'jellyfin' AND token_secret_id IS NOT NULL")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var all []keptPlayerToken
	for rows.Next() {
		var k keptPlayerToken
		if err := rows.Scan(&k.user, &k.ref); err != nil {
			return nil, err
		}
		all = append(all, k)
	}
	return all, rows.Err()
}

// dropPlayerTokenRef takes a kept sign-in off userID's Jellyfin link, if it
// is still ref.
func dropPlayerTokenRef(ctx context.Context, q conn, userID, ref int64) error {
	_, err := q.ExecContext(ctx, "UPDATE user_links SET token_secret_id = NULL WHERE provider = 'jellyfin' AND user_id = ? AND token_secret_id = ?", userID, ref)
	return err
}
