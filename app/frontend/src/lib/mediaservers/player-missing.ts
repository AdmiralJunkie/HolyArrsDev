// HolyArrsDev: the next episode HolyArrs knows has aired but the media server doesn't have (design Q6). The server
// only lists the episodes it holds, so after the last one it has, or before a gap, the player would think the show
// is over or skip an episode. Asked of HolyArrs while the episode plays (the show's seasons, then a season's
// episodes until one turns up), so the end screen never waits. Specials are never the next episode.
import { api } from '#lib/core/api.ts';
import type { Episode } from './player-api.ts';

/** An episode the end screen offers to request on the show's page. */
export type Missing = { season: number; episode: number; name?: string };

type Season = { number: number; aired: number };
type Ep = { season: number; episode: number; name?: string; air_date?: string };
type Now = Pick<Episode, 'season' | 'episode'> & { last?: number };

/** Today as YYYY-MM-DD in local time, as air dates are written. */
export function today(d = new Date()): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whether a comes before b in viewing order. */
export function before(a: Pick<Ep, 'season' | 'episode'>, b: Pick<Ep, 'season' | 'episode'>): boolean {
	return a.season < b.season || (a.season === b.season && a.episode < b.episode);
}

/** The first aired episode of a season's list after the one playing (its last number for a double episode). */
export function firstAfter(now: Now, eps: Ep[], day: string): Ep | null {
	const from = Math.max(now.episode, now.last ?? 0);
	const aired = eps.filter((e) => !!e.air_date && e.air_date <= day && (e.season > now.season || e.episode > from));
	return aired.reduce<Ep | null>((m, e) => (!m || before(e, m) ? e : m), null);
}

/** The episode after `now` HolyArrs has seen air, when the server's next (null: none) comes later or not at all. */
export async function missingNext(titleId: number, now: Now, serverNext: Pick<Episode, 'season' | 'episode'> | null, day = today()): Promise<Missing | null> {
	if (now.season < 1) return null;
	try {
		const v = await api.get<{ show?: { seasons?: Season[] } | null }>(`/titles/${titleId}`);
		const seasons = (v.show?.seasons ?? []).filter((s) => s.number >= now.season && s.aired > 0).sort((a, b) => a.number - b.number);
		for (const s of seasons) {
			// Past the season of the server's next, nothing earlier can turn up.
			if (serverNext && s.number > serverNext.season) return null;
			const r = await api.get<{ episodes?: Ep[] | null }>(`/titles/${titleId}/episodes?season=${s.number}`);
			const e = firstAfter(now, (r.episodes ?? []).map((x) => ({ ...x, season: s.number })), day);
			if (!e) continue;
			return !serverNext || before(e, serverNext) ? { season: e.season, episode: e.episode, ...(e.name ? { name: e.name } : {}) } : null;
		}
		return null;
	} catch {
		return null;
	}
}
