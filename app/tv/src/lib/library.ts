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

/** A poster at the small size the server keeps (250 px wide), sharp at TV poster size. */
export function posterUrl(src: string | null): string | null {
	if (!src) return null;
	const u = own(src);
	if (!u) return null;
	return /\/api\/v1\/artwork\//.test(u) && !/size=/.test(u) ? u + (u.indexOf('?') >= 0 ? '&' : '?') + 'size=250' : u;
}

function titleOf(t: GridTitle): Title {
	return {
		id: t.id,
		kind: t.kind === 'show' ? 'show' : 'movie',
		name: t.name,
		year: t.year,
		overview: t.overview,
		poster: t.artwork && t.artwork.length ? t.artwork[0] : null,
		backdrop: t.backdrop ? own(t.backdrop) : null,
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

/** Splits playable titles into the home screen's rows. */
export function rowsOf(titles: Title[]): Row[] {
	const recent = titles
		.filter((t) => t.addedAt)
		.sort((a, b) => (a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : 0))
		.slice(0, 24);
	const movies = titles.filter((t) => t.kind === 'movie').sort(byName);
	const shows = titles.filter((t) => t.kind === 'show').sort(byName);
	return [
		{ id: 'recent', name: 'Recently added', titles: recent },
		{ id: 'movies', name: 'Movies', titles: movies },
		{ id: 'shows', name: 'Shows', titles: shows }
	].filter((r) => r.titles.length > 0);
}

/** Every movie and show in the Library that plays here. */
export async function loadLibrary(): Promise<Title[]> {
	const r = await get<{ titles?: GridTitle[] }>('/titles?grid=1');
	const all = (r.titles || []).filter((t) => t.kind === 'movie' || t.kind === 'show').map(titleOf);
	const ok = await playable(all.map((t) => t.id));
	return all.filter((t) => ok.has(t.id));
}

/** One title's full details (overview, backdrop, logo) for its page. */
export async function loadTitle(id: number): Promise<Title> {
	return titleOf(await get<GridTitle>(`/titles/${id}`));
}
