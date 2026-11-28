import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ApiError } from '#lib/core/api.ts';
import { closePlayer, openPlayer, player } from '#lib/core/player.svelte.ts';
import { whyNot } from './player-api.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

// HolyArrsDev: the built-in player, step 2.
describe('player state', () => {
	it('opens and closes on a title', () => {
		openPlayer(7, 'Arrival');
		expect(player.open).toEqual({ titleId: 7, title: 'Arrival' });
		closePlayer();
		expect(player.open).toBeNull();
	});
});

describe('whyNot', () => {
	it('words each reason the server gives, and anything else as the server failing', () => {
		const why = (reason?: string) => whyNot(new ApiError('x', 409, reason ? { reason } : {}));
		const words = ['sign_in', 'not_found', 'no_server', 'kind', 'busy'].map((r) => why(r));
		expect(new Set(words).size).toBe(5);
		expect(why()).toBe(whyNot(new Error('offline')));
		expect(words).not.toContain(why());
	});
});

describe('where Play shows', () => {
	it('the hover card plays an owned movie only when the player is ready, first in its buttons', () => {
		const card = read('../ui/GrowCard.svelte');
		expect(card).toMatch(/const playable = \$derived\(player\.ready && kind === 'movie' && owned\?\.state === 'available' && !!followId\);/);
		expect(card).toMatch(/<div class="buttons">\s*<!--[^>]*-->\s*\{#if playable\}<IconButton class="play"/);
	});
	it('a movie page shows Play when the server says it can play', () => {
		const btn = read('./PlayButton.svelte');
		expect(btn).toMatch(/if \(!ready\) return;\s*canPlay\(id\)/);
		expect(read('../discover/TitlePage.svelte')).toMatch(/\{#if d\.kind === 'movie' && ownState\.kind === 'have'\}<PlayButton titleId=\{owned\.id\} title=\{d\.name\} \/>\{\/if\}/);
		expect(read('../../routes/library/[id]/+page.svelte')).toMatch(/<PlayButton titleId=\{title!\.id\} title=\{title!\.name\} \/>/);
	});
	it('the app frame mounts the player once and closes it at sign-out', () => {
		const layout = read('../../routes/+layout.svelte');
		expect(layout.match(/<Player \/>/g)).toHaveLength(1);
		expect(layout).toMatch(/player\.ready = false;\s*closePlayer\(\);/);
	});
	it('the player ends its play when closed or when the page goes', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/return \(\) => \{\s*gone = true;\s*finish\(\);/);
		expect(p).toMatch(/onpagehide=\{\(\) => current && void stopPlay\(current\)\}/);
		expect(read('./player-api.ts')).toMatch(/method: 'POST', keepalive: true/);
	});
});
