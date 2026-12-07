// HolyArrsDev: what the end of a movie offers (designs N1, N3 to N6), looked up while the movie plays so the end
// screen never waits. From the movie's TMDB details (GET /metadata/movie/{tmdb}, kid-filtered and joined with the
// Library): the next part of its collection by release date, played when it can be played here and otherwise
// opened on its page to request; else a similar movie, one I can play here first; else nothing (metadata lookups
// off, or nothing to offer), and the screen only says I've finished it.
import { api } from '#lib/core/api.ts';

/** A movie the end screen offers. */
export type AfterItem = { tmdb: string; kind: 'movie' | 'show'; name: string; year?: number; backdrop?: string; overview?: string; titleId?: number; inLibrary: boolean; playable: boolean };

/** next: the next part of the collection (named collection); similar: You might also like; none: nothing to offer. */
export type MovieAfter = { tmdb: string; year?: number; mode: 'next' | 'similar' | 'none'; collection?: string; item?: AfterItem };

type Card = { tmdb_id: string; kind: 'movie' | 'show'; name: string; year?: number; backdrop?: string; overview?: string; in_library?: boolean; title_id?: number };
export type MovieDetails = { year?: number; collection?: { name: string; parts: Card[] } | null; similar?: Card[] | null };

/** How many similar movies are asked about at most. */
export const SIMILAR_MAX = 20;

/** The next part after this movie in its collection (in release order); null when it is the last or not in one. */
export function nextPart(d: MovieDetails, tmdb: string): Card | null {
	const parts = d.collection?.parts ?? [];
	const at = parts.findIndex((p) => p.tmdb_id === tmdb);
	return at >= 0 ? (parts[at + 1] ?? null) : null;
}

/** The similar movies worth offering: not this one, at most SIMILAR_MAX. */
export function similarOf(d: MovieDetails, tmdb: string): Card[] {
	return (d.similar ?? []).filter((s) => s.tmdb_id && s.tmdb_id !== tmdb).slice(0, SIMILAR_MAX);
}

/** The Library titles the end screen could play: asked about in one go. */
export function libraryIds(d: MovieDetails, tmdb: string): number[] {
	const ids = [nextPart(d, tmdb), ...similarOf(d, tmdb)].map((c) => (c?.in_library && c.title_id ? c.title_id : 0)).filter(Boolean);
	return [...new Set(ids)];
}

function item(c: Card, playable: Set<number>): AfterItem {
	const titleId = c.in_library && c.title_id ? c.title_id : undefined;
	return { tmdb: c.tmdb_id, kind: c.kind, name: c.name, year: c.year || undefined, backdrop: c.backdrop || undefined, overview: c.overview || undefined, titleId, inLibrary: !!titleId, playable: !!titleId && playable.has(titleId) };
}

/** The choice, given the details and which Library titles I can play here. */
export function pickAfter(d: MovieDetails | null, tmdb: string, playable: Set<number>): MovieAfter {
	if (!d) return { tmdb, mode: 'none' };
	const year = d.year || undefined;
	const next = nextPart(d, tmdb);
	if (next) return { tmdb, year, mode: 'next', collection: d.collection?.name, item: item(next, playable) };
	const similar = similarOf(d, tmdb).map((c) => item(c, playable));
	const pick = similar.find((s) => s.playable) ?? similar[0];
	return pick ? { tmdb, year, mode: 'similar', item: pick } : { tmdb, year, mode: 'none' };
}

/** Looks it all up for a movie (by its TMDB id; "" when the title has none): never fails, nothing to offer instead. */
export async function loadAfter(tmdb: string): Promise<MovieAfter> {
	if (!tmdb) return { tmdb, mode: 'none' };
	const d = await api.get<MovieDetails>(`/metadata/movie/${encodeURIComponent(tmdb)}`).catch(() => null);
	const ids = d ? libraryIds(d, tmdb) : [];
	const playable = new Set<number>();
	if (ids.length) {
		const r = await api.get<{ titles: Record<string, unknown> }>(`/player/titles?ids=${ids.join(',')}`).catch(() => null);
		for (const id of ids) if (r?.titles?.[String(id)]) playable.add(id);
	}
	return pickAfter(d, tmdb, playable);
}
