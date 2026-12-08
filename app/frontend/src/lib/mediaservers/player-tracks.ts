// HolyArrsDev: the Settings panel's words and rules (step 4; designs S1 to S5). Tracks come from the play's start
// answer (Jellyfin picks them from my Jellyfin profile); text subtitles are WebVTT the player draws, so they switch
// without a restart; another audio track, picture subtitles and another quality restart the play where it is.
import { t, appLanguage } from '#lib/core/i18n/i18n.svelte.ts';
import { to } from '#lib/core/paths.ts';
import type { BrowserCan, Like, StartTracks, Track, Tracks } from './player-api.ts';

/** Quality: Auto (the file as it is when it fits the connection), Original (as it is, whatever its rate) or Mbps. */
export type Quality = 'auto' | 'original' | number;
export const QUALITIES: Quality[] = ['auto', 'original', 40, 20, 10, 4, 1.5];
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
export type SettingsTab = 'subs' | 'audio' | 'quality' | 'speed';

/** One subtitle line on screen, in seconds of the video. */
export type Cue = { start: number; end: number; text: string };

const stamp = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/;
function seconds(s: string): number | null {
	const m = stamp.exec(s.trim());
	if (!m) return null;
	return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
}

/** The cues of a WebVTT file, their text without markup (the fixed look: plain white lines). */
export function parseVtt(vtt: string): Cue[] {
	const out: Cue[] = [];
	for (const block of vtt.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
		const lines = block.split('\n');
		const at = lines.findIndex((l) => l.includes('-->'));
		if (at < 0) continue;
		const [a, b] = lines[at].split('-->');
		const start = seconds(a);
		const end = seconds((b ?? '').trim().split(/\s+/)[0] ?? '');
		const text = lines
			.slice(at + 1)
			.map((l) => l.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim())
			.filter(Boolean)
			.join('\n');
		if (start !== null && end !== null && end > start && text) out.push({ start, end, text });
	}
	return out.sort((x, y) => x.start - y.start);
}

/** The lines showing at a time (several cues may overlap). */
export function cueAt(cues: Cue[], time: number): string {
	return cues
		.filter((c) => c.start <= time && time < c.end)
		.map((c) => c.text)
		.join('\n');
}

