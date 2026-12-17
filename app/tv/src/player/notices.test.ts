import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SkipTimes, Tracks } from '../lib/playback.ts';
import { forgetToasts, nextToast, noticesOf, type NoticeInput } from './notices.ts';

const read = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8');
const tracks = (o: Partial<Tracks> = {}): Tracks => ({ audio: [], subtitles: [], audio_index: -1, subtitle_index: -1, burned: false, video: '2160p · HEVC · HDR10', source_bitrate: 18e6, max_bitrate: 10e6, ...o });
const skip = (o: Partial<SkipTimes> = {}): SkipTimes => ({ source: '', intro: null, recap: null, credits: null, ...o });
const input = (o: Partial<NoticeInput> = {}): NoticeInput => ({ method: 'transcode', tracks: tracks({ reasons: ['VideoCodecNotSupported'] }), skip: null, quality: 'auto', movie: false, ...o });

describe('player stream notices (design W4)', () => {
	beforeEach(forgetToasts);

	it('warns when Jellyfin converts the picture, with its reasons, the file and what plays', () => {
		const [n] = noticesOf(input());
		expect(n).toMatchObject({ id: 'stream', kind: 'warn', key: 'stream:VideoCodecNotSupported' });
		expect(n.facts.map((f) => f[0])).toEqual(['File', 'Playing', 'Why']);
		expect(n.facts[0][1]).toBe('2160p · HEVC · HDR10 · 18 Mbps');
		expect(n.facts[1][1]).toContain('10 Mbps');
		expect(n.facts[2][1]).toBe("This TV can't play HEVC");
	});

	it('names the HDR reason first in the toast when the picture is converted for it', () => {
		const n = noticesOf(input({ tracks: tracks({ reasons: ['AudioCodecNotSupported', 'VideoRangeTypeNotSupported'] }) }))[0];
		expect(n.key).toBe('stream:VideoRangeTypeNotSupported');
		expect(n.toast && n.toast[1]).toContain('HDR');
	});

	it('playing the file, a remux, a quality I picked or picture subtitles are not warnings', () => {
		expect(noticesOf(input({ method: 'direct' }))[0]).toMatchObject({ kind: 'ok', key: 'stream:direct' });
		expect(noticesOf(input({ tracks: tracks({ remux: true, reasons: ['ContainerNotSupported'] }) }))[0]).toMatchObject({ kind: 'ok', key: 'stream:remux' });
		expect(noticesOf(input({ quality: 4e6, tracks: tracks({ reasons: ['ContainerBitrateExceedsLimit'] }) }))[0].kind).toBe('info');
		expect(noticesOf(input({ tracks: tracks({ burned: true, reasons: ['SubtitleCodecNotSupported'] }) }))[0].kind).toBe('info');
	});

	it('says when TheIntroDB is down or refused its key, warnings first', () => {
		const list = noticesOf(input({ method: 'direct', skip: skip({ problem: 'unreachable' }) }));
		expect(list.map((n) => n.key)).toEqual(['skip:unreachable', 'stream:direct']);
		expect(list[0]).toMatchObject({ kind: 'warn', retry: true });
		expect(list[0].body).toContain('this episode');
		const refused = noticesOf(input({ method: 'direct', movie: true, skip: skip({ problem: 'refused' }) }))[0];
		expect(refused).toMatchObject({ key: 'skip:refused', retry: false });
		expect(refused.body).toContain('this film');
		expect(noticesOf(input({ method: 'direct', skip: skip({ source: 'jellyfin' }) })).filter((n) => n.id === 'skip')[0]).toMatchObject({ key: 'skip:ok', kind: 'ok' });
		expect(noticesOf(input({ method: 'direct', skip: skip() })).filter((n) => n.id === 'skip')[0]).toMatchObject({ key: 'skip:none', kind: 'info' });
	});

	it('toasts each warning once while the app is open, the first with a count of the rest', () => {
		const list = noticesOf(input({ skip: skip({ problem: 'unreachable' }) }));
		const first = nextToast(list);
		expect(first && first.notice.key).toBe('skip:unreachable');
		expect(first && first.more).toBe(1);
		expect(nextToast(list)).toBeNull();
		expect(nextToast(noticesOf(input({ method: 'direct' })))).toBeNull();
	});

	it('the player shows the toast, the dot and the Info tab; Skip comes first for OK', () => {
		const player = read('../screens/Player.svelte');
		expect(player).toContain("onsettings={() => openPanel(settings.warned ? 'info' : 'quality')}");
		expect(player).toContain('warn={settings.warned}');
		expect(player).toContain('held={!!part} okOpens={!awake && !part}');
		expect(player).toMatch(/if \(part\) \{\s*if \(code === KEY\.ok\) skipPart\(\);/);
		expect(read('./SettingsPanel.svelte')).toContain("['info', 'Info']");
		expect(read('./Dock.svelte')).toContain('class="warn-dot"');
		// Over the video: solid, never blurred, and only opacity and movement change.
		const toast = read('./NoticeToast.svelte');
		expect(toast).not.toMatch(/backdrop-filter|filter:/);
		expect(toast).toContain('will-change: opacity, transform');
	});
});
