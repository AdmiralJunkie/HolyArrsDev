import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SkipTimes, Tracks } from './player-api.ts';
import { forgetToasts, nextToast, noticesOf, onEdgeWindows, type NoticeInput } from './player-notices.ts';

const read = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8');
const tracks = (o: Partial<Tracks> = {}): Tracks => ({ audio: [], subtitles: [], audio_index: -1, subtitle_index: -1, burned: false, video: '2160p · HEVC · HDR10', source_bitrate: 18e6, max_bitrate: 10e6, ...o });
const skip = (o: Partial<SkipTimes> = {}): SkipTimes => ({ source: '', intro: null, recap: null, credits: null, ...o });
const input = (o: Partial<NoticeInput> = {}): NoticeInput => ({ method: 'transcode', tracks: tracks({ reasons: ['VideoCodecNotSupported'] }), skip: null, quality: 'auto', movie: false, edge: false, ...o });

describe('player stream notices (design W4)', () => {
	beforeEach(forgetToasts);

	it('warns when Jellyfin converts the picture, with its reasons, the file and what plays', () => {
		const [n] = noticesOf(input());
		expect(n).toMatchObject({ id: 'stream', kind: 'warn', key: 'stream:VideoCodecNotSupported' });
		expect(n.facts.map((f) => f[0])).toEqual(['File', 'Playing', 'Why']);
		expect(n.facts[0][1]).toBe('2160p · HEVC · HDR10 · 18 Mbps');
		expect(n.facts[1][1]).toContain('10 Mbps');
		expect(n.facts[2][1]).toContain('HEVC');
		expect(n.hint).toBeUndefined();
	});

	it("gives Edge on Windows the HEVC Video Extensions hint, and only for HEVC", () => {
		expect(noticesOf(input({ edge: true }))[0].hint).toContain('HEVC Video Extensions');
		expect(noticesOf(input({ edge: true, tracks: tracks({ video: '1080p · AV1', reasons: ['VideoCodecNotSupported'] }) }))[0].hint).toBeUndefined();
		expect(onEdgeWindows('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36 Edg/141.0')).toBe(true);
		expect(onEdgeWindows('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36')).toBe(false);
	});

	it('playing the file, a remux, a quality I picked or picture subtitles are not warnings', () => {
		expect(noticesOf(input({ method: 'direct' }))[0]).toMatchObject({ kind: 'ok', key: 'stream:direct' });
		expect(noticesOf(input({ tracks: tracks({ remux: true, reasons: ['ContainerNotSupported'] }) }))[0]).toMatchObject({ kind: 'ok', key: 'stream:remux' });
		expect(noticesOf(input({ quality: 4e6 as never, tracks: tracks({ reasons: ['ContainerBitrateExceedsLimit'] }) }))[0].kind).toBe('info');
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
		expect(noticesOf(input({ method: 'direct', skip: skip({ source: 'jellyfin' }) })).find((n) => n.id === 'skip')).toMatchObject({ key: 'skip:ok', kind: 'ok' });
		expect(noticesOf(input({ method: 'direct', skip: skip() })).find((n) => n.id === 'skip')).toMatchObject({ key: 'skip:none', kind: 'info' });
	});

	it('toasts each warning once a page, the first with a count of the rest', () => {
		const list = noticesOf(input({ skip: skip({ problem: 'unreachable' }) }));
		const first = nextToast(list);
		expect(first?.notice.key).toBe('skip:unreachable');
		expect(first?.more).toBe(1);
		expect(nextToast(list)).toBeNull();
		expect(nextToast(noticesOf(input({ method: 'direct' })))).toBeNull();
	});

	it('the player shows the toast, the dot and the Info tab', () => {
		const player = read('./Player.svelte');
		expect(player).toContain("onsettings={() => openPanel(settings.warned ? 'info' : 'quality')}");
		expect(player).toContain('warn={settings.warned}');
		expect(player).toMatch(/<PlayerNotice notices=\{settings\.notices\} ondetails=\{\(\) => openPanel\('info'\)\} \/>/);
		expect(read('./PlayerSettings.svelte')).toContain("['info', 'mediaservers.player.tabInfo']");
		expect(read('./PlayerDock.svelte')).toContain('data-testid="player-warn-dot"');
		// Over the video: solid, never blurred, and only opacity and movement change (player-noblur.test.ts).
		const toast = read('./PlayerNotice.svelte');
		expect(toast).not.toMatch(/backdrop-filter|filter:/);
		expect(toast).toContain('will-change: opacity, transform');
	});
});
