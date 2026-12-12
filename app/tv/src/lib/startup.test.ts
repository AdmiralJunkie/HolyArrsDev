import { describe, expect, it } from 'vitest';
import { playingOf } from './startup.ts';

const jf = { id: 1, name: 'Home', kind: 'jellyfin' };

describe('playingOf', () => {
	it('is ready with a kept Jellyfin sign-in and a Jellyfin server', () => {
		expect(playingOf({ servers: [jf], links: [{ provider: 'jellyfin', name: 'me', kept: true }] })).toBe('ready');
	});
	it('needs setting up when the sign-in is not kept for playing', () => {
		expect(playingOf({ servers: [jf], links: [{ provider: 'jellyfin', name: 'me' }] })).toBe('unlinked');
		expect(playingOf({ servers: [jf], links: null })).toBe('unlinked');
	});
	it('tells a lost sign-in apart', () => {
		expect(playingOf({ servers: [jf], links: [], player_lost: true })).toBe('lost');
	});
	it('has nothing to play from without a Jellyfin server', () => {
		expect(playingOf({ servers: [{ id: 2, name: 'Emby', kind: 'emby' }], links: [{ provider: 'jellyfin', name: 'me', kept: true }] })).toBe('noserver');
		expect(playingOf({})).toBe('noserver');
	});
	it('says offline when every Jellyfin server failed its last call', () => {
		expect(playingOf({ servers: [{ ...jf, offline: true }], links: [{ provider: 'jellyfin', name: 'me', kept: true }] })).toBe('offline');
	});
});
