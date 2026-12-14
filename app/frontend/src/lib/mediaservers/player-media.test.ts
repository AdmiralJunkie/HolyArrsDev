import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PlayerMedia } from './player-media.svelte.ts';

// A stand-in video: only what PlayerMedia.attach reads, and events it can be sent.
function fakeVideo() {
	const v = new EventTarget() as EventTarget & Record<string, unknown>;
	Object.assign(v, { currentTime: 0, duration: NaN, buffered: { length: 0, start: () => 0, end: () => 0 }, volume: 1, muted: false, disablePictureInPicture: true });
	return v;
}

describe('the time while a play restarts', () => {
	// attach() also follows full screen on the document; these tests run without a page.
	beforeAll(() => vi.stubGlobal('document', new EventTarget()));
	it('stays at the restarted place while the new stream reads 0, then follows the video', () => {
		const m = new PlayerMedia();
		const v = fakeVideo();
		m.attach(v as unknown as HTMLVideoElement);
		v.currentTime = 289;
		v.dispatchEvent(new Event('timeupdate'));
		expect(m.time).toBe(289);
		m.holdAt(289);
		v.currentTime = 0;
		v.dispatchEvent(new Event('emptied'));
		v.dispatchEvent(new Event('timeupdate'));
		expect(m.time).toBe(289);
		v.currentTime = 288.5;
		v.dispatchEvent(new Event('timeupdate'));
		expect(m.time).toBe(288.5);
		// Let go: the next 0 is a real 0.
		v.currentTime = 0;
		v.dispatchEvent(new Event('timeupdate'));
		expect(m.time).toBe(0);
	});

	it('lets go once the new stream plays, even somewhere else', () => {
		const m = new PlayerMedia();
		const v = fakeVideo();
		m.attach(v as unknown as HTMLVideoElement);
		m.holdAt(289);
		v.currentTime = 240;
		v.dispatchEvent(new Event('timeupdate'));
		expect(m.time).toBe(289);
		v.dispatchEvent(new Event('playing'));
		expect(m.time).toBe(240);
	});
});
