import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { audioLine, cueAt, forgetSpeed, h264Mbps, likeOf, measureMbps, parseVtt, qualities, qualityName, startTracks, subtitleLine, subtitleUrl, tooFast, trackName } from './player-tracks.ts';
import type { Tracks } from './player-api.ts';

const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

const tracks: Tracks = {
	audio: [
		{ index: 1, language: 'jpn', title: 'Japanese 5.1', codec: 'ac3', channels: 6 },
		{ index: 2, language: 'eng', title: 'English 5.1', codec: 'eac3', channels: 6 }
	],
	subtitles: [
		{ index: 3, language: 'eng', title: 'English', codec: 'subrip', text: true },
		{ index: 4, language: 'fre', title: 'French', codec: 'pgssub', forced: true }
	],
	audio_index: 1,
	subtitle_index: 3,
	burned: false,
	video: '1080p · HEVC',
	source_bitrate: 9e6,
	max_bitrate: 0
};

describe('subtitles drawn by the player', () => {
	it('reads WebVTT cues without their markup', () => {
		const cues = parseVtt('WEBVTT\n\nNOTE x\n\n1\n00:00:01.500 --> 00:00:03.000 line:90%\n<i>We should</i> have\nturned back &amp; stayed.\n\n01:00:00.000 --> 01:00:02,25\nLate\n\n00:00:05.000 --> 00:00:04.000\nbackwards\n');
		expect(cues).toEqual([
			{ start: 1.5, end: 3, text: 'We should have\nturned back & stayed.' },
			{ start: 3600, end: 3602.25, text: 'Late' }
		]);
		expect(cueAt(cues, 2)).toBe('We should have\nturned back & stayed.');
		expect(cueAt(cues, 3)).toBe('');
	});

	it('fetches a track beside the stream', () => {
		expect(subtitleUrl('/base/api/v1/player/plays/p1/master.m3u8', 3)).toBe('/base/api/v1/player/plays/p1/subtitles/3');
		expect(subtitleUrl('/api/v1/player/plays/p1/file', 0)).toBe('/api/v1/player/plays/p1/subtitles/0');
	});
});

describe('the panel’s rows', () => {
	it('names tracks by language, with what they are', () => {
		expect(trackName(tracks.audio[1])).toBe('English');
		expect(trackName(tracks.subtitles[1])).toBe('French · Forced');
		expect(trackName({ index: 7, title: '' })).toBe('Track 7');
		expect(audioLine(tracks.audio[0])).toBe('5.1 · AC3');
		expect(audioLine({ index: 1, title: '', channels: 2, codec: 'aac' })).toBe('Stereo · AAC');
		expect(audioLine({ index: 2, title: '', language: 'eng', name: 'Dolby Atmos 7.1 Mix', profile: 'Dolby TrueHD + Dolby Atmos', channels: 8, codec: 'truehd' })).toBe('Dolby Atmos 7.1 Mix · 7.1 · Dolby TrueHD + Dolby Atmos');
		expect(audioLine({ index: 3, title: '', language: 'eng', name: 'English', channels: 2, codec: 'ac3' })).toBe('Stereo · AC3');
		expect(subtitleLine({ index: 4, title: '', language: 'eng', name: 'Forced PGS', codec: 'pgssub', forced: true })).toBe('Forced PGS · PGS · Picture subtitles restart the video');
		expect(subtitleLine(tracks.subtitles[0])).toBe('SRT');
		expect(subtitleLine(tracks.subtitles[1])).toBe('PGS · Picture subtitles restart the video');
	});

	it('greys qualities faster than the connection', () => {
		expect(tooFast(40, 16)).toBe(true);
		expect(tooFast(10, 16)).toBe(false);
		expect(tooFast('original', 1)).toBe(false);
		expect(tooFast(40, null)).toBe(false);
	});
});

describe('starting with the choices', () => {
	const can = { video: ['h264'], audio: ['aac'] };
	it('Auto plays the file when it fits the connection; a rate transcodes; Original plays it whatever', () => {
		expect(startTracks('auto', null, can, {})).toEqual({ can });
		expect(startTracks('auto', 50, can, { audio: 2 })).toEqual({ can, audio: 2, maxBitrate: 40e6 });
		expect(startTracks(4, 50, can, { subtitle: -1 })).toEqual({ subtitle: -1, can, transcode: true, maxBitrate: 4e6 });
		expect(startTracks('original', 5, can, {})).toEqual({ can, original: true });
	});

	it('a rate and Original as H.264 ask for H.264 only, so the picture is converted rather than copied', () => {
		const wide = { video: ['h264', 'hevc'], audio: ['aac', 'eac3'], limits: { hevc: { height: 2160, bits: 10, hdr: true } } };
		const plain = { video: ['h264'], audio: ['aac', 'eac3'] };
		expect(startTracks(10, 50, wide, {})).toEqual({ can: plain, transcode: true, maxBitrate: 10e6 });
		const file = { bitrate: 16_300_000, video: '2160p · HEVC · HDR10' };
		expect(startTracks('h264', 50, wide, {}, undefined, file)).toEqual({ can: plain, transcode: true, maxBitrate: 24e6 });
		// The file not known yet: as Original.
		expect(startTracks('h264', 50, wide, {})).toEqual({ can: wide, original: true });
		expect(startTracks('auto', 50, wide, {})).toEqual({ can: wide, maxBitrate: 40e6 });
	});
});

