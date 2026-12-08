// Pictures and words for the Next card and the end screens, from the same TMDB
// metadata the web app's player uses (player-art.svelte.ts): an episode's
// still, overview and length, and what comes after a movie (player-after.ts):
// the next part of its collection, else a similar movie, one I can play here
// first. TMDB pictures go through HolyArrs's picture cache, as in the web app.
import { get, own } from '../lib/api.ts';

/** A title's real TMDB id, or "" (a tvdb or tvmaze number filed under tmdb is not one). */
export function tmdbOf(ids: Record<string, string>): string {
	const t = ids.tmdb || '';
	return /^\d+$/.test(t) && t !== ids.tvdb && t !== ids.tvmaze ? t : '';
}

const tmdbPic = /^https?:\/\/image\.tmdb\.org\/t\/p\/(?:w\d+|h\d+|original)\/([A-Za-z0-9_-]+\.(?:jpg|png|webp))$/;
const cachedPic = /^(.*\/api\/v1\/artwork\/tmdb)\/(?:w\d+|h\d+|original)\/([A-Za-z0-9_-]+\.(?:jpg|png|webp))$/;

/** A TMDB picture at width w (one the cache keeps: 300, 780, 1280) through HolyArrs; other addresses as they are. */
export function sized(url: string | null | undefined, w: 300 | 780 | 1280): string | null {
	if (!url) return null;
	let m = tmdbPic.exec(url);
	if (m) return own(`/api/v1/artwork/tmdb/w${w}/${m[1]}`);
	m = cachedPic.exec(url);
	if (m) return `${m[1]}/w${w}/${m[2]}`;
	return own(url);
}

export type EpisodeArt = { still?: string; overview?: string; runtime?: number };
type SeasonEp = { number: number; overview?: string; runtime?: number; still?: string };

const seasons = new Map<string, Promise<SeasonEp[]>>();

/** An episode's still, overview and length in minutes; nothing when TMDB doesn't have it. */
export async function episodeArt(tmdb: string, season: number, number: number): Promise<EpisodeArt> {
	if (!tmdb) return {};
	const key = tmdb + ':' + season;
	let eps = seasons.get(key);
	if (!eps) {
		eps = get<{ episodes?: SeasonEp[] }>(`/metadata/show/${encodeURIComponent(tmdb)}/seasons/${season}`).then(
			(r) => r.episodes || [],
			() => []
		);
		seasons.set(key, eps);
	}
	for (const e of await eps) if (e.number === number) return { still: e.still || undefined, overview: e.overview || undefined, runtime: e.runtime || undefined };
	return {};
}

/** A movie the end screen offers. */
export type AfterItem = { name: string; year?: number; backdrop?: string; overview?: string; titleId?: number; inLibrary: boolean; playable: boolean };
/** next: the next part of its collection; similar: You might also like; none: nothing to offer. */
export type MovieAfter = { year?: number; mode: 'next' | 'similar' | 'none'; collection?: string; item?: AfterItem };

type Card = { tmdb_id: string; kind: string; name: string; year?: number; backdrop?: string; overview?: string; in_library?: boolean; title_id?: number };
export type MovieDetails = { year?: number; collection?: { name: string; parts: Card[] } | null; similar?: Card[] | null };

function nextPart(d: MovieDetails, tmdb: string): Card | null {
	const parts = (d.collection && d.collection.parts) || [];
	for (let i = 0; i < parts.length; i++) if (parts[i].tmdb_id === tmdb) return parts[i + 1] || null;
	return null;
}

function similarOf(d: MovieDetails, tmdb: string): Card[] {
	return (d.similar || []).filter((s) => s.tmdb_id && s.tmdb_id !== tmdb).slice(0, 20);
}

function itemOf(c: Card, playable: Set<number>): AfterItem {
	const titleId = c.in_library && c.title_id ? c.title_id : undefined;
	return { name: c.name, year: c.year || undefined, backdrop: c.backdrop || undefined, overview: c.overview || undefined, titleId, inLibrary: !!titleId, playable: !!titleId && playable.has(titleId) };
}

/** The offer, given the details and which Library titles play here. */
export function pickAfter(d: MovieDetails | null, tmdb: string, playable: Set<number>): MovieAfter {
	if (!d) return { mode: 'none' };
	const year = d.year || undefined;
	const next = nextPart(d, tmdb);
	if (next) return { year, mode: 'next', collection: d.collection ? d.collection.name : undefined, item: itemOf(next, playable) };
	const similar = similarOf(d, tmdb).map((c) => itemOf(c, playable));
	const pick = similar.filter((s) => s.playable)[0] || similar[0];
	return pick ? { year, mode: 'similar', item: pick } : { year, mode: 'none' };
}

/** Looks it all up for a movie while it plays, so the end screen never waits. Never fails: nothing to offer instead. */
export async function movieAfter(tmdb: string): Promise<MovieAfter> {
	if (!tmdb) return { mode: 'none' };
	const d = await get<MovieDetails>(`/metadata/movie/${encodeURIComponent(tmdb)}`).catch(() => null);
	const ids: number[] = [];
	if (d) for (const c of [nextPart(d, tmdb)].concat(similarOf(d, tmdb))) if (c && c.in_library && c.title_id && ids.indexOf(c.title_id) < 0) ids.push(c.title_id);
	const playable = new Set<number>();
	if (ids.length) {
		const r = await get<{ titles: Record<string, unknown> }>(`/player/titles?ids=${ids.join(',')}`).catch(() => null);
		for (const id of ids) if (r && r.titles && r.titles[String(id)]) playable.add(id);
	}
	return pickAfter(d, tmdb, playable);
}
