// The player fades in as it opens and out as it closes, as the web player (player-fade.ts). Opening, the whole player
// fades in (CSS, in Player.svelte) before its stream is attached. Closing, the player goes at once and a black layer
// the size of the screen fades away over the page in its place: the video is never faded, because webOS draws it on
// its own layer, which the page can't change. The black stays a moment before it fades, while the TV switches back
// out of HDR or Dolby Vision.

export const FADE_MS = 250;
export const HOLD_MS = 500;

/** The player has closed: black over the page, fading away. */
export function fadeAway(): void {
	if (typeof document === 'undefined') return;
	const layer = document.createElement('div');
	layer.setAttribute('aria-hidden', 'true');
	const st = layer.style;
	st.position = 'fixed';
	st.top = '0';
	st.left = '0';
	st.width = '100%';
	st.height = '100%';
	st.zIndex = '95';
	st.background = '#000000';
	st.pointerEvents = 'none';
	st.willChange = 'opacity';
	document.body.appendChild(layer);
	const done = () => {
		if (layer.parentNode) layer.parentNode.removeChild(layer);
	};
	if (typeof layer.animate !== 'function') return done();
	// Chromium 79 has animate() but not its finished promise: onfinish, and a timer in case it never fires.
	const a = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, delay: HOLD_MS, easing: 'ease-out', fill: 'forwards' });
	a.onfinish = done;
	setTimeout(done, FADE_MS + HOLD_MS + 500);
}