describe('the Quality options for a file', () => {
	it('offers rates only below the file’s own, and Original as H.264 for HEVC, AV1 or VP9', () => {
		expect(qualities({ bitrate: 16_300_000, video: '2160p · HEVC · HDR10' })).toEqual(['auto', 'original', 'h264', 10, 4, 1.5]);
		expect(qualities({ bitrate: 30_000_000, video: '1080p · AV1' })).toEqual(['auto', 'original', 'h264', 20, 10, 4, 1.5]);
		expect(qualities({ bitrate: 8_000_000, video: '1080p · H.264' })).toEqual(['auto', 'original', 4, 1.5]);
		expect(qualities({ bitrate: 1_000_000, video: '480p · H.264' })).toEqual(['auto', 'original']);
		expect(qualities(null)).toEqual(['auto', 'original', 40, 20, 10, 4, 1.5]);
	});

	it('names Original as H.264 and its rate: about the file’s quality, whole Mbps, at most 120', () => {
		expect(qualityName('h264')).toBe('Original quality as H.264');
		expect(h264Mbps({ bitrate: 16_300_000, video: '' })).toBe(24);
		expect(h264Mbps({ bitrate: 100_000_000, video: '' })).toBe(120);
		expect(h264Mbps({ bitrate: 200_000, video: '' })).toBe(1);
	});

	it('describes the tracks playing for the next episode', () => {
		expect(likeOf(tracks, 2, 3)).toEqual({ audio: { codec: 'eac3', title: 'English 5.1', language: 'eng', rel: 1 }, subtitle: { codec: 'subrip', title: 'English', language: 'eng', rel: 0 } });
		expect(likeOf(tracks, 1, -1)).toEqual({ audio: { codec: 'ac3', title: 'Japanese 5.1', language: 'jpn', rel: 0 }, subtitle_off: true });
		expect(likeOf(null, 1, 1)).toBeUndefined();
	});
});

describe('timing the connection', () => {
	beforeEach(() => forgetSpeed());

	it('times a small download, then a bigger one when that was quick, and keeps the answer', async () => {
		const asked: string[] = [];
		let clock = 0;
		const fake = (async (u: RequestInfo | URL) => {
			const kb = Number(new URL(String(u), 'http://x').searchParams.get('kb'));
			asked.push(String(kb));
			clock += kb === 256 ? 100 : 400; // 256 KiB in 0.1 s, 2 MiB in 0.4 s
			return new Response(new Uint8Array(kb * 1024));
		}) as typeof fetch;
		const now = () => clock;
		// The download is timed from just before the fetch to just after it.
		const timed = (async (u: RequestInfo | URL) => fake(u)) as typeof fetch;
		const mbps = await measureMbps(timed, now);
		expect(asked).toEqual(['256', '2048']);
		expect(mbps).toBe(41.9);
		expect(await measureMbps(timed, now)).toBe(41.9);
		expect(asked).toHaveLength(2);
	});

	it('has no answer when the server says no', async () => {
		expect(await measureMbps((async () => new Response('', { status: 500 })) as typeof fetch)).toBeNull();
	});
});

describe('the player wiring', () => {
	it('opens the Settings panel from the dock’s two buttons, and starts with the choices', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/onsubtitles=\{\(\) => openPanel\('subs'\)\} onsettings=\{\(\) => openPanel\(settings\.warned \? 'info' : 'quality'\)\} panel=\{panelOf\(settings\.open\)\}/);
		expect(p).toMatch(/startPlay\(open\.titleId, from, \{ \.\.\.settings\.startOptions\(can, again\?\.transcode\), server, episode \}\)/);
		// A show's next episode carries the tracks playing; a restart keeps the ones asked for.
		expect(p).toMatch(/settings\.carry\(\);\s*player\.open = \{ \.\.\.open, server: open\.server \?\? playingOn, episode:/);
		expect(p).toMatch(/if \(!again\) settings\.newItem\(\);/);
		expect(p).toMatch(/if \(!open\) \{\s*media\.holdAt\(null\);\s*return settings\.reset\(\);/);
		const d = read('./PlayerDock.svelte');
		const order = ['player-episodes-button', 'player-subtitles-button', 'player-settings-button', 'player-pip'].map((id) => d.indexOf(id));
		expect(order).toEqual([...order].sort((a, b) => a - b));
	});
});
