import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
vi.mock('#lib/core/api.ts', () => ({ api: { get: (path: string) => get(path) } }));

const { PlayerArt } = await import('./player-art.svelte.ts');
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

// HolyArrsDev: the end of an episode (G2 with Cancel), a show's end (G4) and the Next card (design B).
describe('player end of episode', () => {
	beforeEach(() => {
		get.mockReset();
	});

	it('finds the next episode’s still and words in the show’s TMDB season, once a season', async () => {
		get.mockImplementation(async (path: string) => {
			if (path === '/titles/7') return { kind: 'show', ids: { tmdb: '1234', tvdb: '99' }, backdrop: '/b.jpg' };
			if (path === '/metadata/show/1234/seasons/1') return { episodes: [{ number: 4, still: '/s4.jpg', overview: 'Words.', runtime: 45 }] };
			throw new Error(path);
		});
		const art = new PlayerArt();
		art.load(7);
		expect(await art.episode(1, 4)).toEqual({ still: '/s4.jpg', overview: 'Words.', runtime: 45 });
		expect(await art.episode(1, 9)).toEqual({});
		expect(art.backdrop).toBe('/b.jpg');
		expect(get.mock.calls.filter(([p]) => p.startsWith('/metadata')).length).toBe(1);
	});

	it('has nothing when the title has no TMDB show or the lookups fail', async () => {
		get.mockImplementation(async (path: string) => {
			if (path === '/titles/8') return { kind: 'show', ids: { tvdb: '5' } };
			throw new Error(path);
		});
		const art = new PlayerArt();
		art.load(8);
		expect(await art.episode(1, 1)).toEqual({});
		const broken = new PlayerArt();
		get.mockRejectedValue(new Error('down'));
		broken.load(9);
		expect(await broken.episode(1, 1)).toEqual({});
	});

	it('comes when the credits start (Jellyfin’s Outro, else TheIntroDB), else when the episode ends', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/const creditsAt = \$derived\(creditsFrom\(marks\)\);/);
		// A movie's too: its credits bring its end screen.
		expect(p).toMatch(/\n\t{4}void skipTimes\(s\.play\)/);
		expect(p).toMatch(/if \(creditsAt > 0 && !ending && !watchingCredits && video && video\.currentTime >= creditsAt[^\n]*\) beginEnd\(true\);/);
		// The credits running out before the countdown plays the next episode at once.
		expect(p).toMatch(/if \(ending === 'next'\) \{\s*playNext\(\);/);
		expect(p).toMatch(/function watchCredits\(\) \{\s*stopCountdown\(\);\s*early = false;\s*watchingCredits = true;/);
		expect(read('./player-api.ts')).not.toMatch(/credits_ticks/);
	});

	it('shrinks the video to a window top left and shows the next episode beside it', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/const shrink = \$derived\(\(ending === 'next' \|\| ending === 'movie'\) && winW >= 760 \? Math\.min\(448, winW \* 0\.36\) \/ winW : 0\);/);
		expect(p).toMatch(/\.video\.shrunk \{ z-index: 2; left: 48px; top: 48px; width: calc\(100% \* var\(--s\)\); height: calc\(100% \* var\(--s\)\);/);
		// No CSS transform on the video: Windows Chrome and Edge draw a hardware-decoded picture wrong under one.
		expect(p).not.toMatch(/\.video[^{]*\{[^}]*transform:/);
		// Nor an animated size: every in-between size rebuilds the decoder's surface (the picture froze on Android).
		expect(p).not.toMatch(/\.video[^{]*\{[^}]*transition:/);
		const e = read('./PlayerEndScreen.svelte');
		const order = ['player-play-now', 'player-stay'].map((id) => e.indexOf(id));
		expect(order[0]).toBeGreaterThan(0);
		expect(order[1]).toBeGreaterThan(order[0]);
		// Watch the credits only while they still roll.
		expect(e).toMatch(/\{#if early\}<button type="button" class="ghost" onclick=\{oncredits\} data-testid="player-credits">/);
		expect(e).toMatch(/aria-label=\{t\('mediaservers\.player\.endCancelLabel'\)\} onclick=\{oncancel\}/);
	});

	it('after a show’s last episode, says so and closes, with Back to the show', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/\{#if ending === 'last'\}\s*<PlayerShowEnd show=\{player\.open\.title\} count=\{countdown\} \{early\} onback=\{closePlayer\} oncredits=\{watchCredits\} \/>/);
		expect(read('./PlayerShowEnd.svelte')).toMatch(/t\('mediaservers\.player\.finished', \{ title: show \}\)/);
	});

	it('a movie: its end screen offers what comes after it, looked up while it plays', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/if \(!s\.episode\) void art\.tmdbId\(\)\.then\(loadAfter\)\.then\(\(a\) => !gone && \(after = a\)\);/);
		expect(p).toMatch(/ending = !nowEp \? 'movie' : upNext \? 'next' : 'last';/);
		// The countdown plays what's offered when it can, else goes back to the movie's page (as Cancel does).
		expect(p).toMatch(/function movieDone\(\) \{\s*if \(after\?\.mode !== 'none' && after\?\.item\?\.playable\) playAfter\(\);\s*else backToMovie\(\);/);
		expect(p).toMatch(/void goto\(to\(`\/library\/\$\{open\.titleId\}`\)\)/);
		expect(p).toMatch(/<PlayerMovieEnd [^\n]*onplay=\{playAfter\} oncancel=\{backToMovie\} ongo=\{goToAfter\} onagain=\{playAgain\} oncredits=\{watchCredits\} \/>/);
		const e = read('./PlayerMovieEnd.svelte');
		// N3 and N5: Play now, then Cancel; N4 and N6: Cancel, then Go to movie; N1: Back to the movie, then Play again.
		const at = (id: string, from = 0) => e.indexOf(`data-testid="${id}"`, from);
		expect(at('player-play-now')).toBeLessThan(at('player-stay'));
		expect(at('player-stay', at('player-play-now'))).toBeLessThan(at('player-go-to-movie'));
		expect(at('player-back-to-movie')).toBeLessThan(at('player-play-again'));
		expect(e).toMatch(/\{#if item && !item\.inLibrary\}<span class="chip" data-testid="player-not-in-library">/);
	});
});
