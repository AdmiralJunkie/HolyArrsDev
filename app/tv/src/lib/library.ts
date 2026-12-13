// The Library as the TV shows it: only movies and shows that play here
// (a connected Jellyfin server has them and my sign-in for playing is kept),
// in rows.
import { get, own } from './api.ts';

export type Title = {
	id: number;
	kind: 'movie' | 'show';
	name: string;
	year?: number;
	overview?: string;
	poster: string | null;
	backdrop: string | null;
	logo: string | null;
	genres: string[];
	runtime?: number;
	rating?: string;
	addedAt: string;
	/** The title's outside ids (tmdb, imdb, tvdb...): the player looks up episode stills and what comes after a movie. */
	ids: Record<string, string>;
};

export type Row = { id: string; name: string; titles: Title[] };

type GridTitle = {
	id: number;
	kind: string;
	name: string;
	year?: number;
	overview?: string;
	artwork?: string[];
	backdrop?: string;
	logo?: string;
	genres?: string[];
	runtime_minutes?: number;
	rating?: string;
	added_at?: string;
	ids?: Record<string, string> | null;
};

/**
 * A poster as the server stores it (TMDB's 500 px wide), not the 250 px
 * thumbnail: the TV shows posters at 180 to 230 px on a 4K panel, where the
 * thumbnail looked soft. Only posters on screen are drawn, so the cost stays small.
 */
export function posterUrl(src: string | null): string | null {
	return src ? own(src) : null;
}

/**
 * A backdrop at TMDB's full size instead of 1280 px, which the TV stretched
 * across 1920 and looked soft. Backdrop decodes it off screen before showing it.
 */
export function bigArt(src: string | null): string | null {
	const u = own(src);
	return u ? u.replace('/w1280/', '/original/') : null;
}

function titleOf(t: GridTitle): Title {
	return {
		id: t.id,
		kind: t.kind === 'show' ? 'show' : 'movie',
		name: t.name,
		year: t.year,
		overview: t.overview,
		poster: t.artwork && t.artwork.length ? t.artwork[0] : null,
		backdrop: bigArt(t.backdrop ?? null),
		logo: t.logo ? own(t.logo) : null,
		genres: t.genres || [],
		runtime: t.runtime_minutes,
		rating: t.rating,
		addedAt: t.added_at || '',
		ids: t.ids || {}
	};
}

/** Which of these titles play here, asked 500 at a time. */
async function playable(ids: number[]): Promise<Set<number>> {
	const yes = new Set<number>();
	for (let i = 0; i < ids.length; i += 500) {
		const part = ids.slice(i, i + 500);
		const r = await get<{ titles: Record<string, unknown> }>(`/player/titles?ids=${part.join(',')}`);
		for (const id of part) if (r.titles && r.titles[String(id)]) yes.add(id);
	}
	return yes;
}

const byName = (a: Title, b: Title) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
const byAdded = (a: Title, b: Title) => (a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : 0);

export type Section = 'tv' | 'movies';
const KIND: Record<Section, 'show' | 'movie'> = { tv: 'show', movies: 'movie' };

function recent(titles: Title[], n: number): Title[] {
	return titles.filter((t) => t.addedAt).sort(byAdded).slice(0, n);
}

/** Home's rows: the newest titles, then the newest movies and shows. */
export function homeRows(titles: Title[]): Row[] {
	return [
		{ id: 'home:recent', name: 'Recently added', titles: recent(titles, 24) },
		{ id: 'home:movies', name: 'Movies', titles: recent(titles.filter((t) => t.kind === 'movie'), 24) },
		{ id: 'home:shows', name: 'Shows', titles: recent(titles.filter((t) => t.kind === 'show'), 24) }
	].filter((r) => r.titles.length > 0);
}

export type Sort = 'added' | 'name';

/** A section's genres, biggest first, for the grid's Genre picker. */
export function genresOf(titles: Title[], section: Section): string[] {
	const count = new Map<string, number>();
	for (const t of titles) if (t.kind === KIND[section]) for (const g of t.genres) count.set(g, (count.get(g) || 0) + 1);
	return Array.from(count.entries())
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map((e) => e[0]);
}

/** A section's grid: its movies or shows, one genre or all, newest first or A to Z (titles with no added date last). */
export function gridTitles(titles: Title[], section: Section, genre: string | null, sort: Sort): Title[] {
	const mine = titles.filter((t) => t.kind === KIND[section] && (!genre || t.genres.indexOf(genre) >= 0));
	return mine.sort(sort === 'name' ? byName : (a, b) => byAdded(a, b) || byName(a, b));
}

/** Every movie and show in the Library: only those that play here, unless browsing without playing. */
export async function loadLibrary(all = false): Promise<Title[]> {
	const r = await get<{ titles?: GridTitle[] }>('/titles?grid=1');
	const titles = (r.titles || []).filter((t) => t.kind === 'movie' || t.kind === 'show').map(titleOf);
	if (all) return titles;
	const ok = await playable(titles.map((t) => t.id));
	return titles.filter((t) => ok.has(t.id));
}

// Kept while the app runs, so coming back from a title is instant.
let kept: { all: boolean; titles: Title[] } | null = null;

export async function library(all: boolean, again = false): Promise<Title[]> {
	if (kept && kept.all === all && !again) return kept.titles;
	const titles = await loadLibrary(all);
	kept = { all, titles };
	return titles;
}

export function keptLibrary(all: boolean): Title[] | null {
	return kept && kept.all === all ? kept.titles : null;
}

export function forgetLibrary(): void {
	kept = null;
}

/** One title's full details (overview, backdrop, logo) for its page. */
export async function loadTitle(id: number): Promise<Title> {
	return titleOf(await get<GridTitle>(`/titles/${id}`));
}
