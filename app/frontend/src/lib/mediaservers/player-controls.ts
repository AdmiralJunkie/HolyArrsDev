// HolyArrsDev: the player's own controls (design B, the Floating dock), in place of the browser's. Small pieces
// with no page in them: times as clocks, how far the video has loaded, where on the progress bar a pointer is,
// the volume I last chose, and which key does what.
import { clock, TICKS } from './player-api.ts';

/** Seconds the back and forward buttons (and the arrow keys) move. */
export const SKIP = 10;

/** Seconds as a clock: 0:05, 16:02, 1:02:05. */
export function fmt(seconds: number): string {
	return clock(Number.isFinite(seconds) ? seconds * TICKS : 0);
}

/** How far the video has loaded from where it is now, in seconds (where it is now when nothing ahead is loaded). */
export function bufferedTo(ranges: Pick<TimeRanges, 'length' | 'start' | 'end'> | null | undefined, now: number): number {
	if (!ranges) return now;
	for (let i = 0; i < ranges.length; i++) {
		if (ranges.start(i) <= now + 0.5 && ranges.end(i) >= now) return ranges.end(i);
	}
	return now;
}

/** Where a pointer is along a bar, from 0 at its left to 1 at its right. */
export function fraction(x: number, left: number, width: number): number {
	if (!(width > 0)) return 0;
	return Math.min(1, Math.max(0, (x - left) / width));
}

/** A volume moved by step, kept between 0 and 1 (to two places, so steps add up cleanly). */
export function stepVolume(volume: number, step: number): number {
	return Math.round(Math.min(1, Math.max(0, volume + step)) * 100) / 100;
}

const VOLUME_KEY = 'holyarrsdev.player.volume';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The volume and mute I last chose in the player; full volume with sound the first time. */
export function savedVolume(store: Store | null = safeStore()): { volume: number; muted: boolean } {
	try {
		const v = JSON.parse(store?.getItem(VOLUME_KEY) ?? 'null') as { volume?: unknown; muted?: unknown } | null;
		const volume = typeof v?.volume === 'number' && v.volume >= 0 && v.volume <= 1 ? v.volume : 1;
		return { volume, muted: v?.muted === true };
	} catch {
		return { volume: 1, muted: false };
	}
}

export function saveVolume(volume: number, muted: boolean, store: Store | null = safeStore()) {
	try {
		store?.setItem(VOLUME_KEY, JSON.stringify({ volume, muted }));
	} catch {
		// A browser that keeps nothing just starts at full volume next time.
	}
}

function safeStore(): Store | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

export type ControlAction = 'toggle' | 'back' | 'forward' | 'louder' | 'quieter' | 'mute' | 'full';

const KEYS: Record<string, ControlAction> = {
	' ': 'toggle',
	k: 'toggle',
	ArrowLeft: 'back',
	j: 'back',
	ArrowRight: 'forward',
	l: 'forward',
	ArrowUp: 'louder',
	ArrowDown: 'quieter',
	m: 'mute',
	f: 'full'
};

/** What a key does while a video plays; nothing while typing, and Space and Enter still press a focused button. */
export function controlKey(key: string, target: EventTarget | null): ControlAction | null {
	const el = target as { tagName?: string; isContentEditable?: boolean } | null;
	const tag = el?.tagName?.toLowerCase();
	if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) return null;
	if ((key === ' ' || key === 'Enter') && (tag === 'button' || tag === 'a')) return null;
	return KEYS[key.length === 1 ? key.toLowerCase() : key] ?? null;
}
