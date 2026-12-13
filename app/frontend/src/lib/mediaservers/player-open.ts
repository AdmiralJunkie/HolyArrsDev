// HolyArrsDev: the player's opening and closing (design T1). The player grows out of whatever launched it (a
// poster, a card, a Library row, a Play button): a stand-in box with that card's own picture grows from the card's
// place and corners to the whole screen, then fades away over the player. Closing runs it back into the card when
// the card is still on screen, else it fades. The card is hidden while the player is open.
// The video itself never moves or changes size: a hardware-decoded picture can freeze or go black under a resize
// or a transform, so only the stand-in is animated. With reduced motion asked for, it only fades.
// What launched the player is the element last pressed (or the focused one for the keyboard), so the Play buttons
// around the app need no changes.

export const GROW_MS = 420;
export const FADE_MS = 240;
export const EASE = 'cubic-bezier(.2, .8, .2, 1)';

type Box = { left: number; top: number; width: number; height: number };
type Opened = { source: HTMLElement | null; was: string; picture: string; radius: string };

let last: Element | null = null;
let listening = false;
let opened: Opened | null = null;

/** Starts noting what the person presses, once a page. */
export function listenForLaunch(): void {
	if (listening || typeof document === 'undefined') return;
	listening = true;
	document.addEventListener('pointerdown', (e) => (last = e.target instanceof Element ? e.target : null), { capture: true, passive: true });
	document.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (last = document.activeElement), { capture: true });
}

/** The card a Play came from: the nearest ancestor of what was pressed that is card-sized and holds a picture; else
 *  what was pressed itself (a Play button on a page-wide hero); null inside the player. */
export function cardOf(el: Element | null, view: { width: number; height: number }): HTMLElement | null {
	let fallback: HTMLElement | null = null;
	for (let n = el, i = 0; n && i < 8; n = n.parentElement, i++) {
		if (!(n instanceof HTMLElement)) continue;
		if (n.closest('[data-holyarrs-player]')) return null;
		const r = n.getBoundingClientRect();
		if (r.width * r.height > view.width * view.height * 0.6) break;
		if (!fallback && r.width >= 24 && r.height >= 24) fallback = n;
		if (r.width >= 80 && r.height >= 60 && n.querySelector('img')) return n;
	}
	return fallback;
}

/** Whether a box is on screen enough to shrink back into. */
export function onScreen(b: Box, view: { width: number; height: number }): boolean {
	const w = Math.min(b.left + b.width, view.width) - Math.max(b.left, 0);
	const h = Math.min(b.top + b.height, view.height) - Math.max(b.top, 0);
	return b.width > 0 && b.height > 0 && w > b.width / 2 && h > b.height / 2;
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const view = () => ({ width: innerWidth, height: innerHeight });
const boxOf = (el: Element): Box => {
	const r = el.getBoundingClientRect();
	return { left: r.left, top: r.top, width: r.width, height: r.height };
};
const keyframe = (b: Box, radius: string) => ({ left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px`, borderRadius: radius });

function standIn(picture: string, at: Box, radius: string): HTMLDivElement {
	const g = document.createElement('div');
	g.setAttribute('aria-hidden', 'true');
	g.dataset.playerOpening = '';
	Object.assign(g.style, { position: 'fixed', zIndex: '95', pointerEvents: 'none', overflow: 'hidden', background: '#000', ...keyframe(at, radius) });
	if (picture) {
		const img = document.createElement('img');
		img.src = picture;
		img.alt = '';
		Object.assign(img.style, { width: '100%', height: '100%', objectFit: 'cover', display: 'block' });
		g.append(img);
	}
	document.body.append(g);
	return g;
}

/** The player opens: grow out of what launched it; true while it grows (the player waits, see-through). Again while
 *  open (the next episode) does nothing. */
export function grow(): boolean {
	if (opened || typeof document === 'undefined') return false;
	const source = cardOf(last, view());
	last = null;
	const img = source?.querySelector('img');
	const picture = img?.currentSrc || img?.src || '';
	const radius = source ? getComputedStyle(img && img.offsetWidth >= source.offsetWidth * 0.9 ? img : source).borderRadius || '0px' : '0px';
	opened = { source, was: source?.style.visibility ?? '', picture, radius };
	const full: Box = { left: 0, top: 0, width: innerWidth, height: innerHeight };
	if (!source || reduced()) return false;
	const g = standIn(picture, boxOf(source), radius);
	source.style.visibility = 'hidden';
	g.animate([keyframe(boxOf(source), radius), keyframe(full, '0px')], { duration: GROW_MS, easing: EASE, fill: 'forwards' })
		.finished.then(() => g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' }).finished)
		.catch(() => {})
		.finally(() => g.remove());
	return true;
}

/** The player closes: shrink back into the card if it is still on screen, else fade. */
export function shrink(): void {
	const o = opened;
	opened = null;
	if (!o || typeof document === 'undefined') return;
	const show = () => o.source && (o.source.style.visibility = o.was);
	const full: Box = { left: 0, top: 0, width: innerWidth, height: innerHeight };
	const back = o.source?.isConnected && !reduced() ? boxOf(o.source) : null;
	if (!back || !onScreen(back, view())) {
		show();
		if (reduced() || !o.source) return;
		const g = standIn(o.picture, full, '0px');
		g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {}).finally(() => g.remove());
		return;
	}
	const g = standIn(o.picture, full, '0px');
	g.animate([keyframe(full, '0px'), keyframe(back, o.radius)], { duration: GROW_MS, easing: EASE, fill: 'forwards' })
		.finished.catch(() => {})
		.finally(() => {
			show();
			g.remove();
		});
}