const CODECS: Record<string, string> = { aac: 'AAC', ac3: 'AC3', eac3: 'EAC3', dts: 'DTS', truehd: 'TrueHD', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', pcm_s16le: 'PCM', pcm_s24le: 'PCM', subrip: 'SRT', srt: 'SRT', ass: 'ASS', ssa: 'SSA', webvtt: 'WebVTT', vtt: 'WebVTT', mov_text: 'MP4', pgssub: 'PGS', pgs: 'PGS', dvdsub: 'VobSub', dvbsub: 'DVB' };
const codecName = (c?: string) => (c ? (CODECS[c] ?? c.toUpperCase()) : '');

/** A language code as a name in the app's language (Japanese for jpn); '' when it has none. */
export function languageName(code?: string): string {
	if (!code || code === 'und') return '';
	try {
		return new Intl.DisplayNames([appLanguage()], { type: 'language' }).of(code) ?? code;
	} catch {
		return code;
	}
}

/** A track's name: its language (else the server's name for it), with Forced or SDH. */
export function trackName(tr: Track): string {
	const name = languageName(tr.language) || tr.title || t('mediaservers.player.trackN', { n: tr.index });
	if (tr.forced) return t('mediaservers.player.trackForced', { name });
	if (tr.hearing_impaired) return t('mediaservers.player.trackSdh', { name });
	return name;
}

/** An audio track's line under its name: 5.1 · EAC3. */
export function audioLine(tr: Track): string {
	const ch = tr.channels ?? 0;
	const layout = ch === 1 ? t('mediaservers.player.mono') : ch === 2 ? t('mediaservers.player.stereo') : ch >= 6 ? `${ch - 1}.1` : ch ? String(ch) : '';
	return [layout, codecName(tr.codec)].filter(Boolean).join(' · ');
}

/** A subtitle track's line: SRT, or PGS · picture subtitles restart the video. */
export function subtitleLine(tr: Track): string {
	return [codecName(tr.codec), tr.external ? t('mediaservers.player.subsFile') : '', tr.text ? '' : t('mediaservers.player.subsPicture')].filter(Boolean).join(' · ');
}

/** A quality's name: Auto, Original, 20 Mbps. */
export function qualityName(q: Quality): string {
	return q === 'auto' ? t('mediaservers.player.qualityAuto') : q === 'original' ? t('mediaservers.player.qualityOriginal') : t('mediaservers.player.mbps', { n: q });
}

/** Whether a quality asks more than the measured connection gives (shown greyed, still allowed). */
export function tooFast(q: Quality, mbps: number | null): boolean {
	return typeof q === 'number' && mbps !== null && q > mbps;
}

/** How to start with these choices: Auto plays the file as it is when it fits the connection (else a transcode at
 *  up to 80% of it), Original as it is whatever its rate, a rate always streams at it (the picture still copied as
 *  it is when the browser plays it and it fits: a remux). */
export function startTracks(q: Quality, mbps: number | null, can: BrowserCan, pick: { audio?: number; subtitle?: number }, like?: Like): StartTracks & { can?: BrowserCan; transcode?: boolean } {
	const base = { ...pick, ...(like ? { like } : {}) };
	if (typeof q === 'number') return { ...base, can, transcode: true, maxBitrate: q * 1e6 };
	if (q === 'original') return { ...base, can, original: true };
	return { ...base, can, ...(mbps ? { maxBitrate: mbps * 0.8 * 1e6 } : {}) };
}

/** The tracks playing, described for the next episode to start with the ones most like them. */
export function likeOf(tracks: Tracks | null, audio: number, subtitle: number): Like | undefined {
	if (!tracks) return undefined;
	const like: Like = {};
	const describe = (list: Track[], index: number) => {
		const rel = list.findIndex((tr) => tr.index === index);
		const tr = list[rel];
		return tr ? { codec: tr.codec ?? '', title: tr.title, language: tr.language ?? '', rel } : undefined;
	};
	like.audio = describe(tracks.audio, audio);
	if (subtitle < 0) like.subtitle_off = true;
	else like.subtitle = describe(tracks.subtitles, subtitle);
	return like;
}

/** A play's text subtitle track's address, beside its stream's. */
export function subtitleUrl(streamUrl: string, index: number): string {
	return streamUrl.replace(/\/(master\.m3u8|file)$/, `/subtitles/${index}`);
}

// The connection's speed, measured once in a while (a fresh player within half an hour uses the last one).
let measured: { mbps: number; at: number } | null = null;
const KEEP = 30 * 60_000;

/** How fast HolyArrs reaches this browser, in Mbps: a small download, then a bigger one when that was quick; null
 *  when it couldn't be timed (or took over 4 seconds). */
export async function measureMbps(fetchFn: typeof fetch = fetch, now: () => number = () => performance.now()): Promise<number | null> {
	if (measured && Date.now() - measured.at < KEEP) return measured.mbps;
	const stop = new AbortController();
	const timer = setTimeout(() => stop.abort(), 4000);
	const time = async (kb: number) => {
		const from = now();
		const res = await fetchFn(to(`/api/v1/player/speed?kb=${kb}`), { credentials: 'same-origin', cache: 'no-store', signal: stop.signal });
		if (!res.ok) throw new Error(String(res.status));
		const bytes = (await res.arrayBuffer()).byteLength;
		return (bytes * 8) / Math.max(1, now() - from) / 1000;
	};
	try {
		let mbps = await time(256);
		if (mbps > 4) mbps = await time(mbps > 40 ? 8192 : 2048);
		measured = { mbps: Math.round(mbps * 10) / 10, at: Date.now() };
		return measured.mbps;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

/** Forgets the measured speed (tests). */
export function forgetSpeed() {
	measured = null;
}
