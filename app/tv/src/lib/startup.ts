// The start-up check: before Home, whether this person can play on the TV.
// Same rule as the web app's playerReady: a Jellyfin sign-in kept for playing
// and a Jellyfin server connected to HolyArrs.
import { ApiError, get, request, root } from './api.ts';

export type Server = { id: number; name: string; kind: string; offline?: boolean };
export type Link = { provider: string; name: string; kept?: boolean };
export type LinkState = { servers?: Server[] | null; links?: Link[] | null; player_lost?: boolean };

/**
 * ready: plays here. unlinked: a Jellyfin server is there, but no sign-in is
 * kept for playing. lost: my sign-in went with a server the owner removed.
 * offline: every Jellyfin server failed its last call. noserver: none connected.
 */
export type Playing = 'ready' | 'unlinked' | 'lost' | 'offline' | 'noserver';

export function playingOf(s: LinkState): Playing {
	const jf = (s.servers || []).filter((x) => x.kind === 'jellyfin');
	const kept = (s.links || []).some((l) => l.provider === 'jellyfin' && l.kept);
	if (!jf.length) return 'noserver';
	if (kept) return jf.every((x) => x.offline) ? 'offline' : 'ready';
	return s.player_lost ? 'lost' : 'unlinked';
}

export type Check = { playing: Playing; server: Server | null };

/** Asks HolyArrs where this person stands. Throws when it doesn't answer. */
export async function checkPlaying(): Promise<Check> {
	const s = await get<LinkState>('/auth/media-link');
	const jf = (s.servers || []).filter((x) => x.kind === 'jellyfin');
	return { playing: playingOf(s), server: jf.find((x) => !x.offline) || jf[0] || null };
}

/**
 * Signs in to Jellyfin from the TV and keeps the sign-in for playing, as
 * My account's Link does with "Keep me signed in to play here" ticked.
 */
export async function linkHere(server: number, name: string, password: string): Promise<Link> {
	// quiet401: a wrong Jellyfin password must not sign the TV out of HolyArrs.
	return request<Link>('POST', `/auth/media-link/${server}`, { name, password, keep_for_playback: true }, { quiet401: true });
}

/** HolyArrs asks for its own password again before linking when the sign-in on the TV is older than a few minutes. */
export function needsPassword(e: unknown): boolean {
	return e instanceof ApiError && e.status === 403 && /confirm your local password/i.test(e.message);
}

/** Confirms the HolyArrs password (and a two-factor code when the account has one). */
export async function confirmPassword(password: string, code?: string): Promise<void> {
	await request('POST', '/auth/reauth', code ? { password, code } : { password }, { quiet401: true });
}

/** Where the QR code sends a phone: My account, at Linked sign-ins. */
export function accountLink(): string {
	return typeof location === 'undefined' ? '' : location.origin + root + '/settings/account#linked-me';
}

// "Browse without playing", remembered per person on this TV so the set-up
// screen doesn't greet them at every start. Account can bring it back.
const BROWSE = 'holyarrs.browse';

export function browsing(user: number): boolean {
	try {
		return (localStorage.getItem(BROWSE) || '').split(',').indexOf(String(user)) >= 0;
	} catch {
		return false;
	}
}

export function setBrowsing(user: number, on: boolean): void {
	try {
		const ids = (localStorage.getItem(BROWSE) || '').split(',').filter((x) => x && x !== String(user));
		if (on) ids.push(String(user));
		localStorage.setItem(BROWSE, ids.join(','));
	} catch {
		// no storage: asked again next start
	}
}
