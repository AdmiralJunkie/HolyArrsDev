// Playing through HolyArrs's player routes, the same ones the web app's player
// uses: HolyArrs asks the media server (Jellyfin) for the film with my own
// sign-in, then relays the file or the HLS stream to the TV.
import { tvCaps, type TvCaps } from './tvcaps.ts';
import { get, post, request } from './api.ts';
import { TICKS } from './format.ts';

export type Episode = { season: number; episode: number; last: number; name: string; resume_ticks: number; runtime_ticks: number; played: boolean };
export type EpisodePick = { season: number; episode: number };
export type PlayServer = { id: number; kind: string; name: string; resume_ticks: number; runtime_ticks: number; episode?: Episode };
export type Playable = {
	playable: boolean;
	reason?: string;
	resume_ticks?: number;
	runtime_ticks?: number;
	servers?: PlayServer[];
	server?: number;
	episode?: Episode;
	episodes?: Episode[];
};
export type Started = {
	play: string;
	url: string;
	method: 'direct' | 'transcode';
	server: number;
	title: string;
	runtime_ticks: number;
	start_ticks: number;
	episode?: Episode;
	next?: Episode | null;
	tracks?: Tracks;
};
/** An audio or subtitle track of a play (index: the server's stream index; text: subtitles the player draws). */
export type Track = { index: number; language?: string; title: string; name?: string; profile?: string; codec?: string; channels?: number; default?: boolean; forced?: boolean; hearing_impaired?: boolean; text?: boolean; external?: boolean };
/** A play's tracks and the ones playing (-1: none); burned: the subtitles are in the picture; max_bitrate 0: played as it is;
 *  reasons: why Jellyfin converts it (its TranscodeReasons). */
export type Tracks = { audio: Track[]; subtitles: Track[]; audio_index: number; subtitle_index: number; burned: boolean; video: string; source_bitrate: number; max_bitrate: number; remux?: boolean; reasons?: string[] };
/** A track the episode before played, for the next one's (rel: its place among its kind). */
export type LikeTrack = { codec: string; title: string; language: string; rel: number };
export type Like = { audio?: LikeTrack; subtitle?: LikeTrack; subtitle_off?: boolean };
/** How to start: the tracks (subtitle -1: none), the most the stream may use in bits a second, Quality Original. */
export type StartTracks = { audio?: number; subtitle?: number; maxBitrate?: number; original?: boolean; like?: Like };
export type SkipPart = { start_ticks: number; end_ticks: number };
/** Where a play's intro, recap and end credits are (null: not known), and who said so ('': nobody); problem: TheIntroDB
 *  didn't answer ('unreachable') or refused the key ('refused'), and Jellyfin had no markers. */
export type SkipTimes = { source: string; intro: SkipPart | null; recap: SkipPart | null; credits: SkipPart | null; problem?: '' | 'unreachable' | 'refused' };
/** What the TV plays; dv: what it shows of Dolby Vision (itself, or the HDR10 or HLG layer under it). */
export type Can = { video: string[]; audio: string[]; limits?: Record<string, { height: number; bits: number; hdr: boolean }>; dv?: 'full' | 'fallback' };

/** Whether I can play a title here, and where I stopped; for a show, its next episode or the one asked for. */
export const canPlay = (titleId: number, ep?: EpisodePick) => get<Playable>(`/player/titles/${titleId}${ep ? `?season=${ep.season}&episode=${ep.episode}` : ''}`);

/** Every episode of a show on the server Play uses, with where I stopped in each. */
export const episodesOf = (titleId: number, server?: number) =>
	get<Playable>(`/player/titles/${titleId}?episodes=1${server ? `&server=${server}` : ''}`).then((p) => p.episodes || []);

export const startPlay = (titleId: number, startTicks: number, opts: { can?: Can; transcode?: boolean; server?: number; episode?: EpisodePick } & StartTracks) =>
	post<Started>(`/player/titles/${titleId}/start`, {
		start_ticks: Math.max(0, Math.round(startTicks)),
		...(opts.can ? { can: opts.can } : {}),
		...(opts.transcode ? { transcode: true } : {}),
		...(opts.server ? { server: opts.server } : {}),
		...(opts.episode ? { season: opts.episode.season, episode: opts.episode.episode } : {}),
		...(opts.audio !== undefined ? { audio: opts.audio } : {}),
		...(opts.subtitle !== undefined ? { subtitle: opts.subtitle } : {}),
		...(opts.maxBitrate ? { max_bitrate: Math.round(opts.maxBitrate) } : {}),
		...(opts.original ? { original: true } : {}),
		...(opts.like ? { like: opts.like } : {})
	});

/** Tells the server where I am, so Jellyfin keeps the resume point. Best effort. */
export function reportProgress(play: string, seconds: number, paused: boolean, event: 'timeupdate' | 'pause' | 'unpause', subtitle?: number): void {
	post(`/player/plays/${play}/progress`, { position_ticks: Math.max(0, Math.round(seconds * TICKS)), paused, event, ...(subtitle !== undefined ? { subtitle_index: subtitle } : {}) }).catch(() => {});
}

/** Ends a play where I stopped, so Jellyfin keeps the point and stops converting. */
export function stopPlay(play: string, seconds?: number): Promise<void> {
	const body = seconds === undefined || !isFinite(seconds) ? {} : { position_ticks: Math.max(0, Math.round(seconds * TICKS)) };
	return request<void>('POST', `/player/plays/${play}/stop`, body, { keepalive: true }).catch(() => {});
}

export const skipTimes = (play: string) => get<SkipTimes>(`/player/plays/${play}/skip`);

