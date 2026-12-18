import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// HolyArrsDev: Follow is a calendar, since the bell means kept up to date. Upstream's Follow is a bell, so a merge
// can swap it back without anything else failing.
describe('the Follow button', () => {
	it('is an empty calendar on glass, and while followed the white fill with the calendar cut through it (design Y2)', () => {
		const b = readFileSync(new URL('./FollowButton.svelte', import.meta.url), 'utf8');
		expect(b).toMatch(/<ActionButton icon="calendar" class="follow-cal" label=\{followLabel\(on\)\} pressed=\{on\}/);
		expect(b).not.toMatch(/calendarCheck|calendarPlus/);
		// The fill is its own layer (::before) with the calendar masked out of it; the button itself goes clear.
		expect(b).toContain(":global(.ui-act.round.follow-cal[aria-pressed='true']) { background: transparent; border-color: transparent; color: transparent; }");
		expect(b).toContain("mask: var(--cal) center / 22px 22px no-repeat, linear-gradient(#000 0 0); mask-composite: exclude;");
		expect(b).not.toMatch(/'bellOn'/);
	});
});
