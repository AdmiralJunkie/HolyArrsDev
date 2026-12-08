// The parts of an episode or a movie the player marks on its progress bar and
// offers to skip (the intro and the recap); the credits bring the end screen.
// The same rules as the web app's player (player-skip.ts). Times in seconds.
import { TICKS } from '../lib/format.ts';
import type { SkipTimes } from '../lib/playback.ts';

export type PartKind = 'intro' | 'recap' | 'credits';
export type Part = { kind: PartKind; from: number; to: number };

/** The known parts in order, each ending where its end is given or else at the end of the file. */
export function parts(s: SkipTimes | null, length: number): Part[] {
	if (!s) return [];
	const out: Part[] = [];
	for (const kind of ['recap', 'intro', 'credits'] as const) {
		const p = s[kind];
		if (!p) continue;
		const from = p.start_ticks / TICKS;
		const to = p.end_ticks > 0 ? p.end_ticks / TICKS : length;
		if (to > from) out.push({ kind, from, to });
	}
	return out.sort((a, b) => a.from - b.from);
}

/** The intro or recap playing at time, while more than a second of it is left. */
export function skippable(list: Part[], time: number): Part | null {
	for (const p of list) if (p.kind !== 'credits' && time >= p.from && time < p.to - 1) return p;
	return null;
}

/** Where the credits start (seconds; 0 when not known). */
export function creditsFrom(list: Part[]): number {
	for (const p of list) if (p.kind === 'credits') return p.from;
	return 0;
}

/** How far through a part time is, 0 to 1. */
export function through(p: Part, time: number): number {
	return Math.min(1, Math.max(0, (time - p.from) / (p.to - p.from)));
}
