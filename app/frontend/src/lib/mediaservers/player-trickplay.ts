// HolyArrsDev: the frame shown over the player's progress bar, cut from the media server's tile pictures
// (Jellyfin's trickplay images): which tile holds the frame for a time, and where in it. A play without them
// shows only the time.
import { api } from '#lib/core/api.ts';
import type { PartKind } from './player-skip.ts';

/** How a play's frames lie in their tiles, as the server answers it. */
export type Trickplay = { width: number; height: number; columns: number; rows: number; count: number; interval_ms: number };

/** The frame's tile and its place, scaled to `shown` pixels wide: the picture's size and offset as CSS numbers. */
export type Frame = { tile: number; width: number; height: number; sheetW: number; sheetH: number; x: number; y: number };

/** Where the bubble over the progress bar goes (x on screen), the time under it and the part it is in. */
export type Preview = { x: number; seconds: number; mark?: PartKind };

/** The preview's width on screen. */
export const FRAME_W = 176;

export const trickplay = (play: string) =>
	api.get<{ trickplay: Trickplay | null }>(`/player/plays/${play}/trickplay`).then(
		(r) => (r.trickplay && usable(r.trickplay) ? r.trickplay : null),
		() => null
	);

const usable = (t: Trickplay) => [t.width, t.height, t.columns, t.rows, t.count, t.interval_ms].every((n) => Number.isFinite(n) && n > 0);

/** The frame for a time in seconds; the last one past the end. */
export function frameAt(t: Trickplay, seconds: number, shown = FRAME_W): Frame {
	const i = Math.min(t.count - 1, Math.max(0, Math.floor((seconds * 1000) / t.interval_ms)));
	const per = t.columns * t.rows;
	const inTile = i % per;
	const k = shown / t.width;
	const width = shown;
	const height = Math.round(t.height * k);
	return {
		tile: Math.floor(i / per),
		width,
		height,
		sheetW: Math.round(t.columns * t.width * k),
		sheetH: Math.round(t.rows * t.height * k),
		x: 0 - Math.round((inTile % t.columns) * t.width * k) || 0,
		y: 0 - Math.round(Math.floor(inTile / t.columns) * t.height * k) || 0
	};
}

/** A tile's address, beside its play's stream address. */
export function tileUrl(streamUrl: string, t: Trickplay, n: number): string {
	return streamUrl.replace(/\/(master\.m3u8|file)$/, `/trickplay/${t.width}/${n}`);
}
