// The player's stream notices, as the web player's (player-notices.ts, design W4): what plays and why (the file as
// it is, a remux, or Jellyfin converting it, by the reasons Jellyfin gives with the stream), and whether the Skip
// buttons can show (TheIntroDB down, or its key refused). Warnings toast once and put an amber dot on Settings; the
// Info tab lists every notice. Words only: the checks are the server's (Tracks.reasons, SkipTimes.problem).
//
// The TV's words say "this TV" where the web's say "this browser", and leave out the web's Edge on Windows hint.
import type { SkipTimes, Tracks } from '../lib/playback.ts';
import type { Quality } from './tracks.ts';

export type NoticeKind = 'warn' | 'ok' | 'info';
/** One notice. key names it with its cause (a toast shows once per key); facts are label and value rows. */
export type Notice = { id: 'skip' | 'stream'; key: string; kind: NoticeKind; title: string; body: string; facts: [string, string][]; retry?: boolean; toast?: [string, string] };

export type NoticeInput = { method: 'direct' | 'transcode'; tracks: Tracks | null; skip: SkipTimes | null; quality: Quality; movie: boolean };

// Jellyfin's reasons, by what they are about. Picture reasons mean the picture is converted.
const PICTURE = ['VideoCodecNotSupported', 'VideoCodecTagNotSupported', 'VideoProfileNotSupported', 'VideoLevelNotSupported', 'VideoResolutionNotSupported', 'VideoBitDepthNotSupported', 'VideoFramerateNotSupported', 'VideoRotationNotSupported', 'RefFramesNotSupported', 'AnamorphicVideoNotSupported', 'InterlacedVideoNotSupported', 'UnknownVideoStreamInfo'];
const RATE = ['ContainerBitrateExceedsLimit', 'VideoBitrateNotSupported'];
const isPicture = (r: string) => PICTURE.indexOf(r) >= 0 || r === 'VideoRangeTypeNotSupported';

/** A reason in plain words (the reason itself when it isn't one the player knows). */
export function reasonWords(r: string, codec: string): string {
	const c = codec || '?';
	if (r === 'VideoCodecNotSupported' || r === 'VideoCodecTagNotSupported') return `This TV can't play ${c}`;
	if (r === 'VideoRangeTypeNotSupported') return "This TV can't show the file's HDR";
	if (PICTURE.indexOf(r) >= 0) return `This TV can't play this kind of ${c}`;
	if (RATE.indexOf(r) >= 0) return 'Above the quality picked, or the connection';
	if (r === 'SubtitleCodecNotSupported') return 'Picture subtitles drawn into the picture';
	if (r.indexOf('Audio') === 0) return "This TV can't play the sound as it is";
	if (r === 'ContainerNotSupported') return "This TV can't open the file type";
	return r;
}

const mbps = (bits: number) => `${Math.round(bits / 1e5) / 10} Mbps`;
const unique = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) === i);

