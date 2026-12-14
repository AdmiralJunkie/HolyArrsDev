// HolyArrsDev: the player fades in as it opens and out as it closes. Opening, the whole player fades in (CSS, in
// Player.svelte) before its stream is attached. Closing, the player goes at once and a black layer the size of the
// screen fades away over the page in its place: the video may still be playing then, and changing a playing
// hardware-decoded picture's opacity can freeze it (seen on Android), so the video itself is never faded.
// The black stays a moment before it fades: after an HDR video some screens (a foldable's inner screen) switch back
// out of HDR and the page under it flashed while they did.

export const FADE_MS = 250;
export const HOLD_MS = 500;

/** The player has closed: black over the page, fading away. */
export function fadeAway(): void {
	if (typeof document === 'undefined') return;
	const layer = document.createElement('div');
	layer.setAttribute('aria-hidden', 'true');
	layer.dataset.playerFade = '';
	Object.assign(layer.style, { position: 'fixed', inset: '0', zIndex: '95', background: '#000', pointerEvents: 'none' });
	document.body.append(layer);
	const done = () => layer.remove();
	if (typeof layer.animate !== 'function') return done();
	layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, delay: HOLD_MS, easing: 'ease-out', fill: 'forwards' }).finished.then(done, done);
}
