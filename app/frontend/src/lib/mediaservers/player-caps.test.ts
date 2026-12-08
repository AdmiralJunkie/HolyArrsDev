import { describe, expect, it } from 'vitest';
import { beyondH264, probeCaps } from './player-caps.ts';

type Info = { supported: boolean; smooth: boolean; powerEfficient: boolean };
type Config = { type: string; video: { contentType: string; height: number; transferFunction?: string } };

// A browser that decodes only what `ok` allows, all smooth; hardware (power-efficient) only where `hw` allows.
function caps(ok: (c: Config) => boolean, hw: (c: Config) => boolean = () => true) {
	const asked: Config[] = [];
	return {
		asked,
		decodingInfo: async (c: Config): Promise<Info> => {
			asked.push(c);
			return { supported: ok(c), smooth: ok(c), powerEfficient: ok(c) && hw(c) };
		}
	};
}
const base = { video: ['h264'], audio: ['aac'] };
const hevc = (c: Config) => c.video.contentType.includes('hvc1');

describe('what the browser plays in hardware', () => {
	it('takes the best HEVC size and HDR it passes, through Media Source', async () => {
		const c = caps((x) => hevc(x) && x.video.height <= 2160);
		const got = await probeCaps({ caps: c as never, mse: true, tonemaps: true }, base);
		expect(got).toEqual({ video: ['h264', 'hevc'], audio: ['aac'], limits: { hevc: { height: 2160, bits: 10, hdr: true } } });
		expect(c.asked[0]).toMatchObject({ type: 'media-source', video: { contentType: 'video/mp4; codecs="hvc1.2.4.L153.90"', transferFunction: 'pq' } });
		expect(beyondH264(got)).toBe(true);
	});

	it('leaves out HDR on a screen that shows none and a browser that does not tone-map', async () => {
		const got = await probeCaps({ caps: caps(hevc) as never, mse: true, hdrScreen: false, tonemaps: false }, base);
		expect(got.limits).toEqual({ hevc: { height: 2160, bits: 10, hdr: false } });
	});

	it('only counts decoding in hardware: a software HEVC decoder is not taken', async () => {
		const got = await probeCaps({ caps: caps(hevc, (x) => x.video.height <= 1080) as never, mse: true, tonemaps: true }, base);
		expect(got.limits).toEqual({ hevc: { height: 1080, bits: 10, hdr: false } });
		const none = await probeCaps({ caps: caps(hevc, () => false) as never, mse: true }, base);
		expect(none).toEqual(base);
		expect(beyondH264(none)).toBe(false);
	});

	it('asks about VP9 in WebM, and nothing without media capabilities', async () => {
		const c = caps((x) => x.video.contentType.startsWith('video/webm') && x.video.height <= 1080);
		const got = await probeCaps({ caps: c as never, mse: false }, base);
		expect(got.limits).toEqual({ vp9: { height: 1080, bits: 8, hdr: false } });
		expect(c.asked.every((x) => x.type === 'file')).toBe(true);
		expect(await probeCaps({ caps: null }, base)).toEqual(base);
	});
});