function stream(i: NoticeInput): Notice | null {
	const tr = i.tracks;
	if (!tr) return null;
	const video = tr.video || '';
	const codec = video.split(' · ')[1] || '';
	const reasons = tr.reasons || [];
	const file: [string, string] = ['File', [video, tr.source_bitrate ? mbps(tr.source_bitrate) : ''].filter(Boolean).join(' · ')];
	const why: [string, string][] = reasons.length ? [['Why', unique(reasons.map((r) => reasonWords(r, codec))).join('; ')]] : [];
	if (i.method === 'direct') return { id: 'stream', key: 'stream:direct', kind: 'ok', title: 'Playing the file directly', body: 'This TV plays the file exactly as it is. Nothing is converted.', facts: [file] };
	if (tr.remux) return { id: 'stream', key: 'stream:remux', kind: 'ok', title: 'Playing the picture as it is', body: "Jellyfin repackages the file for this TV (a remux). The picture isn't converted.", facts: [file].concat(why) };
	const playing: [string, string] = ['Playing', `H.264 · up to ${mbps(tr.max_bitrate)}`];
	// A quality I picked, or subtitles drawn into the picture, are my own choices: told, not warned about.
	const mine = (i.quality !== 'auto' && i.quality !== 'original') || (tr.burned && !reasons.some(isPicture));
	if (mine) {
		const burned = tr.burned && (i.quality === 'auto' || i.quality === 'original');
		return burned
			? { id: 'stream', key: 'stream:mine', kind: 'info', title: 'Subtitles drawn into the picture', body: "These subtitles are pictures, so Jellyfin draws them into the video and converts it. Text subtitles don't need this.", facts: [file, playing] }
			: { id: 'stream', key: 'stream:mine', kind: 'info', title: 'Playing at the quality picked', body: 'Jellyfin converts the picture to the quality picked in the Quality tab. Auto plays the file as it is when this TV can.', facts: [file, playing] };
	}
	const cause = reasons.filter(isPicture)[0] || reasons[0] || '';
	const short = cause === 'VideoRangeTypeNotSupported' ? "This TV can't show the file's HDR, so Jellyfin is converting it." : `This TV can't play ${codec || '?'}, so Jellyfin is converting it to H.264.`;
	return {
		id: 'stream',
		key: `stream:${cause}`,
		kind: 'warn',
		title: 'Converting the picture',
		body: "This TV can't play the file as it is, so Jellyfin is converting the picture to H.264 as it plays.",
		facts: [file, playing].concat(why),
		toast: ['Converting the picture', short]
	};
}

function skip(i: NoticeInput): Notice | null {
	const k = i.skip;
	if (!k) return null;
	const what = i.movie ? 'this film' : 'this episode';
	if (k.problem === 'unreachable' || k.problem === 'refused') {
		const down = k.problem === 'unreachable';
		return {
			id: 'skip',
			key: `skip:${k.problem}`,
			kind: 'warn',
			title: 'Skip intro, recap and credits unavailable',
			body: down
				? `TheIntroDB isn't answering, and Jellyfin has no markers for ${what}. The player asks again with the next one.`
				: `TheIntroDB refused the saved key, and Jellyfin has no markers for ${what}. The server owner can check the key in Settings › Metadata.`,
			facts: [],
			retry: down,
			toast: ['Skip intro unavailable', down ? "TheIntroDB isn't answering, so there are no skip buttons." : 'TheIntroDB refused the saved key, so there are no skip buttons.']
		};
	}
	if (k.source) return { id: 'skip', key: 'skip:ok', kind: 'ok', title: 'Skip times ready', body: k.source === 'jellyfin' ? "From Jellyfin's markers." : 'From TheIntroDB.', facts: [] };
	return { id: 'skip', key: 'skip:none', kind: 'info', title: 'No skip times', body: `Neither Jellyfin nor TheIntroDB knows where the intro or credits of ${what} are.`, facts: [] };
}

/** A play's notices, warnings first. */
export function noticesOf(i: NoticeInput): Notice[] {
	const all = [skip(i), stream(i)].filter((n): n is Notice => !!n);
	return all.filter((n) => n.kind === 'warn').concat(all.filter((n) => n.kind !== 'warn'));
}

// The warnings already toasted while the app is open: each shows once, not again with every episode. Kept here, not
// in the player screen, because the TV opens a fresh player screen for each film or episode.
const toasted: string[] = [];

/** The warning to toast now, and how many others there are; null when none is new. Marks them toasted. */
export function nextToast(list: Notice[]): { notice: Notice; more: number } | null {
	const warns = list.filter((n) => n.kind === 'warn' && !!n.toast);
	const fresh = warns.filter((n) => toasted.indexOf(n.key) < 0)[0];
	if (!fresh) return null;
	for (const n of warns) if (toasted.indexOf(n.key) < 0) toasted.push(n.key);
	return { notice: fresh, more: warns.length - 1 };
}

/** Tests: forget the toasts shown. */
export const forgetToasts = () => void toasted.splice(0, toasted.length);
