// The TV remote: which keys it sends, and moving focus with the arrows.
//
// An LG remote sends the arrow keys, Enter for OK and 461 for Back (the app
// asks webOS for the Back key itself: disableBackHistoryAPI in appinfo.json).
// Escape and Backspace count as Back too, so the app can be tried in a
// computer's browser.
//
// Focus moves between elements marked data-nav, by where they sit on the
// screen: the nearest one in the arrow's direction. Elements can share a
// data-nav-group (a row of posters, the episode list): coming back into a
// group lands on the element last focused there, not on the nearest one.
// While a dialog marked data-nav-modal shows, focus stays inside it.

export const KEY = {
	left: 37,
	up: 38,
	right: 39,
	down: 40,
	ok: 13,
	back: 461,
	escape: 27,
	backspace: 8,
	play: 415,
	pause: 19,
	playPause: 179,
	stop: 413,
	rewind: 412,
	forward: 417,
	red: 403,
	green: 404,
	yellow: 405,
	blue: 406
} as const;

export type Dir = 'left' | 'right' | 'up' | 'down';

export function dirOf(code: number): Dir | null {
	return code === KEY.left ? 'left' : code === KEY.right ? 'right' : code === KEY.up ? 'up' : code === KEY.down ? 'down' : null;
}

/** Whether a key means Back. Backspace counts only outside text boxes. */
export function isBack(e: KeyboardEvent): boolean {
	const code = e.keyCode;
	if (code === KEY.back || code === KEY.escape) return true;
	return code === KEY.backspace && !isTyping(e.target);
}

export function isTyping(el: EventTarget | null): boolean {
	return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
}

const remembered = new Map<string, HTMLElement>();

function shown(el: HTMLElement): boolean {
	if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
	// a page kept built but out of view (browsing tabs)
	if (el.closest && el.closest('[data-nav-off]')) return false;
	const r = el.getBoundingClientRect();
	return r.width > 0 && r.height > 0;
}

/**
 * Whether el is within the screen's width. Posters a row keeps drawn past its
 * left or right edge are not targets; things below or above the screen are,
 * since screens scroll up and down to whatever gets focus.
 */
function onScreen(el: HTMLElement): boolean {
	const r = el.getBoundingClientRect();
	const w = typeof window === 'undefined' ? Infinity : window.innerWidth;
	return r.right > 0 && r.left < w;
}

/** The elements focus can move to: inside the open dialog (data-nav-modal) while one shows. */
function candidates(): HTMLElement[] {
	const modals = document.querySelectorAll<HTMLElement>('[data-nav-modal]');
	const scope: ParentNode = modals.length ? modals[modals.length - 1] : document;
	return Array.from(scope.querySelectorAll<HTMLElement>('[data-nav]')).filter(shown);
}

/** Notes the focused element as its group's last one. */
export function remember(el: HTMLElement): void {
	const g = el.getAttribute('data-nav-group');
	if (g) remembered.set(g, el);
}

export function forget(group: string): void {
	remembered.delete(group);
}

/**
 * The element an arrow press lands on from `from`: the nearest one whose
 * centre lies in that direction, weighing sideways distance more, so a
 * press stays in its row or column when it can.
 */
export function next(from: HTMLElement, dir: Dir, all: HTMLElement[] = candidates()): HTMLElement | null {
	const a = from.getBoundingClientRect();
	const ax = a.left + a.width / 2;
	const ay = a.top + a.height / 2;
	let best: HTMLElement | null = null;
	let bestScore = Infinity;
	for (const el of all) {
		if (el === from || !onScreen(el)) continue;
		const b = el.getBoundingClientRect();
		const bx = b.left + b.width / 2;
		const by = b.top + b.height / 2;
		let along: number;
		let side: number;
		if (dir === 'right') {
			if (b.left < a.right - 2 && bx <= ax + 1) continue;
			along = Math.max(0, b.left - a.right);
			side = Math.abs(by - ay);
		} else if (dir === 'left') {
			if (b.right > a.left + 2 && bx >= ax - 1) continue;
			along = Math.max(0, a.left - b.right);
			side = Math.abs(by - ay);
		} else if (dir === 'down') {
			if (b.top < a.bottom - 2 && by <= ay + 1) continue;
			along = Math.max(0, b.top - a.bottom);
			side = Math.abs(bx - ax);
		} else {
			if (b.bottom > a.top + 2 && by >= ay - 1) continue;
			along = Math.max(0, a.top - b.bottom);
			side = Math.abs(bx - ax);
		}
		const score = along + side * 2;
		if (score < bestScore) {
			bestScore = score;
			best = el;
		}
	}
	if (!best) return null;
	// Into another group: back to where focus was in it, if that is still there.
	const g = best.getAttribute('data-nav-group');
	if (g && g !== from.getAttribute('data-nav-group')) {
		const back = remembered.get(g);
		if (back && back.isConnected && shown(back)) return back;
	}
	return best;
}

/** Moves focus with an arrow. Answers whether it moved. */
export function move(dir: Dir): boolean {
	const cur = document.activeElement as HTMLElement | null;
	if (!cur || cur === document.body || !cur.hasAttribute('data-nav')) {
		const first = candidates()[0];
		if (first) focus(first);
		return !!first;
	}
	const to = next(cur, dir);
	if (!to) return false;
	focus(to);
	return true;
}

/** Focuses an element without the browser scrolling the page for it (screens scroll themselves). */
export function focus(el: HTMLElement | null | undefined): void {
	if (!el) return;
	el.focus({ preventScroll: true });
	remember(el);
}

/** Focuses the first data-nav element inside `scope` (or the page), or the one marked data-nav-first. */
export function focusFirst(scope: ParentNode = document): void {
	const marked = scope.querySelector<HTMLElement>('[data-nav-first]');
	const el = marked && shown(marked) ? marked : Array.from(scope.querySelectorAll<HTMLElement>('[data-nav]')).find(shown);
	focus(el);
}

/** Whether a text box should keep a Left or Right press (to move its caret) instead of leaving. */
export function caretKeeps(el: Element | null, dir: Dir): boolean {
	if (!(el instanceof HTMLInputElement) || (dir !== 'left' && dir !== 'right')) return false;
	const at = el.selectionStart;
	if (at === null) return false;
	return dir === 'left' ? at > 0 : at < el.value.length;
}
