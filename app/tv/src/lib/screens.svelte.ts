// Which screen shows, as a stack: Back goes to the one before. A screen can
// take keys first (the player does) by setting keys.handler while it shows.
import type { EpisodePick } from './playback.ts';

export type Screen =
	| { name: 'home' }
	| { name: 'title'; id: number }
	| { name: 'player'; id: number; title: string; startSeconds: number; server?: number; episode?: EpisodePick };

export const screens = $state<{ stack: Screen[] }>({ stack: [{ name: 'home' }] });

export function current(): Screen {
	return screens.stack[screens.stack.length - 1];
}

export function open(s: Screen): void {
	screens.stack.push(s);
}

/** Replaces the top screen (the player going on to the next episode). */
export function swap(s: Screen): void {
	screens.stack[screens.stack.length - 1] = s;
}

/** Goes back one screen. Answers false on the first screen (nothing to go back to). */
export function back(): boolean {
	if (screens.stack.length <= 1) return false;
	screens.stack.pop();
	return true;
}

export function home(): void {
	screens.stack = [{ name: 'home' }];
}

/** A screen's own key handling: answers true when it used the key. */
export const keys: { handler: ((e: KeyboardEvent) => boolean) | null } = { handler: null };
