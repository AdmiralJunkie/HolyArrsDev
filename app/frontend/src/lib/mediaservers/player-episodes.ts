// HolyArrsDev: the Episodes panel's lists (design F3): a show's seasons, each with how much of it I've watched,
// specials (season 0) last, and what an episode row says about it.
import type { Episode } from './player-api.ts';

export type SeasonSum = { season: number; count: number; watched: number; first: Episode };

/** The seasons a server has episodes of, in order with specials last, and how many of each I've watched. */
export function seasonsOf(eps: Episode[]): SeasonSum[] {
	const by = new Map<number, SeasonSum>();
	for (const e of eps) {
		const s = by.get(e.season);
		if (!s) by.set(e.season, { season: e.season, count: 1, watched: Number(e.played), first: e });
		else {
			s.count++;
			if (e.played) s.watched++;
			if (e.episode < s.first.episode) s.first = e;
		}
	}
	return [...by.values()].sort((a, b) => Number(a.season === 0) - Number(b.season === 0) || a.season - b.season);
}

/** One season's episodes, in order. */
export function seasonEpisodes(eps: Episode[], season: number): Episode[] {
	return eps.filter((e) => e.season === season).sort((a, b) => a.episode - b.episode);
}

/** How far through an episode I stopped, 0 to 1 (0 when watched or not started). */
export function progress(e: Episode): number {
	if (e.played || !e.resume_ticks || !e.runtime_ticks) return 0;
	return Math.min(1, e.resume_ticks / e.runtime_ticks);
}

/** What a row says: watched, the minutes left of one I stopped, or its length; '' when the server doesn't say. */
export function rowState(e: Episode): { kind: 'watched' } | { kind: 'left' | 'length'; minutes: number } | { kind: 'none' } {
	if (e.played) return { kind: 'watched' };
	const min = (ticks: number) => Math.max(1, Math.round(ticks / 600_000_000));
	if (e.resume_ticks > 0 && e.runtime_ticks > e.resume_ticks) return { kind: 'left', minutes: min(e.runtime_ticks - e.resume_ticks) };
	if (e.runtime_ticks > 0) return { kind: 'length', minutes: min(e.runtime_ticks) };
	return { kind: 'none' };
}

/** Whether a and b are the same episode (b may be a double episode holding a). */
export function sameEpisode(a: Pick<Episode, 'season' | 'episode'> | null, b: Episode | null): boolean {
	return !!a && !!b && a.season === b.season && a.episode >= b.episode && a.episode <= (b.last || b.episode);
}
