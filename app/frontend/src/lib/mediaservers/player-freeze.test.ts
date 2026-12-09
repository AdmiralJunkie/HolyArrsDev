import { describe, expect, it } from 'vitest';
import { FREEZE_FORGET_MS, FreezeLadder, FreezeWatch, decodedFrames, pictureRuns } from './player-freeze.ts';

// Samples half a second apart (as the player looks): frames(i) and time(i) for i = 0..n-1; true where the watch says frozen.
function run(w: FreezeWatch, n: number, frames: (i: number) => number | undefined, time = (i: number) => i / 2, running = (_i: number) => true) {
	return Array.from({ length: n }, (_, i) => w.check({ now: i * 500, time: time(i), frames: frames(i), running: running(i) }));
}

describe('a picture that stopped while the time runs on', () => {
	it('is not frozen while frames keep coming', () => {
		expect(run(new FreezeWatch(), 10, (i) => i * 24)).not.toContain(true);
	});

	it('is frozen once the frames stop for a second and a half and the time moved on, then watches afresh', () => {
		const got = run(new FreezeWatch(), 12, (i) => Math.min(i, 4) * 24);
		expect(got.indexOf(true)).toBe(7);
		expect(got.filter(Boolean)).toHaveLength(2);
	});

	it('is not frozen while paused, seeking or hidden, nor when the time stands still too', () => {
		expect(run(new FreezeWatch(), 10, () => 100, (i) => i / 2, () => false)).not.toContain(true);
		expect(run(new FreezeWatch(), 10, () => 100, () => 5)).not.toContain(true);
	});

	it('starts the count again after a pause', () => {
		const got = run(new FreezeWatch(), 8, () => 100, (i) => i / 2, (i) => i !== 2);
		expect(got.indexOf(true)).toBe(5);
	});

	it('never says frozen where the browser counts no frames', () => {
		expect(run(new FreezeWatch(), 10, () => undefined)).not.toContain(true);
	});

	it('reads the decoded frames and whether the picture should move', () => {
		const v = { getVideoPlaybackQuality: () => ({ totalVideoFrames: 42 }), paused: false, seeking: false, ended: false, readyState: 4 } as unknown as HTMLVideoElement;
		expect(decodedFrames(v)).toBe(42);
		expect(decodedFrames({} as HTMLVideoElement)).toBeUndefined();
		expect(pictureRuns(v, false)).toBe(true);
		expect(pictureRuns(v, true)).toBe(false);
		expect(pictureRuns({ ...v, readyState: 2 } as HTMLVideoElement, false)).toBe(false);
	});
});

describe('what the player does about a freeze', () => {
	it('nudges first, then rebuilds the decoder, then plays the H.264 stream, then leaves it', () => {
		const l = new FreezeLadder();
		expect([1, 2, 3, 4].map((n) => l.next(n * 1000, false, true))).toEqual(['nudge', 'reset', 'fallBack', 'none']);
	});

	it('never restarts the stream while the end screen shows', () => {
		const l = new FreezeLadder();
		expect([1, 2, 3].map((n) => l.next(n * 1000, true, true))).toEqual(['nudge', 'reset', 'none']);
	});

	it('goes from the nudge to the fallback where the stream can’t rebuild its decoder (a file, Safari)', () => {
		const l = new FreezeLadder();
		expect([1, 2, 3].map((n) => l.next(n * 1000, false, false))).toEqual(['nudge', 'fallBack', 'none']);
		const e = new FreezeLadder();
		expect([1, 2].map((n) => e.next(n * 1000, true, false))).toEqual(['nudge', 'none']);
	});

	it('starts again from the nudge when the last freeze was over a minute ago', () => {
		const l = new FreezeLadder();
		expect(l.next(0, false, true)).toBe('nudge');
		expect(l.next(1000, false, true)).toBe('reset');
		expect(l.next(1000 + FREEZE_FORGET_MS + 1, false, true)).toBe('nudge');
	});
});
