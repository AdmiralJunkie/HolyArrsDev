import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FRAME_W, frameAt, tileUrl, type Trickplay } from './player-trickplay.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
// A Jellyfin size: 320 by 180 frames, 10 by 10 to a tile, one every 10 seconds, 250 in all.
const tp: Trickplay = { width: 320, height: 180, columns: 10, rows: 10, count: 250, interval_ms: 10_000 };

describe('the frame over the progress bar', () => {
	it('finds the tile and the place in it for a time', () => {
		const k = FRAME_W / 320;
		expect(frameAt(tp, 0)).toEqual({ tile: 0, width: FRAME_W, height: 99, sheetW: 1760, sheetH: 990, x: 0, y: 0 });
		// Frame 123: tile 1, its 23rd frame, row 2, column 3.
		const f = frameAt(tp, 1235);
		expect(f.tile).toBe(1);
		expect(f.x).toBe(-Math.round(3 * 320 * k));
		expect(f.y).toBe(-Math.round(2 * 180 * k));
	});
	it('keeps to the first and last frames', () => {
		expect(frameAt(tp, -5).tile).toBe(0);
		const last = frameAt(tp, 99_999);
		expect(last.tile).toBe(2);
		expect([last.x, last.y]).toEqual([-Math.round(9 * 320 * (FRAME_W / 320)), -Math.round(4 * 180 * (FRAME_W / 320))]);
	});
	it("asks for tiles beside the play's stream, at the server's width", () => {
		expect(tileUrl('/api/v1/player/plays/p1/master.m3u8', tp, 2)).toBe('/api/v1/player/plays/p1/trickplay/320/2');
		expect(tileUrl('/hb/api/v1/player/plays/p1/file', tp, 0)).toBe('/hb/api/v1/player/plays/p1/trickplay/320/0');
	});
	it('draws the bubble outside the dock, which clips, with the frame when there is one', () => {
		const d = read('./PlayerDock.svelte');
		expect(d).toMatch(/onpreview=\{\(p\) => \(preview = p\)\}/);
		expect(d).toMatch(/\{#if preview && !stub\}\s*<span class="peek"/);
		expect(d).toMatch(/\{#if frame && frames\}<span class="pic"[^>]*style:background-image="url\(\{frames\.url\(frame\.tile\)\}\)"/);
		expect(d).toMatch(/\.peek \{ position: absolute; z-index: 1; bottom: calc\(var\(--dock-b\) \+ var\(--dock-h\) \+ 10px\);/);
		expect(read('./PlayerScrub.svelte')).not.toMatch(/class="tip"/);
		expect(read('./Player.svelte')).toMatch(/void trickplay\(s\.play\)\.then\(\(tp\) => !gone && \(frames = tp \? \{ info: tp, url: \(n\) => tileUrl\(s\.url, tp, n\) \} : null\)\);/);
	});
});

describe('the dock on phones (H1, H4)', () => {
	const d = read('./PlayerDock.svelte');
	it('wraps into two rows on an upright phone, the bar and its times above the buttons', () => {
		expect(d).toMatch(/@media \(max-width: 640px\) \{[\s\S]*?\.dockbox \{ --dock-b: calc\(env\(safe-area-inset-bottom, 0px\) \+ 24px\); --dock-h: 118px; \}/);
		expect(d).toMatch(/\.row \{ flex-wrap: wrap;/);
		expect(d).toMatch(/\.lead \{ display: contents; \}/);
		expect(d).toMatch(/\.seekbar \{ order: 1; flex: 0 0 100%;/);
		expect(d).toMatch(/\.time \{ order: 2; flex: 0 0 calc\(\(100% - var\(--slot-w\)\) \/ 2\);/);
	});
	it('keeps one smaller row on a phone turned sideways', () => {
		expect(d).toMatch(/@media \(max-height: 500px\) and \(min-width: 641px\) \{\s*\.dockbox \{ --dock-b: calc\(env\(safe-area-inset-bottom, 0px\) \+ 16px\); --dock-h: 56px; \}/);
	});
	it('leaves Volume and Picture in picture to the phone on both', () => {
		expect(d.match(/\.vol, \.pip \{ display: none; \}/g)).toHaveLength(2);
	});
	it('lifts the Next card and subtitles above the taller phone dock', () => {
		expect(read('./PlayerNextCard.svelte')).toMatch(/@media \(max-width: 640px\) \{ \.next-card \{[^}]*bottom: calc\(env\(safe-area-inset-bottom, 0px\) \+ 154px\); \} \}/);
		expect(read('./PlayerSubtitles.svelte')).toMatch(/@media \(max-width: 640px\) \{ \.subs\.lifted \{ bottom: calc\(env\(safe-area-inset-bottom, 0px\) \+ 156px\); \} \}/);
	});
});
