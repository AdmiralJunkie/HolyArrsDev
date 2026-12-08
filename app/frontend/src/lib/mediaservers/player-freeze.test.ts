import { describe, expect, it } from 'vitest';
import { FreezeWatch, decodedFrames, pictureRuns } from './player-freeze.ts';

// Samples a second apart: frames(i) and time(i) for i = 0..n-1; true where the watch says frozen.
function run(w: FreezeWatch, n: number, frames: (i: number) => number | undefined, time = (i: number) => i, running = (_i: number) => true) {
	return Array.from({ length: n }, (_, i) => w.check({ now: i * 1000, time: time(i), frames: frames(i), running: running(i) }));
}

describe('a picture that stopped while the time runs on', () => {
	it('is not frozen while frames keep coming', () => {
		expect(run(new FreezeWatch(), 10, (i) => i * 24)).not.toContain(true);
	});

	it('is frozen once the frames stop for three seconds and the time moved on, then watches afresh', () => {
		const got = run(new FreezeWatch(), 12, (i) => Math.min(i, 4) * 24);
		expect(got.indexOf(true)).toBe(7);
		expect(got.filter(Boolean)).toHaveLength(2);
	});

	it('is not frozen while paused, seeking or hidden, nor when the time stands still too', () => {
		expect(run(new FreezeWatch(), 10, () => 100, (i) => i, () => false)).not.toContain(true);
		expect(run(new FreezeWatch(), 10, () => 100, () => 5)).not.toContain(true);
	});

	it('starts the count again after a pause', () => {
		const got = run(new FreezeWatch(), 8, () => 100, (i) => i, (i) => i !== 2);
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
