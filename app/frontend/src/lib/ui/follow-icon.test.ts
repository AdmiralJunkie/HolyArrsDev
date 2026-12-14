import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// HolyArrsDev: Follow is a calendar, since the bell means kept up to date. Upstream's Follow is a bell, so a merge
// can swap it back without anything else failing.
describe('the Follow button', () => {
	it('is a calendar pill with the hint', () => {
		const b = readFileSync(new URL('./FollowButton.svelte', import.meta.url), 'utf8');
		expect(b).toMatch(/<ActionButton icon=\{on \? 'calendarCheck' : 'calendarPlus'\} pill label=\{followLabel\(on\)\} title=\{followHint\(kind, on, !titleId\)\}/);
		expect(b).not.toMatch(/'bellOn'/);
	});
});
