import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { creditsFrom, parts, skippable, through } from './player-skip.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const T = 10_000_000;

// HolyArrsDev: the Skip button (K3 with L5's pill; L2 while the controls are hidden) and the progress bar's bands.
describe('player skip times', () => {
	const times = { source: 'theintrodb' as const, intro: { start_ticks: 0, end_ticks: 85 * T }, recap: null, credits: { start_ticks: 2580 * T, end_ticks: 0 } };

	it('reads the parts in seconds, credits running to the end when no end is given', () => {
		expect(parts(times, 3000)).toEqual([
			{ kind: 'intro', from: 0, to: 85 },
			{ kind: 'credits', from: 2580, to: 3000 }
		]);
		expect(parts(null, 3000)).toEqual([]);
		expect(parts({ source: 'jellyfin', intro: { start_ticks: 90 * T, end_ticks: 30 * T }, recap: { start_ticks: 0, end_ticks: 40 * T }, credits: null }, 100)).toEqual([{ kind: 'recap', from: 0, to: 40 }]);
		expect(creditsFrom(parts(times, 3000))).toBe(2580);
		expect(creditsFrom([])).toBe(0);
	});

	it('offers Skip during the intro or recap until its last second, never for the credits', () => {
		const list = parts(times, 3000);
		expect(skippable(list, 10)?.kind).toBe('intro');
		expect(skippable(list, 84.5)).toBeNull();
		expect(skippable(list, 2700)).toBeNull();
		expect(through(list[0], 42.5)).toBeCloseTo(0.5);
	});

	it('puts the Skip button in the dock after the time played and shrinks the dock to it while hidden', () => {
		const d = read('./PlayerDock.svelte');
		expect(d.indexOf('player-time')).toBeLessThan(d.indexOf('class="slot"'));
		expect(d.indexOf('class="slot"')).toBeLessThan(d.indexOf('<PlayerScrub'));
		expect(d).toMatch(/\.dock\.stub \{ width: var\(--stub-w\); \}/);
		expect(d).toMatch(/const btnLeft = \$derived\(stub \? stubW - 2 - 8 - btnW : slotX\);/);
		expect(d).toMatch(/text-transform: uppercase;/);
		const p = read('./Player.svelte');
		expect(p).toMatch(/class:keep=\{!awake && !!live\}/);
		expect(p).toMatch(/stub=\{!awake && !!skipShown\} quiet=\{!awake && !skipShown\} onskip=\{skipPart\}/);
		expect(p).toMatch(/\.idle \.top, \.idle \.dock-wrap:not\(\.keep\) \{ opacity: 0; pointer-events: none; \}/);
		expect(read('./PlayerScrub.svelte')).toMatch(/data-testid="player-mark-\{m\.kind\}"/);
	});

	it('skips from the stub without opening the whole dock, which then fades out', () => {
		const p = read('./Player.svelte');
		expect(read('./PlayerDock.svelte')).toMatch(/onclick=\{\(\) => onskip\?\.\(stub\)\} data-testid="player-skip"/);
		expect(p).toMatch(/function skipPart\(fromStub = false\) \{[\s\S]*?if \(!fromStub\) poke\(\);\s*\}/);
		// Only a mouse wakes the controls by moving: a finger moves a little in every tap.
		expect(p).toMatch(/const moved = \(e: PointerEvent\) => player\.open && e\.pointerType === 'mouse' && poke\(\);/);
		expect(p).toMatch(/<svelte:window onkeydown=\{onkey\} onpointermove=\{moved\}/);
		expect(p).not.toMatch(/onpointermove=\{poke\}/);
	});

	it('shows the TheIntroDB card only while metadata lookups are on, greyed out without a media server', () => {
		const c = read('./SkipTimesCard.svelte');
		expect(c).toMatch(/\{#if mode !== 'off'\}\s*<SettingsCard id="metadata-skip-times"/);
		expect(c).toMatch(/const blocked = \$derived\(!answer \|\| !answer\.servers\);/);
	});
});
