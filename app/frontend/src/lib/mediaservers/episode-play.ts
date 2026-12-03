// HolyArrsDev: what the episode play buttons need, asked once per show however many episodes are drawn: whether the
// show plays here (and from which server, for its logo), and which of a season's episodes have a file in the Library.
import { api } from '#lib/core/api.ts';
import { canPlay, type Playable } from './player-api.ts';

const shows = new Map<number, Promise<Playable | null>>();

/** The show's play answer (playable, servers, the server Play uses); null when it can't be asked. */
export function showPlayable(titleId: number): Promise<Playable | null> {
	let p = shows.get(titleId);
	if (!p) {
		p = canPlay(titleId).catch(() => {
			shows.delete(titleId);
			return null;
		});
		shows.set(titleId, p);
	}
	return p;
}

/** The kind of server Play uses for this show (jellyfin, plex, emby), for its logo; '' when it doesn't play here. */
export async function showServerKind(titleId: number): Promise<string> {
	const p = await showPlayable(titleId);
	if (!p?.playable) return '';
	return p.servers?.find((s) => s.id === p.server)?.kind ?? p.servers?.[0]?.kind ?? '';
}

const seasons = new Map<string, Promise<Set<number>>>();

/** The numbers of a season's episodes that have a file in the Library (a file holding two counts for both). */
export function filedEpisodes(titleId: number, season: number): Promise<Set<number>> {
	const key = `${titleId}:${season}`;
	let p = seasons.get(key);
	if (!p) {
		p = api
			.get<{ episodes?: { episode: number; last_episode?: number; slots?: { file?: unknown }[] }[] }>(`/titles/${titleId}/episodes?season=${season}&files=1`)
			.then((r) => {
				const have = new Set<number>();
				for (const e of r.episodes ?? []) {
					if (!e.slots?.some((s) => !!s.file)) continue;
					for (let n = e.episode; n <= Math.max(e.episode, e.last_episode ?? e.episode); n++) have.add(n);
				}
				return have;
			})
			.catch(() => {
				seasons.delete(key);
				return new Set<number>();
			});
		seasons.set(key, p);
	}
	return p;
}

/** Forgets a show's answers, so the next look asks again (a new file, a new sign-in). */
export function forgetShow(titleId: number): void {
	shows.delete(titleId);
	for (const k of [...seasons.keys()]) if (k.startsWith(`${titleId}:`)) seasons.delete(k);
}
