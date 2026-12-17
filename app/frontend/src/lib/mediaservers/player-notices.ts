// HolyArrsDev: the player's stream notices (design W4). What plays and why (the file as it is, a remux, or Jellyfin
// converting it, by the reasons Jellyfin gives with the stream), and whether the Skip buttons can show (TheIntroDB
// down, or its key refused). Warnings show once as a toast and put an amber dot on Settings; the Info tab in
// Playback settings lists every notice. Words only: the checks are the server's (Tracks.reasons, SkipTimes.problem).
import { t } from '#lib/core/i18n/i18n.svelte.ts';
import type { SkipTimes, Tracks } from './player-api.ts';
import type { Quality } from './player-tracks.ts';

export type NoticeKind = 'warn' | 'ok' | 'info';
/** One notice. key names it with its cause (a toast shows once a page per key); facts are label and value rows. */
export type Notice = { id: 'skip' | 'stream'; key: string; kind: NoticeKind; title: string; body: string; facts: [string, string][]; hint?: string; retry?: boolean; toast?: [string, string] };

export type NoticeInput = { method: 'direct' | 'transcode'; tracks: Tracks | null; skip: SkipTimes | null; quality: Quality; movie: boolean; edge: boolean };

// Jellyfin's reasons, by what they are about. Picture reasons mean the picture is converted (player_profiles.go).
const PICTURE = ['VideoCodecNotSupported', 'VideoCodecTagNotSupported', 'VideoProfileNotSupported', 'VideoLevelNotSupported', 'VideoResolutionNotSupported', 'VideoBitDepthNotSupported', 'VideoFramerateNotSupported', 'VideoRotationNotSupported', 'RefFramesNotSupported', 'AnamorphicVideoNotSupported', 'InterlacedVideoNotSupported', 'UnknownVideoStreamInfo'];
const RATE = ['ContainerBitrateExceedsLimit', 'VideoBitrateNotSupported'];

/** A reason in plain words (the reason itself when it isn't one the player knows). */
export function reasonWords(r: string, codec: string): string {
	if (r === 'VideoCodecNotSupported' || r === 'VideoCodecTagNotSupported') return t('mediaservers.player.why.codec', { codec: codec || '?' });
	if (r === 'VideoRangeTypeNotSupported') return t('mediaservers.player.why.hdr');
	if (PICTURE.includes(r)) return t('mediaservers.player.why.picture', { codec: codec || '?' });
	if (RATE.includes(r)) return t('mediaservers.player.why.rate');
	if (r === 'SubtitleCodecNotSupported') return t('mediaservers.player.why.subtitles');
	if (r.startsWith('Audio')) return t('mediaservers.player.why.audio');
	if (r === 'ContainerNotSupported') return t('mediaservers.player.why.container');
	return r;
}

const mbps = (bits: number) => Math.round(bits / 1e5) / 10;

/** Whether this is Edge on Windows (the one browser where Microsoft's HEVC Video Extensions add HEVC). */
export const onEdgeWindows = (ua = typeof navigator === 'undefined' ? '' : navigator.userAgent) => / Edg\//.test(ua) && /Windows/.test(ua);

