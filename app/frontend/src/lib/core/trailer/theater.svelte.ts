// State and helpers for the single full-screen trailer.
import type { TrailerSource } from './autoplay.svelte.ts';
import { api } from '../api.ts';

export type TheaterFrom = 'hero' | 'hover' | 'panel';
export interface TheaterOpen {
	// For an artist, tmdb holds the artist's MusicBrainz id.
	kind: 'movie' | 'show' | 'artist';
	tmdb: string;
	title: string;
	what?: string;
	source: TrailerSource;
	fallbacks?: TrailerSource[];
	time: number;
	rect: { left: number; top: number; width: number; height: number } | null;
	from: TheaterFrom;
	muted?: boolean;
	// Shown until the big player has its first frame, to avoid a black flash.
	still?: HTMLCanvasElement | null;
	returnTo?: HTMLElement | null;
}

export interface TheaterBack {
	kind: 'movie' | 'show' | 'artist';
	tmdb: string;
	time: number;
	muted: boolean;
	ended: boolean;
	from?: TheaterFrom;
}
export interface TheaterHandoff {
	source: TrailerSource;
	time: number;
	rect: DOMRect;
	muted: boolean;
	still: HTMLCanvasElement | null;
}
export function fromHandoff(o: TheaterHandoff) {
	return { source: o.source, time: o.time, rect: { left: o.rect.left, top: o.rect.top, width: o.rect.width, height: o.rect.height }, muted: o.muted, still: o.still };
}

// back lets the hero under a closing trailer carry on from the same second; landing
// means the player closes over a page change, so no page transition runs.
export const theater = $state<{ now: TheaterOpen | null; back: TheaterBack | null; landing: boolean }>({ now: null, back: null, landing: false });

// The scrim's fade frames from where it stands now. The shrink already faded it out, so
// the closing fade must not bring it back (it flashed black for a moment).
export function scrimFrames(to: 0 | 1, now: number): { opacity: number }[] {
	return [{ opacity: now }, { opacity: to }];
}

let resumed: (() => void) | null = null;
// Resolves after ms at the latest, so a hero that never resumes cannot hang the close.
export function waitForResume(ms: number): Promise<void> {
	return new Promise((done) => {
		const t = setTimeout(finish, ms);
		function finish() {
			clearTimeout(t);
			if (resumed === finish) resumed = null;
			done();
		}
		resumed = finish;
	});
}
// Only the hero for the same title takes it, and only once.
export function takeBack(kind: string | undefined, tmdb: string | null | undefined): TheaterBack | null {
	const b = theater.back;
	if (!b || b.kind !== kind || b.tmdb !== tmdb) return null;
	theater.back = null;
	return b;
}
export function resumedPlaying() {
	resumed?.();
}

let exitTo: ((o: TheaterOpen) => unknown) | null = null;

export function onTheaterExit(fn: (o: TheaterOpen) => unknown): () => void {
	exitTo = fn;
	return () => {
		if (exitTo === fn) exitTo = null;
	};
}

export function openTheater(o: TheaterOpen) {
	const was = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
	theater.now = { ...o, returnTo: o.returnTo ?? was };
}

// Runs while the player still covers the window so the page change is hidden.
export async function runExit(o: TheaterOpen): Promise<boolean> {
	if (!exitTo) return false;
	theater.landing = true;
	try {
		await exitTo(o);
	} finally {
		theater.landing = false;
	}
	return true;
}

export function closeTheater() {
	const o = theater.now;
	theater.now = null;
	// Return focus to the opener unless the exit already moved it.
	requestAnimationFrame(() => {
		const a = document.activeElement;
		if (o?.returnTo?.isConnected && (!a || a === document.body)) o.returnTo.focus();
	});
}

// Counted so the panel and the trailer can both hold the lock; the scrollbar's width is kept to avoid a jump.
let holds = 0;
export function holdScroll(): () => void {
	const root = document.documentElement;
	if (holds++ === 0) {
		root.style.setProperty('--held-scrollbar', `${window.innerWidth - root.clientWidth}px`);
		root.classList.add('scroll-held');
	}
	let done = false;
	return () => {
		if (done) return;
		done = true;
		if (--holds === 0) {
			root.classList.remove('scroll-held');
			root.style.removeProperty('--held-scrollbar');
		}
	};
}

// HolyArrsDev: the built-in player's shared state (playing a Library movie through a connected media server), kept
// here beside the trailer theater because it is the same kind of thing, a full-screen player any part of the app (a
// tile's hover card in lib/ui included) can open; lib/core is at its 40-file cap, so it has no file of its own. The player itself (lib/mediaservers/Player.svelte) is mounted once in the app frame and
// shows while open is set.
// ready: I have a Jellyfin sign-in kept for playing here and a Jellyfin server is connected (set from My account's
// links by lib/accounts); Play buttons show only then.

// server: the media server to play from (an id from the Play menu); none plays from the one I used last. episode: a
// show's episode to play; none plays my next one.
export type PlayerOpen = { titleId: number; title: string; server?: number; episode?: { season: number; episode: number } };

export const player = $state<{ ready: boolean; open: PlayerOpen | null }>({ ready: false, open: null });

export function openPlayer(titleId: number, title: string, server?: number, episode?: { season: number; episode: number }): void {
	player.open = { titleId, title, server, ...(episode ? { episode } : {}) };
}

export function closePlayer(): void {
	player.open = null;
}

// HolyArrsDev: which Library titles I can play here, and the server Play offers first for each (GET /player/titles,
// 500 at a time), asked for in batches as the Library shows them: each Play there calls wantPlay with its title, and
// one request answers every title shown within a moment. null: asked, and it can't be played here.
export type LibraryPick = { server: number; kind: string; name: string };
export const libraryPlay = $state<{ titles: Record<number, LibraryPick | null> }>({ titles: {} });
const wantedPlay = new Set<number>();
let wantTimer: ReturnType<typeof setTimeout> | undefined;

export function wantPlay(id: number): void {
	if (id in libraryPlay.titles || wantedPlay.has(id)) return;
	wantedPlay.add(id);
	wantTimer ??= setTimeout(askPlay, 40);
}

function askPlay(): void {
	wantTimer = undefined;
	const ids = [...wantedPlay];
	wantedPlay.clear();
	for (let i = 0; i < ids.length; i += 500) {
		const part = ids.slice(i, i + 500);
		for (const id of part) libraryPlay.titles[id] = null;
		api.get<{ titles: Record<string, LibraryPick> }>(`/player/titles?ids=${part.join(',')}`).then(
			(r) => {
				for (const id of part) libraryPlay.titles[id] = r.titles[String(id)] ?? null;
			},
			() => {}
		);
	}
}

// Forgets the answers, so every Play shown asks again: after I play from another server, or sign out.
export function forgetPlay(): void {
	libraryPlay.titles = {};
}
