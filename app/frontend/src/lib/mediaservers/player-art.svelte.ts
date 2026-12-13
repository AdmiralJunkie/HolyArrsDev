// HolyArrsDev: pictures and words for the player's title logo, Next card and end of episode screen, from the same TMDB
// metadata the title page shows: the show's backdrop, and an episode's still, overview and length. The Library
// title says which TMDB show it is (as the Library title page reads it); each season is asked once per play.
import { api } from '#lib/core/api.ts';
import { extrasIdOf } from '#lib/ui/library-art.ts';
import { proxied } from '#lib/core/tmdb-image.ts';

export type EpisodeArt = { still?: string; overview?: string; runtime?: number };

type Ep = { number: number; overview?: string; runtime?: number; still?: string };
type TitleArt = { kind: 'movie' | 'show'; ids?: Record<string, string> | null; backdrop?: string | null };

export class PlayerArt {
	backdrop = $state<string | null>(null);
	/** The title's logo (TMDB, through the app's picture cache), or null while unknown or when it has none. */
	logo = $state<string | null>(null);
	/** True once the logo question is answered, so the name shows only when there really is no logo. */
	logoKnown = $state(false);
	private titleId = 0;
	private tmdb: Promise<string> = Promise.resolve('');
	private seasons = new Map<number, Promise<Ep[]>>();

	/** Starts on a title's pictures (again only for another title). */
	load(titleId: number) {
		if (titleId === this.titleId) return;
		this.titleId = titleId;
		this.backdrop = null;
		this.logo = null;
		this.logoKnown = false;
		this.seasons.clear();
		this.tmdb = api
			.get<TitleArt>(`/titles/${titleId}`)
			.then((v) => {
				if (this.titleId === titleId) this.backdrop = v.backdrop ?? null;
				const tmdb = extrasIdOf(v);
				// The same details the title page reads its logo from (the server keeps them).
				const answer = tmdb ? api.get<{ logo?: string | null }>(`/metadata/${v.kind}/${encodeURIComponent(tmdb)}`) : Promise.resolve(null);
				void answer.then(
					(m) => this.titleId === titleId && this.setLogo(m?.logo),
					() => this.titleId === titleId && this.setLogo(null)
				);
				return tmdb;
			})
			.catch(() => {
				if (this.titleId === titleId) this.logoKnown = true;
				return '';
			});
	}

	private setLogo(logo: string | null | undefined) {
		this.logo = typeof logo === 'string' && logo.trim() ? proxied(logo) : null;
		this.logoKnown = true;
	}

	/** The title's TMDB id ("" when it has no real one): a movie's end screen looks up what comes after it. */
	tmdbId(): Promise<string> {
		return this.tmdb;
	}

	/** An episode's still, overview and length in minutes; none of them when TMDB doesn't have the episode. */
	async episode(season: number, number: number): Promise<EpisodeArt> {
		const tmdb = await this.tmdb;
		if (!tmdb) return {};
		let eps = this.seasons.get(season);
		if (!eps) {
			eps = api
				.get<{ episodes?: Ep[] }>(`/metadata/show/${encodeURIComponent(tmdb)}/seasons/${season}`)
				.then((r) => r.episodes ?? [])
				.catch(() => []);
			this.seasons.set(season, eps);
		}
		const e = (await eps).find((x) => x.number === number);
		return e ? { still: e.still || undefined, overview: e.overview || undefined, runtime: e.runtime || undefined } : {};
	}
}
