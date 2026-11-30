// HolyArrsDev: the built-in player's calls (mediaservers/player.go on the server).
import { api, ApiError } from '#lib/core/api.ts';
import { t } from '#lib/core/i18n/i18n.svelte.ts';

/** method: direct plays the file as it is (url is the file), transcode plays HLS (url is the master playlist). */
export type Started = { play: string; url: string; method: 'direct' | 'transcode'; server: number; title: string; runtime_ticks: number; start_ticks: number };
/** What this browser plays as it is, for Jellyfin to decide on direct play. */
export type BrowserCan = { video: string[]; audio: string[] };
/** resume_ticks: where I stopped this movie last, by Jellyfin (0 when not started or watched). 10,000,000 ticks are a second. */
export type Playable = { playable: boolean; reason?: string; resume_ticks?: number; runtime_ticks?: number; servers?: PlayServer[]; server?: number };
/** A server I can play a title from: connected, keeping my sign-in, and having it; with my resume point there. */
export type PlayServer = { id: number; kind: string; name: string; resume_ticks: number; runtime_ticks: number };
export type ProgressEvent = 'timeupdate' | 'pause' | 'unpause';

export const TICKS = 10_000_000;

/** Whether I can play a Library title here (a movie a connected Jellyfin server has, with my sign-in kept). */
export const canPlay = (titleId: number) => api.get<Playable>(`/player/titles/${titleId}`);

/**
 * Starts a movie at startTicks (0 is the beginning). With can, Jellyfin plays the file as it is when this browser
 * can; transcode asks for the HLS stream anyway (after the browser failed on the file).
 */
export const startPlay = (titleId: number, startTicks = 0, opts: { can?: BrowserCan; transcode?: boolean; server?: number } = {}) =>
	api.post<Started>(`/player/titles/${titleId}/start`, {
		start_ticks: Math.max(0, Math.round(startTicks)),
		...(opts.can ? { can: opts.can } : {}),
		...(opts.transcode ? { transcode: true } : {}),
		...(opts.server ? { server: opts.server } : {})
	});

// What each codec is called to Jellyfin, and how the browser is asked about it in an MP4 file.
const VIDEO: [string, string][] = [['h264', 'video/mp4; codecs="avc1.640028"']];
const AUDIO: [string, string][] = [
	['aac', 'audio/mp4; codecs="mp4a.40.2"'],
	['mp3', 'audio/mp4; codecs="mp4a.6B"'],
	['opus', 'audio/mp4; codecs="opus"'],
	['flac', 'audio/mp4; codecs="flac"'],
	['ac3', 'audio/mp4; codecs="ac-3"'],
	['eac3', 'audio/mp4; codecs="ec-3"']
];

/**
 * What this browser plays as it is. Only a sure "probably" counts: a browser that can't decode a film's audio
 * may still play its picture with no sound and no error, so a "maybe" would be a silent film.
 */
export function browserCan(v: Pick<HTMLVideoElement, 'canPlayType'> | null = typeof document === 'undefined' ? null : document.createElement('video')): BrowserCan {
	const sure = ([, type]: [string, string]) => v?.canPlayType(type) === 'probably';
	return { video: VIDEO.filter(sure).map(([c]) => c), audio: AUDIO.filter(sure).map(([c]) => c) };
}

/** Tells Jellyfin where I am in a play, so the dashboard shows it and the resume point keeps. Best effort. */
export function reportProgress(play: string, ticks: number, paused: boolean, event: ProgressEvent): Promise<void> {
	return api.post<void>(`/player/plays/${play}/progress`, { position_ticks: Math.max(0, Math.round(ticks)), paused, event }).catch(() => {});
}

/** Ends a play at ticks so Jellyfin keeps the resume point and stops transcoding; also sent as the page goes, so it may outlive it. */
export function stopPlay(play: string, ticks?: number): Promise<void> {
	const body = ticks === undefined || !Number.isFinite(ticks) ? undefined : { position_ticks: Math.max(0, Math.round(ticks)) };
	return api.request<void>(`/player/plays/${play}/stop`, { method: 'POST', body, keepalive: true }).catch(() => {});
}

/** Whether to ask about resuming: past the first minute and before the last 5%, as Jellyfin counts a movie watched. */
export function offerResume(p: Playable): boolean {
	const at = p.resume_ticks ?? 0;
	const all = p.runtime_ticks ?? 0;
	return at >= 60 * TICKS && (all <= 0 || at < all * 0.95);
}

/** A position as h:mm:ss, or m:ss under an hour. */
export function clock(ticks: number): string {
	const s = Math.max(0, Math.floor(ticks / TICKS));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const ss = String(s % 60).padStart(2, '0');
	return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Why a movie did not start, in words, from the server's reason. */
export function whyNot(e: unknown): string {
	const reason = e instanceof ApiError ? String(e.body.reason ?? '') : '';
	switch (reason) {
		case 'sign_in':
			return t('mediaservers.player.whySignIn');
		case 'not_found':
			return t('mediaservers.player.whyNotFound');
		case 'no_server':
			return t('mediaservers.player.whyNoServer');
		case 'kind':
			return t('mediaservers.player.whyKind');
		case 'busy':
			return t('mediaservers.player.whyBusy');
		default:
			return t('mediaservers.player.whyServer');
	}
}
