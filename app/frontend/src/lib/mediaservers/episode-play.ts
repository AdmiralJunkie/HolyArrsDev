// HolyArrsDev: what the episode play buttons and cards need, asked once per show however many episodes are drawn:
// whether the show plays here, from which server (for its logo), and the episodes that server has, with my resume point
// and watched mark on each. Asked again after the player closes, since watching moves both on.
import { api } from '#lib/core/api.ts';
import type { Episode, Playable } from './player-api.ts';

type Asked = { at: number; answer: Promise<Playable | null> };
const shows = new Map<number, Asked>();
// When the player last closed: answers from before it are stale.
let closedAt = 0;

/** The player closed (or moved to another episode): the next look at a show asks again. */
export function playerClosed(): void {
	closedAt = Date.now();
}

/** The show's play answer, with its episode list (playable, servers, the server Play uses); null when it can't be asked. */
export function showPlayable(titleId: number): Promise<Playable | null> {
	const had = shows.get(titleId);
	if (had && had.at > closedAt) return had.answer;
	const answer = api.get<Playable>(`/player/titles/${titleId}?episodes=1`).catch(() => {
		shows.delete(titleId);
		return null;
	});
	shows.set(titleId, { at: Date.now() + 1, answer });
	return answer;
}

/** The server Play uses for a show (its kind, for the logo) and the episodes it has, keyed "season:episode" (a file
 * holding two episodes under both numbers); null when the show doesn't play here. */
export async function showEpisodes(titleId: number): Promise<{ kind: string; episodes: Map<string, Episode> } | null> {
	const p = await showPlayable(titleId);
	if (!p?.playable) return null;
	const kind = p.servers?.find((s) => s.id === p.server)?.kind ?? p.servers?.[0]?.kind ?? '';
	const episodes = new Map<string, Episode>();
	for (const e of p.episodes ?? []) for (let n = e.episode; n <= Math.max(e.episode, e.last); n++) episodes.set(`${e.season}:${n}`, e);
	return { kind, episodes };
}