function stream(i: NoticeInput): Notice | null {
	const tr = i.tracks;
	if (!tr) return null;
	const video = tr.video ?? '';
	const codec = video.split(' · ')[1] ?? '';
	const reasons = tr.reasons ?? [];
	const file: [string, string] = [t('mediaservers.player.factFile'), [video, tr.source_bitrate ? t('mediaservers.player.mbps', { n: mbps(tr.source_bitrate) }) : ''].filter(Boolean).join(' · ')];
	const why: [string, string][] = reasons.length ? [[t('mediaservers.player.factWhy'), [...new Set(reasons.map((r) => reasonWords(r, codec)))].join('; ')]] : [];
	if (i.method === 'direct') return { id: 'stream', key: 'stream:direct', kind: 'ok', title: t('mediaservers.player.info.directTitle'), body: t('mediaservers.player.info.directBody'), facts: [file] };
	if (tr.remux) return { id: 'stream', key: 'stream:remux', kind: 'ok', title: t('mediaservers.player.info.remuxTitle'), body: t('mediaservers.player.info.remuxBody'), facts: [file, ...why] };
	const playing: [string, string] = [t('mediaservers.player.factPlaying'), t('mediaservers.player.info.playingLine', { n: mbps(tr.max_bitrate) })];
	// A quality I picked, or subtitles drawn into the picture, are my own choices: told, not warned about.
	const mine = (i.quality !== 'auto' && i.quality !== 'original') || (tr.burned && !reasons.some((r) => PICTURE.includes(r) || r === 'VideoRangeTypeNotSupported'));
	if (mine) {
		const burned = tr.burned && (i.quality === 'auto' || i.quality === 'original');
		return { id: 'stream', key: 'stream:mine', kind: 'info', title: t(burned ? 'mediaservers.player.info.burnedTitle' : 'mediaservers.player.info.pickedTitle'), body: t(burned ? 'mediaservers.player.info.burnedBody' : 'mediaservers.player.info.pickedBody'), facts: [file, playing] };
	}
	const hevc = /hevc|h\.?265/i.test(codec) && reasons.includes('VideoCodecNotSupported');
	const hint = hevc && i.edge ? t('mediaservers.player.info.edgeHint') : undefined;
	const cause = reasons.find((r) => PICTURE.includes(r) || r === 'VideoRangeTypeNotSupported') ?? reasons[0] ?? '';
	const short = cause === 'VideoRangeTypeNotSupported' ? t('mediaservers.player.toast.hdrBody') : t('mediaservers.player.toast.convertBody', { codec: codec || '?' });
	return { id: 'stream', key: `stream:${cause}`, kind: 'warn', title: t('mediaservers.player.info.convertTitle'), body: t('mediaservers.player.info.convertBody'), facts: [file, playing, ...why], hint, toast: [t('mediaservers.player.info.convertTitle'), short] };
}

function skip(i: NoticeInput): Notice | null {
	const k = i.skip;
	if (!k) return null;
	const what = t(i.movie ? 'mediaservers.player.info.thisFilm' : 'mediaservers.player.info.thisEpisode');
	if (k.problem === 'unreachable' || k.problem === 'refused') {
		const down = k.problem === 'unreachable';
		return {
			id: 'skip',
			key: `skip:${k.problem}`,
			kind: 'warn',
			title: t('mediaservers.player.info.skipTitle'),
			body: t(down ? 'mediaservers.player.info.skipDown' : 'mediaservers.player.info.skipRefused', { what }),
			facts: [],
			retry: down,
			toast: [t('mediaservers.player.toast.skipTitle'), t(down ? 'mediaservers.player.toast.skipDown' : 'mediaservers.player.toast.skipRefused')]
		};
	}
	if (k.source) return { id: 'skip', key: 'skip:ok', kind: 'ok', title: t('mediaservers.player.info.skipReady'), body: t(k.source === 'jellyfin' ? 'mediaservers.player.info.fromJellyfin' : 'mediaservers.player.info.fromIntroDB'), facts: [] };
	return { id: 'skip', key: 'skip:none', kind: 'info', title: t('mediaservers.player.info.skipNone'), body: t('mediaservers.player.info.skipNoneBody', { what }), facts: [] };
}

/** A play's notices, warnings first. */
export function noticesOf(i: NoticeInput): Notice[] {
	const all = [skip(i), stream(i)].filter((n): n is Notice => !!n);
	return [...all.filter((n) => n.kind === 'warn'), ...all.filter((n) => n.kind !== 'warn')];
}

// The warnings already toasted on this page: each shows once, not again with every episode.
const toasted = new Set<string>();

/** The warning to toast now, and how many others there are; null when none is new. Marks it toasted. */
export function nextToast(list: Notice[]): { notice: Notice; more: number } | null {
	const warns = list.filter((n) => n.kind === 'warn' && n.toast);
	const fresh = warns.find((n) => !toasted.has(n.key));
	if (!fresh) return null;
	for (const n of warns) toasted.add(n.key);
	return { notice: fresh, more: warns.length - 1 };
}

/** Tests: forget the toasts shown. */
export const forgetToasts = () => toasted.clear();
