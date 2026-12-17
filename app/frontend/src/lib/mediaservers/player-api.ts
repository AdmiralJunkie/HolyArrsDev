// HolyArrsDev: the built-in player's calls (mediaservers/player.go on the server).
import { api, ApiError } from '#lib/core/api.ts';
import { t } from '#lib/core/i18n/i18n.svelte.ts';

/** A show's episode on the server: last is the last number a file holding several episodes covers (else episode). */
export type Episode = { season: number; episode: number; last: number; name: string; resume_ticks: number; runtime_ticks: number; played: boolean };
/** Which episode of a show to play; none plays my next one. */
export type EpisodePick = { season: number; episode: number };
/**
 * method: direct plays the file as it is (url is the file), transcode plays HLS (url is the master playlist). A show's
 * play names its episode and the one after it (next: null after the last).
 */
export type Started = { play: string; url: string; method: 'direct' | 'transcode'; server: number; title: string; runtime_ticks: number; start_ticks: number; episode?: Episode; next?: Episode | null; tracks?: Tracks };
/** HolyArrsDev: an audio or subtitle track of a play (index: the server's stream index; text: subtitles the player draws). */
export type Track = { index: number; language?: string; title: string; name?: string; profile?: string; codec?: string; channels?: number; default?: boolean; forced?: boolean; hearing_impaired?: boolean; text?: boolean; external?: boolean };
/** A play's tracks and the ones playing (-1: none); burned: the subtitles are in the picture; max_bitrate 0: played as it is;
 *  reasons: why Jellyfin converts it (its TranscodeReasons). */
export type Tracks = { audio: Track[]; subtitles: Track[]; audio_index: number; subtitle_index: number; burned: boolean; video: string; source_bitrate: number; max_bitrate: number; remux?: boolean; reasons?: string[] };
/** A track the episode before played, for the next one's (rel: its place among its kind). */
export type LikeTrack = { codec: string; title: string; language: string; rel: number };
export type Like = { audio?: LikeTrack; subtitle?: LikeTrack; subtitle_off?: boolean };
/** How to start: the tracks (subtitle -1: none), the most the stream may use in bits a second, Quality Original. */
export type StartTracks = { audio?: number; subtitle?: number; maxBitrate?: number; original?: boolean; like?: Like };
/** One part of an episode, in ticks; end_ticks 0 runs to the end of the file. */
export type SkipPart = { start_ticks: number; end_ticks: number };
/** Where a play's intro, recap and end credits are (null: not known), and who said so ('': nobody); problem: TheIntroDB
 *  was asked and failed (down, or its key refused). */
export type SkipTimes = { source: '' | 'jellyfin' | 'theintrodb'; intro: SkipPart | null; recap: SkipPart | null; credits: SkipPart | null; problem?: '' | 'unreachable' | 'refused' };
/** What this browser plays as it is, for Jellyfin to decide on direct play. */
export type BrowserCan = { video: string[]; audio: string[]; limits?: Record<string, { height: number; bits: number; hdr: boolean }> };
/** resume_ticks: where I stopped this movie last, by Jellyfin (0 when not started or watched). 10,000,000 ticks are a second. */
export type Playable = { playable: boolean; reason?: string; resume_ticks?: number; runtime_ticks?: number; servers?: PlayServer[]; server?: number; episode?: Episode; episodes?: Episode[] };
/** A server I can play a title from: connected, keeping my sign-in, and having it; with my resume point there (a show's: in the episode Play plays there). */
export type PlayServer = { id: number; kind: string; name: string; resume_ticks: number; runtime_ticks: number; episode?: Episode };
export type ProgressEvent = 'timeupdate' | 'pause' | 'unpause';

export const TICKS = 10_000_000;

/** Whether I can play a Library title here (a movie or show a connected Jellyfin server has, with my sign-in kept); a show's episode, else my next one. */
export const canPlay = (titleId: number, ep?: EpisodePick) => api.get<Playable>(`/player/titles/${titleId}${ep ? `?season=${ep.season}&episode=${ep.episode}` : ''}`);

/**
 * Starts a movie at startTicks (0 is the beginning). With can, Jellyfin plays the file as it is when this browser
 * can; transcode asks for the HLS stream anyway (after the browser failed on the file).
 */
export const startPlay = (titleId: number, startTicks = 0, opts: { can?: BrowserCan; transcode?: boolean; server?: number; episode?: EpisodePick } & StartTracks = {}) =>
	api.post<Started>(`/player/titles/${titleId}/start`, {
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

/** An episode's short name: S1 E3, or S1 E1–2 for a file holding both. */
export function epCode(e: Pick<Episode, 'season' | 'episode'> & { last?: number }): string {
	return (e.last ?? e.episode) > e.episode ? t('mediaservers.player.epCodeTwo', { season: e.season, episode: e.episode, last: e.last ?? e.episode }) : t('mediaservers.player.epCode', { season: e.season, episode: e.episode });
}

/** An episode's line under the show's name: S1 E3 · In Perpetuity. */
export function epLine(e: Episode): string {
	return e.name ? t('mediaservers.player.epLine', { ep: epCode(e), name: e.name }) : epCode(e);
}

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
export function reportProgress(play: string, ticks: number, paused: boolean, event: ProgressEvent, subtitle?: number): Promise<void> {
	return api.post<void>(`/player/plays/${play}/progress`, { position_ticks: Math.max(0, Math.round(ticks)), paused, event, ...(subtitle !== undefined ? { subtitle_index: subtitle } : {}) }).catch(() => {});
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

/** HolyArrsDev: a play's skip times (Jellyfin's media segments, else TheIntroDB); asked once it has started. */
export const skipTimes = (play: string) => api.get<SkipTimes>(`/player/plays/${play}/skip`);

/** HolyArrsDev: every episode of a show on a server (the one a play is on), with my resume point and watched mark. */
export const episodeList = (titleId: number, server?: number) =>
	api.get<Playable>(`/player/titles/${titleId}?episodes=1${server ? `&server=${server}` : ''}`).then((p) => p.episodes ?? []);
