// HolyArrsDev: the parts of an episode the player marks on its progress bar and offers to skip (the intro and
// the recap); the credits only bring the end of episode screen. Times here are in seconds.
import { TICKS, type SkipTimes } from './player-api.ts';

export type PartKind = 'intro' | 'recap' | 'credits';
export type Part = { kind: PartKind; from: number; to: number };

/** The known parts, in order, each ending where its end is given or else at the end of the file (length). */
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

/** The intro or recap playing at time, while more than a second of it is left; null otherwise. */
export function skippable(list: Part[], time: number): Part | null {
	return list.find((p) => p.kind !== 'credits' && time >= p.from && time < p.to - 1) ?? null;
}

/** Where the credits start (seconds; 0 when not known). */
export function creditsFrom(list: Part[]): number {
	return list.find((p) => p.kind === 'credits')?.from ?? 0;
}

/** How far through a part time is, 0 to 1. */
export function through(p: Part, time: number): number {
	return Math.min(1, Math.max(0, (time - p.from) / (p.to - p.from)));
}
