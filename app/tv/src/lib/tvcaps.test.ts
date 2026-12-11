import { describe, expect, it } from 'vitest';
import { capsFrom } from './tvcaps.ts';
import { dvOf } from './playback.ts';

describe('the TV screen', () => {
	it('reads the launcher answers from the address', () => {
		expect(capsFrom('?hdr=1&dv=1')).toEqual({ hdr: true, dv: true });
		expect(capsFrom('?hdr=1&dv=0')).toEqual({ hdr: true, dv: false });
		expect(capsFrom('')).toEqual({ hdr: null, dv: null });
	});
	it('takes Dolby Vision fully, as a fallback or not at all', () => {
		expect(dvOf(true, { hdr: true, dv: true })).toBe('full');
		expect(dvOf(true, { hdr: true, dv: false })).toBe('fallback');
		expect(dvOf(true, { hdr: null, dv: null })).toBe('fallback');
		expect(dvOf(false, { hdr: true, dv: true })).toBeUndefined();
	});
});
