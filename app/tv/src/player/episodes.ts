// The Episodes panel's lists, as the web app's player (player-episodes.ts): a show's seasons, each with how much of
// it I've watched, specials (season 0) last, and what an episode row says about it.
import type { Episode } from '../lib/playback.ts';

export type SeasonSum = { season: number; count: number; watched: number; first: Episode };

/** The seasons a server has episodes of, in order with specials last, and how many of each I've watched. */
export function seasonsOf(eps: Episode[]): SeasonSum[] {
	const by: Record<number, SeasonSum> = {};
	const list: SeasonSum[] = [];
	for (const e of eps) {
		const s = by[e.season];
		if (!s) {
			by[e.season] = { season: e.season, count: 1, watched: e.played ? 1 : 0, first: e };
			list.push(by[e.season]);
		} else {
			s.count++;
			if (e.played) s.watched++;
			if (e.episode < s.first.episode) s.first = e;
		}
	}
	return list.sort((a, b) => Number(a.season === 0) - Number(b.season === 0) || a.season - b.season);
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

/** What a row says: Watched, the minutes left of one I stopped, or its length; '' when the server doesn't say. */
export function rowLine(e: Episode): string {
	if (e.played) return 'Watched';
	const min = (ticks: number) => Math.max(1, Math.round(ticks / 600000000));
	if (e.resume_ticks > 0 && e.runtime_ticks > e.resume_ticks) return `${min(e.runtime_ticks - e.resume_ticks)} min left`;
	if (e.runtime_ticks > 0) return `${min(e.runtime_ticks)} min`;
	return '';
}

/** Whether a and b are the same episode (b may be a double episode holding a). */
export function sameEpisode(a: { season: number; episode: number } | null, b: Episode | null): boolean {
	return !!a && !!b && a.season === b.season && a.episode >= b.episode && a.episode <= (b.last || b.episode);
}
