import { describe, expect, test } from 'vitest';
import { audioLine, cueAt, likeOf, parseVtt, startTracks, subtitleUrl, trackName, tooFast } from './tracks.ts';

const can = { video: ['h264'], audio: ['aac'] };

describe('settings words and rules', () => {
	test('WebVTT cues without markup', () => {
		const cues = parseVtt('WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500 align:middle\n<i>Hello</i> &amp; bye\n\n00:01:00.5 --> 00:01:02.000\nTwo\nlines');
		expect(cues).toEqual([
			{ start: 1, end: 2.5, text: 'Hello & bye' },
			{ start: 60.5, end: 62, text: 'Two\nlines' }
		]);
		expect(cueAt(cues, 61)).toBe('Two\nlines');
		expect(cueAt(cues, 5)).toBe('');
	});
	test('track names and lines', () => {
		expect(trackName({ index: 3, language: 'jpn', title: 'x' })).toBe('Japanese');
		expect(trackName({ index: 3, language: 'eng', title: '', forced: true })).toBe('English · Forced');
		expect(trackName({ index: 4, title: '' })).toBe('Track 4');
		expect(audioLine({ index: 1, title: '', channels: 6, codec: 'eac3' })).toBe('5.1 · EAC3');
		expect(audioLine({ index: 1, title: '', language: 'eng', name: 'Dolby Atmos 7.1 Mix', profile: 'Dolby TrueHD + Dolby Atmos', channels: 8, codec: 'truehd' })).toBe('Dolby Atmos 7.1 Mix · 7.1 · Dolby TrueHD + Dolby Atmos');
		expect(audioLine({ index: 2, title: '', language: 'eng', name: 'English', channels: 2, codec: 'ac3' })).toBe('Stereo · AC3');
	});
	test('start options by quality', () => {
		expect(startTracks(10, 50, can, {})).toMatchObject({ transcode: true, maxBitrate: 10e6 });
		expect(startTracks('original', null, can, { audio: 2 })).toMatchObject({ original: true, audio: 2 });
		expect(startTracks('auto', 20, can, {}).maxBitrate).toBe(16e6);
		expect(tooFast(40, 20)).toBe(true);
		expect(tooFast('auto', 1)).toBe(false);
	});
	test('the next episode is like this one', () => {
		const tracks = { audio: [{ index: 1, title: 'Main', codec: 'aac', language: 'eng' }], subtitles: [], audio_index: 1, subtitle_index: -1, burned: false, video: '', source_bitrate: 0, max_bitrate: 0 };
		expect(likeOf(tracks, 1, -1)).toEqual({ audio: { codec: 'aac', title: 'Main', language: 'eng', rel: 0 }, subtitle_off: true });
	});
	test('subtitle address beside the stream', () => {
		expect(subtitleUrl('/x/plays/p1/master.m3u8', 4)).toBe('/x/plays/p1/subtitles/4');
		expect(subtitleUrl('/x/plays/p1/file', 2)).toBe('/x/plays/p1/subtitles/2');
	});
});