/** Whether to offer Resume: past the first minute and before the last 5%, as Jellyfin counts it watched. */
export function offerResume(resumeTicks: number, runtimeTicks: number): boolean {
	return resumeTicks >= 60 * TICKS && (runtimeTicks <= 0 || resumeTicks < runtimeTicks * 0.95);
}

/** Why a title can't play, in words. */
export function whyNot(reason: string | undefined): string {
	switch (reason) {
		case 'sign_in':
			return 'Sign in to Jellyfin for playing in HolyArrs first: My account, Linked sign-ins, tick "Keep me signed in to play here".';
		case 'no_server':
			return 'No Jellyfin server is connected to HolyArrs.';
		case 'not_found':
			return "The media server doesn't have this yet.";
		case 'server':
			return "The media server didn't answer. Try again in a moment.";
		default:
			return "This can't play here.";
	}
}

// What the TV plays as it is. Only a sure "probably" counts for MP4 types:
// a "maybe" can turn out to be a picture with no sound.
const VIDEO: [string, string][] = [['h264', 'video/mp4; codecs="avc1.640028"']];
const AUDIO: [string, string][] = [
	['aac', 'audio/mp4; codecs="mp4a.40.2"'],
	['mp3', 'audio/mp4; codecs="mp4a.6B"'],
	['opus', 'audio/mp4; codecs="opus"'],
	['flac', 'audio/mp4; codecs="flac"'],
	['ac3', 'audio/mp4; codecs="ac-3"'],
	['eac3', 'audio/mp4; codecs="ec-3"']
];

/** The plain answer: what canPlayType is sure of (H.264 and the audio kinds). */
export function plainCan(v: Pick<HTMLVideoElement, 'canPlayType'> = document.createElement('video')): Can {
	const sure = (pair: [string, string]) => v.canPlayType(pair[1]) === 'probably';
	return { video: VIDEO.filter(sure).map((p) => p[0]), audio: AUDIO.filter(sure).map((p) => p[0]) };
}

type Probe = { codec: string; height: number; bits: number; hdr: boolean };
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
		{ codec: 'av01.0.08M.08', height: 1080, bits: 8, hdr: false }
	],
	vp9: [
		{ codec: 'vp09.00.51.08', height: 2160, bits: 8, hdr: false },
		{ codec: 'vp09.00.40.08', height: 1080, bits: 8, hdr: false }
	]
};
const HDR = { transferFunction: 'pq', colorGamut: 'rec2020', hdrMetadataType: 'smpteSt2086' };

/** Whether this is an LG TV (webOS). Its screen shows HDR whatever Chromium 79 can report. */
export const onWebOS = typeof navigator !== 'undefined' && /Web0S|webOS/i.test(navigator.userAgent);

/** What an LG TV taking HDR shows of Dolby Vision: itself when the TV says so, else the layer under it. */
export function dvOf(hdrTaken: boolean, caps: TvCaps): Can['dv'] {
	if (!hdrTaken) return undefined;
	return caps.dv ? 'full' : 'fallback';
}

/** Whether a stream plays in the TV's own player rather than hls.js: always on webOS (as Jellyfin's LG app does,
 *  and the way to its Dolby Vision), else where the browser plays HLS itself. */
export function nativeHls(v: Pick<HTMLVideoElement, 'canPlayType'>, hlsJsAfterFail: boolean): boolean {
	if (hlsJsAfterFail) return false;
	return onWebOS || v.canPlayType('application/vnd.apple.mpegurl') !== '';
}

/**
 * What the TV plays beyond H.264 (HEVC, AV1, VP9), asked of mediaCapabilities:
 * a codec counts only when decoded smoothly and in hardware. HDR counts on
 * webOS (an HDR TV) or where the screen reports HDR. Any failure falls back
 * to the plain answer in the player.
 */
export async function tvCan(): Promise<Can> {
	const base = plainCan();
	const probe = (navigator as Navigator & { mediaCapabilities?: MediaCapabilities }).mediaCapabilities;
	if (!probe || !probe.decodingInfo) return base;
	const mse = 'MediaSource' in window;
	const caps = onWebOS ? await tvCaps() : { hdr: null, dv: null };
	const hdrScreen = onWebOS ? caps.hdr !== false : !!(window.matchMedia && window.matchMedia('(dynamic-range: high)').matches);
	const limits: Record<string, { height: number; bits: number; hdr: boolean }> = {};
	for (const kind of ['hevc', 'av1', 'vp9'] as const) {
		for (const p of PROBES[kind]) {
			if (p.hdr && !hdrScreen) continue;
			const box = kind === 'vp9' ? 'webm' : 'mp4';
			try {
				const video: Record<string, unknown> = {
					contentType: `video/${box}; codecs="${p.codec}"`,
					width: Math.round((p.height * 16) / 9),
					height: p.height,
					bitrate: p.height >= 2160 ? 40e6 : 12e6,
					framerate: 24
				};
				if (p.hdr) Object.assign(video, HDR);
				const r = await probe.decodingInfo({ type: mse ? 'media-source' : 'file', video } as unknown as MediaDecodingConfiguration);
				if (r.supported && r.smooth && r.powerEfficient) {
					limits[kind] = { height: p.height, bits: p.bits, hdr: p.hdr };
					break;
				}
			} catch {
				// this probe isn't understood here: try the next, smaller one
			}
		}
	}
	const extra = Object.keys(limits);
	if (!extra.length) return base;
	const dv = onWebOS ? dvOf(!!(limits.hevc && limits.hevc.hdr), caps) : undefined;
	return { video: base.video.concat(extra), audio: base.audio, limits, ...(dv ? { dv } : {}) };
}
