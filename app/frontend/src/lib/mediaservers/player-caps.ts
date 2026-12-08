// HolyArrsDev: what this browser plays smoothly and in hardware beyond H.264 (HEVC, AV1, VP9), for the server to
// send those films as they are or remuxed instead of transcoding them (player_profiles.go). Asked of
// navigator.mediaCapabilities once per page: a codec counts only when the browser says it decodes it smoothly AND
// power-efficiently (in hardware), so a browser never ends up decoding a heavy film in software. The best size,
// bit depth and HDR it passes is the limit; anything beyond is transcoded as before. HDR counts only where the
// screen shows HDR, or the browser tone-maps it itself (Chromium on a computer, Safari), as in Jellyfin's web app.
import { browserCan, type BrowserCan } from './player-api.ts';

export type CodecLimit = { height: number; bits: 8 | 10; hdr: boolean };
type Probe = CodecLimit & { codec: string };

const HDR = { transferFunction: 'pq', colorGamut: 'rec2020', hdrMetadataType: 'smpteSt2086' } as const;
// Best first: the first a browser passes is its limit.
const PROBES: Record<'hevc' | 'av1' | 'vp9', Probe[]> = {
	hevc: [
		{ codec: 'hvc1.2.4.L153.90', height: 2160, bits: 10, hdr: true },
		{ codec: 'hvc1.2.4.L153.90', height: 2160, bits: 10, hdr: false },
		{ codec: 'hvc1.1.6.L153.90', height: 2160, bits: 8, hdr: false },
		{ codec: 'hvc1.2.4.L120.90', height: 1080, bits: 10, hdr: false },
		{ codec: 'hvc1.1.6.L120.90', height: 1080, bits: 8, hdr: false }
	],
	av1: [
		{ codec: 'av01.0.12M.10', height: 2160, bits: 10, hdr: true },
		{ codec: 'av01.0.12M.10', height: 2160, bits: 10, hdr: false },
		{ codec: 'av01.0.12M.08', height: 2160, bits: 8, hdr: false },
		{ codec: 'av01.0.08M.10', height: 1080, bits: 10, hdr: false },
		{ codec: 'av01.0.08M.08', height: 1080, bits: 8, hdr: false }
	],
	vp9: [
		{ codec: 'vp09.00.51.08', height: 2160, bits: 8, hdr: false },
		{ codec: 'vp09.00.40.08', height: 1080, bits: 8, hdr: false }
	]
};

type Caps = Pick<MediaCapabilities, 'decodingInfo'>;
type Env = { caps?: Caps | null; mse?: boolean; hdrScreen?: boolean; tonemaps?: boolean };

/** Whether the browser shows HDR on any screen by tone-mapping it itself: Chromium on a computer, and Safari. */
function tonemaps(): boolean {
	if (typeof navigator === 'undefined') return false;
	const ua = navigator as Navigator & { userAgentData?: { brands?: { brand: string }[]; mobile?: boolean } };
	if (ua.userAgentData?.brands?.some((b) => b.brand === 'Chromium')) return !ua.userAgentData.mobile;
	return /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
}

function env(): Env {
	if (typeof window === 'undefined') return {};
	return {
		caps: navigator.mediaCapabilities ?? null,
		mse: 'MediaSource' in window,
		hdrScreen: window.matchMedia?.('(dynamic-range: high)').matches ?? false,
		tonemaps: tonemaps()
	};
}

async function passes(caps: Caps, mse: boolean, kind: 'hevc' | 'av1' | 'vp9', p: Probe): Promise<boolean> {
	const box = kind === 'vp9' ? 'webm' : 'mp4';
	try {
		const r = await caps.decodingInfo({
			type: mse ? 'media-source' : 'file',
			video: { contentType: `video/${box}; codecs="${p.codec}"`, width: Math.round((p.height * 16) / 9), height: p.height, bitrate: p.height >= 2160 ? 40e6 : 12e6, framerate: 24, ...(p.hdr ? HDR : {}) }
		});
		return r.supported && r.smooth && r.powerEfficient;
	} catch {
		return false;
	}
}

/** What this browser plays: the sure H.264/audio answer, plus HEVC, AV1 and VP9 with their limits. */
export async function probeCaps(e: Env = env(), base: BrowserCan = browserCan()): Promise<BrowserCan> {
	const limits: Record<string, CodecLimit> = {};
	if (e.caps) {
		const showsHdr = !!(e.hdrScreen || e.tonemaps);
		for (const kind of ['hevc', 'av1', 'vp9'] as const) {
			for (const p of PROBES[kind]) {
				if (p.hdr && !showsHdr) continue;
				if (await passes(e.caps, e.mse ?? false, kind, p)) {
					limits[kind] = { height: p.height, bits: p.bits, hdr: p.hdr };
					break;
				}
			}
		}
	}
	const video = [...base.video, ...Object.keys(limits)];
	return Object.keys(limits).length ? { ...base, video, limits } : base;
}

let asked: Promise<BrowserCan> | null = null;

/** What this browser plays, asked once per page. */
export function browserCaps(): Promise<BrowserCan> {
	asked ??= probeCaps();
	return asked;
}

/** Whether a browser answer takes anything beyond H.264 (so a failure can fall back to the plain stream). */
export const beyondH264 = (c: BrowserCan) => !!c.limits && Object.keys(c.limits).length > 0;
