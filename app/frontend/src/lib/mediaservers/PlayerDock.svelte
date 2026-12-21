<script lang="ts">
	// HolyArrsDev: the player's controls, design B (the Floating dock): one solid pill along the bottom with
	// Play/Pause (white), back and forward 10 seconds, the time played, the progress bar, the time left, Volume
	// (a slider opens beside it on hover), Picture in picture where the browser has it (P1), and Full screen.
	// A show's dock has Episodes (E1) after Volume, which opens the Episodes panel. Subtitles and audio (CC) and
	// Settings follow it: both open the Settings panel, on Subtitles and on Quality (step 4).
	// During an intro or a recap a Skip button sits after the time played (K3 with L5's outlined pill, filling as
	// the part runs). stub: the controls are hidden, so the dock shrinks to just that button with the time left in
	// the part beside it (L2); the button slides along as the dock narrows, and back as it grows.
	// Phones: upright (H1) the same controls wrap into two rows, the bar with its times above the buttons, and Skip
	// sits between the times; turned sideways (H4) the single row gets smaller. Neither has Volume or Picture in
	// picture: the phone's own buttons and gestures do those.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import PlayerIcon from './PlayerIcon.svelte';
	import PlayerScrub from './PlayerScrub.svelte';
	import { fmt, SKIP } from './player-controls.ts';
	import type { PlayerMedia } from './player-media.svelte.ts';
	import { through, type Part } from './player-skip.ts';
	import { FRAME_W, frameAt, type Preview, type Trickplay } from './player-trickplay.ts';

	let { media, root, marks = [], skip = null, stub = false, quiet = false, onskip, onepisodes, episodesOpen = false, onsubtitles, onsettings, panel = null, frames = null, warn = false }: { media: PlayerMedia; root: HTMLElement | undefined; marks?: Part[]; skip?: Part | null; stub?: boolean; quiet?: boolean; onskip?: (fromStub: boolean) => void; onepisodes?: () => void; episodesOpen?: boolean; onsubtitles?: () => void; onsettings?: () => void; panel?: 'subtitles' | 'settings' | null; frames?: { info: Trickplay; url: (tile: number) => string } | null; warn?: boolean } = $props();

	const left = $derived(Math.max(0, media.length - media.time));
	const volIcon = $derived(media.muted || media.volume === 0 ? 'muted' : media.volume < 0.5 ? 'volumeLow' : 'volume');

	// Measured: the controls before the Skip button, the button itself and the words beside it in the stub.
	let leadW = $state(0);
	let btnW = $state(0);
	let labW = $state(0);
	let slot = $state<HTMLSpanElement>();
	let slotX = $state(0);
	let slotY = $state(12);
	let rowW = $state(0);
	$effect(() => {
		void leadW;
		void btnW;
		void rowW;
		slotX = slot?.offsetLeft ?? 0;
		slotY = slot ? slot.offsetTop + (slot.offsetHeight - 36) / 2 : 12;
	});
	// The stub's width (border, padding, words, gap, button, padding) and where the button sits in each shape.
	const stubW = $derived(2 + 18 + labW + 10 + btnW + 8);
	const btnLeft = $derived(stub ? stubW - 2 - 8 - btnW : slotX);
	const skipWords = $derived(skip?.kind === 'recap' ? 'mediaservers.player.skipRecap' : 'mediaservers.player.skipIntro');
	const leftWords = $derived(skip?.kind === 'recap' ? 'mediaservers.player.recapLeft' : 'mediaservers.player.introLeft');
	// The bubble over the bar while pointing at it or dragging: the time, the part it is in, and the frame there.
	const markWords = { intro: 'mediaservers.player.markIntro', recap: 'mediaservers.player.markRecap', credits: 'mediaservers.player.markCredits' } as const;
	let preview = $state<Preview | null>(null);
	const frame = $derived(preview && frames ? frameAt(frames.info, preview.seconds) : null);
	// A side panel opening or closing: the player eases --side (the panel's width) and the dock's width and middle
	// follow it frame by frame. The dock's own easing stays off meanwhile, or it would trail behind and clip the row.
	let sliding = $state(false);
	let sideWas: boolean | undefined;
	$effect(() => {
		const side = episodesOpen || !!panel;
		if (sideWas === undefined || side === sideWas) {
			sideWas = side;
			return;
		}
		sideWas = side;
		sliding = true;
		const t = setTimeout(() => (sliding = false), 650);
		return () => clearTimeout(t);
	});
	// Beside a panel on a narrower screen (a tablet, a foldable's inner screen) one row has no room: everything but the
	// bar takes about 580px (a show's Episodes button 40 more), and the bar should keep 160px. There the dock takes the
	// upright phone's two rows (H1) while the panel is open.
	const PANEL_W = 392;
	let vw = $state(typeof window === 'undefined' ? 0 : window.innerWidth);
	const tight = $derived(vw > 640 && Math.min(1000, vw - 32 - PANEL_W) < (onepisodes ? 740 : 700) && (episodesOpen || !!panel));
	// Closing the panel from two rows (design V2, Glide): the row goes straight to one row at the width the dock grows
	// to, and each control glides from its two-row place to its one-row place while the frame's width and height ease
	// together (FLIP: where it was, where it lands, a transform between). Only the controls move, never the video.
	let rowEl = $state<HTMLDivElement>();
	let gliding = $state(false);
	let from: Map<Element, DOMRect> | null = null;
	let wasTight = false;
	const GLIDE_MS = 600;
	const parts = () => (rowEl ? [...rowEl.querySelectorAll<HTMLElement>('.b, .seekbar, .time')] : []);
	$effect.pre(() => {
		const now = tight;
		if (wasTight && !now && rowEl && !matchMedia('(prefers-reduced-motion: reduce)').matches) from = new Map(parts().map((el) => [el, el.getBoundingClientRect()]));
		wasTight = now;
	});
	$effect(() => {
		void tight;
		const was = from;
		if (!was) return;
		from = null;
		gliding = true;
		requestAnimationFrame(() => {
			const easing = 'cubic-bezier(.2, .8, .2, 1)';
			for (const el of parts()) {
				const a = was.get(el);
				const b = el.getBoundingClientRect();
				if (!b.width) continue;
				if (!a?.width) {
					el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: GLIDE_MS / 2, delay: GLIDE_MS / 3, easing: 'ease', fill: 'backwards' });
					continue;
				}
				const sx = el.classList.contains('seekbar') ? a.width / b.width : 1;
				el.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scaleX(${sx})`, transformOrigin: 'left top' }, { transform: 'none', transformOrigin: 'left top' }], { duration: GLIDE_MS, easing });
			}
		});
		const t = setTimeout(() => (gliding = false), GLIDE_MS + 50);
		return () => clearTimeout(t);
	});
</script>

<svelte:window bind:innerWidth={vw} />
<div class="dockbox" class:tight data-dock-tight={tight || undefined}>
<div class="dock" class:stub class:quiet class:sliding class:gliding role="group" aria-label={t('mediaservers.player.controls')} style:--stub-w="{stubW}px" data-testid="player-dock">
	<div class="row" class:skipping={!!skip} inert={stub} bind:this={rowEl} bind:clientWidth={rowW} style:--slot-w="{skip ? btnW + 12 : 0}px">
		<span class="lead" bind:clientWidth={leadW}>
			<button type="button" class="b main" aria-label={t(media.playing ? 'mediaservers.player.pause' : 'mediaservers.player.play')} title={t(media.playing ? 'mediaservers.player.pause' : 'mediaservers.player.play')} onclick={() => media.toggle()} data-testid="player-toggle"><PlayerIcon name={media.playing ? 'pause' : 'play'} /></button>
			<button type="button" class="b skip" aria-label={t('mediaservers.player.back10', { n: SKIP })} title={t('mediaservers.player.back10', { n: SKIP })} onclick={() => media.skip(-SKIP)} data-testid="player-back"><PlayerIcon name="back10" size={26} /></button>
			<button type="button" class="b skip" aria-label={t('mediaservers.player.forward10', { n: SKIP })} title={t('mediaservers.player.forward10', { n: SKIP })} onclick={() => media.skip(SKIP)} data-testid="player-forward"><PlayerIcon name="forward10" size={26} /></button>
			<span class="time" data-testid="player-time">{fmt(media.time)}</span>
		</span>
		{#if skip}<span class="slot" bind:this={slot} style:width="{btnW}px" aria-hidden="true"></span>{/if}
		<span class="seekbar"><PlayerScrub time={media.time} length={media.length} buffered={media.buffered} {marks} onseek={(s) => media.seek(s)} onpreview={(p) => (preview = p)} /></span>
		<span class="time left" aria-label={t('mediaservers.player.timeLeft', { time: fmt(left) })} data-testid="player-left">−{fmt(left)}</span>
		<span class="vol" data-testid="player-vol">
			<button type="button" class="b" aria-label={t(media.muted ? 'mediaservers.player.unmute' : 'mediaservers.player.mute')} title={t(media.muted ? 'mediaservers.player.unmute' : 'mediaservers.player.mute')} onclick={() => media.toggleMute()} data-testid="player-mute"><PlayerIcon name={volIcon} /></button>
			<input type="range" min="0" max="1" step="0.05" value={media.muted ? 0 : media.volume} aria-label={t('mediaservers.player.volume')} oninput={(e) => media.setVolume(Number(e.currentTarget.value))} style:--v="{(media.muted ? 0 : media.volume) * 100}%" data-testid="player-volume" />
		</span>
		{#if onepisodes}
			<button type="button" class="b" class:on={episodesOpen} aria-label={t('mediaservers.player.episodes')} title={t('mediaservers.player.episodes')} aria-expanded={episodesOpen} onclick={onepisodes} data-testid="player-episodes-button"><PlayerIcon name="episodes" /></button>
		{/if}
		{#if onsubtitles}
			<button type="button" class="b" class:on={panel === 'subtitles'} aria-label={t('mediaservers.player.subsAndAudio')} title={t('mediaservers.player.subsAndAudio')} aria-expanded={panel === 'subtitles'} onclick={onsubtitles} data-testid="player-subtitles-button"><PlayerIcon name="subtitles" /></button>
		{/if}
		{#if onsettings}
			<button type="button" class="b" class:on={panel === 'settings'} aria-label={warn ? t('mediaservers.player.settingsWarn') : t('mediaservers.player.settings')} title={warn ? t('mediaservers.player.settingsWarn') : t('mediaservers.player.settings')} aria-expanded={panel === 'settings'} onclick={onsettings} data-testid="player-settings-button"><PlayerIcon name="settings" />{#if warn}<span class="warn-dot" data-testid="player-warn-dot"></span>{/if}</button>
		{/if}
		{#if media.canPip}
			<button type="button" class="b pip" class:on={media.pip} aria-label={t(media.pip ? 'mediaservers.player.pipBack' : 'mediaservers.player.pip')} title={t(media.pip ? 'mediaservers.player.pipBack' : 'mediaservers.player.pip')} onclick={() => media.togglePip()} data-testid="player-pip"><PlayerIcon name={media.pip ? 'pipBack' : 'pip'} /></button>
		{/if}
		<button type="button" class="b" aria-label={t(media.full ? 'mediaservers.player.exitFull' : 'mediaservers.player.full')} title={t(media.full ? 'mediaservers.player.exitFull' : 'mediaservers.player.full')} onclick={() => media.toggleFull(root)} data-testid="player-full"><PlayerIcon name={media.full ? 'exitFull' : 'full'} /></button>
	</div>
	{#if skip}
		<span class="lab" bind:clientWidth={labW} aria-hidden={!stub} data-testid="player-skip-left">{t(leftWords, { time: fmt(Math.max(0, skip.to - media.time)) })}</span>
		<button type="button" class="skipb" bind:offsetWidth={btnW} style:left="{btnLeft}px" style:top="{stub ? 12 : slotY}px" onclick={() => onskip?.(stub)} data-testid="player-skip">
			<span class="fill" style:width="{through(skip, media.time) * 100}%"></span>
			<span class="words">{t(skipWords)}</span>
		</button>
	{/if}
</div>
{#if preview && !stub}
	<span class="peek" style:left="clamp({FRAME_W / 2 + 8}px, {preview.x}px, calc(100% - {FRAME_W / 2 + 8}px))" aria-hidden="true" data-testid="player-scrub-tip">
		{#if frame && frames}<span class="pic" style:width="{frame.width}px" style:height="{frame.height}px" style:background-image="url({frames.url(frame.tile)})" style:background-size="{frame.sheetW}px {frame.sheetH}px" style:background-position="{frame.x}px {frame.y}px" data-testid="player-frame"></span>{/if}
		<span class="when">{fmt(preview.seconds)}{#if preview.mark}{' · '}{t(markWords[preview.mark])}{/if}</span>
	</span>
{/if}
</div>

<style>
	/* The dock is as wide as the player's free width allows (the dock-wrap is the container; an open side panel
	   narrows it). It is a fixed-height frame whose width eases between the full row and the stub; the row keeps its own
	   width inside it, centred, so nothing reflows while the frame narrows. */
	/* Where the dock sits and how tall it is, shared with the bubble over the bar, which lies just above it. */
	.dockbox { display: contents; --dock-b: calc(env(safe-area-inset-bottom, 0px) + 28px); --dock-h: 62px; }
	.dock { --w-full: min(1000px, calc(100cqw - 32px)); --w: min(1000px, calc(100cqw - 32px - var(--side, 0px))); --ease: cubic-bezier(.2, .8, .2, 1); position: absolute; left: calc(50% - var(--side, 0px) / 2); bottom: var(--dock-b); transform: translateX(-50%); width: var(--w); height: var(--dock-h); box-sizing: border-box; overflow: hidden; border-radius: 999px; background: rgb(18 18 26 / 74%); border: 1px solid rgb(255 255 255 / 12%); color: #fff; transition: width 0.6s var(--ease), height 0.6s var(--ease), border-radius 0.6s var(--ease); }
	.dock.stub { width: var(--stub-w); }
	.dock.quiet, .dock.quiet .row, .dock.quiet .skipb, .dock.quiet .lab { transition: none; }
	/* Only the width's own easing stops (it follows --side); the height and corners keep easing, as the dock takes two
	   rows or goes back to one. */
	.dock.sliding { transition: height 0.6s var(--ease), border-radius 0.6s var(--ease); }
	.dock.sliding .skipb { transition: none; }
	/* Gliding back to one row (V2): the row already has the width the dock grows to, so each control lands where it
	   stays (the frame clips what is still outside it). */
	.gliding .row { width: calc(var(--w-full) - 2px); }
	.row { position: absolute; top: 0; bottom: 0; left: 50%; transform: translateX(-50%); width: calc(var(--w) - 2px); box-sizing: border-box; display: flex; align-items: center; gap: 6px; padding: 8px 14px 8px 8px; transition: opacity 0.18s 0.12s; }
	.row, .lab { will-change: opacity; }
	.stub .row { opacity: 0; transition: opacity 0.18s; }
	.lead { flex: none; display: flex; align-items: center; gap: 6px; }
	.slot { flex: none; height: 36px; }
	/* Not ".bar": the app has a global .bar (a 4px progress strip that clips). */
	.seekbar { flex: 1 1 auto; min-width: 60px; display: flex; align-items: center; }
	.b { flex: none; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; }
	.b:hover, .b.on { background: rgb(255 255 255 / 14%); }
	.b:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.main { background: #fff; color: #111; }
	.main:hover { background: rgb(255 255 255 / 86%); }
	.time { flex: none; margin: 0 6px; font: 500 13px/1 var(--font-ui); font-variant-numeric: tabular-nums; }
	.left { color: rgb(255 255 255 / 75%); }
	.vol { flex: none; display: flex; align-items: center; }
	/* The volume slider opens beside the button on hover or keyboard focus. */
	.vol input { width: 0; margin: 0; opacity: 0; transition: width 0.18s, opacity 0.18s, margin 0.18s; appearance: none; -webkit-appearance: none; height: 4px; border-radius: 999px; background: linear-gradient(to right, #fff var(--v), rgb(255 255 255 / 28%) var(--v)); cursor: pointer; }
	.vol:hover input, .vol:focus-within input { width: 80px; margin: 0 8px 0 2px; opacity: 1; }
	.vol input::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: #fff; border: 0; }
	.vol input::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: #fff; border: 0; }
	.vol input:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	/* Skip: L5's outlined pill, in capitals, filling from the left as the part runs. */
	.skipb { position: absolute; top: 12px; height: 36px; box-sizing: border-box; padding: 0 18px; border: 1.5px solid rgb(255 255 255 / 85%); border-radius: 999px; overflow: hidden; background: rgb(0 0 0 / 18%); color: #fff; cursor: pointer; font: 700 12px/1 var(--font-ui); letter-spacing: .12em; text-transform: uppercase; white-space: nowrap; transition: left 0.6s var(--ease), background 0.15s; }
	.skipb:hover { background: rgb(255 255 255 / 12%); }
	.skipb:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.fill { position: absolute; left: 0; top: 0; bottom: 0; background: rgb(255 255 255 / 18%); transition: width 0.25s linear; }
	.words { position: relative; }
	.lab { position: absolute; left: 18px; top: 50%; transform: translateY(-50%); white-space: nowrap; color: rgb(255 255 255 / 75%); font: 500 13px/1 var(--font-ui); font-variant-numeric: tabular-nums; opacity: 0; pointer-events: none; transition: opacity 0.18s; }
	.stub .lab { opacity: 1; transition: opacity 0.18s 0.45s; }
	/* H1, an upright phone: the frame holds two rows; the bar and its times on top, the buttons spread below. The
	   lead's parts join the row's wrap, Skip waits between the two times, and the stub stays one row high. */
	@media (max-width: 640px) {
		.dockbox { --dock-b: calc(env(safe-area-inset-bottom, 0px) + 24px); --dock-h: 118px; }
		.dock { --w: calc(100cqw - 32px); border-radius: 26px; transition: width 0.6s var(--ease), height 0.6s var(--ease), border-radius 0.6s var(--ease); }
		.dock.stub { height: 62px; border-radius: 999px; }
		.row { flex-wrap: wrap; align-content: center; justify-content: space-between; row-gap: 0; column-gap: 0; padding: 10px 10px 8px; }
		.lead { display: contents; }
		.b { order: 3; }
		.seekbar { order: 1; flex: 0 0 100%; padding: 0 6px; box-sizing: border-box; }
		.time { order: 2; flex: 0 0 calc((100% - var(--slot-w)) / 2); margin: 2px 0 6px; padding: 0 6px; box-sizing: border-box; font-size: 12px; color: rgb(255 255 255 / 80%); }
		.left { text-align: right; }
		.slot { order: 2; height: 36px; margin: 0 6px 6px; }
		.vol, .pip { display: none; }
		/* The slot sits in the middle of the times' line, so Skip is centred there by itself (no measuring). */
		.dock:not(.stub) .skipb { left: 50% !important; top: 31px !important; translate: -50% 0; }
	}
	/* H4, a phone turned sideways: one smaller row, close to the bottom edge. */
	@media (max-height: 500px) and (min-width: 641px) {
		.dockbox { --dock-b: calc(env(safe-area-inset-bottom, 0px) + 16px); --dock-h: 56px; }
		.dock { --w-full: calc(100cqw - 32px); --w: calc(100cqw - 32px - var(--side, 0px)); }
		.row { gap: 2px; padding: 5px 8px 5px 5px; }
		.lead { gap: 2px; }
		.time { margin: 0 6px; font-size: 12px; }
		.skipb { top: 9px; }
		.vol, .pip { display: none; }
	}
	/* Tight (beside a panel with no room for one row): H1's two rows; the frame's height eases with its width. */
	.dockbox.tight { --dock-h: 118px; }
	.tight .dock { border-radius: 26px; }
	.tight .row { flex-wrap: wrap; align-content: center; justify-content: space-between; row-gap: 0; column-gap: 0; padding: 10px 10px 8px; }
	.tight .lead { display: contents; }
	.tight .b { order: 3; }
	.tight .seekbar { order: 1; flex: 0 0 100%; padding: 0 6px; box-sizing: border-box; }
	.tight .time { order: 2; flex: 0 0 calc((100% - var(--slot-w)) / 2); margin: 2px 0 6px; padding: 0 6px; box-sizing: border-box; font-size: 12px; color: rgb(255 255 255 / 80%); }
	.tight .left { text-align: right; }
	.tight .slot { order: 2; height: 36px; margin: 0 6px 6px; }
	/* Volume stays out (the device's buttons do it); Picture in picture fits. */
	.tight .vol { display: none; }
	.tight .dock:not(.stub) .skipb { left: 50% !important; top: 31px !important; translate: -50% 0; }
	/* The bubble: above the dock, outside its frame (the frame clips), over the pointer or the knob. */
	.peek { position: absolute; z-index: 1; bottom: calc(var(--dock-b) + var(--dock-h) + 10px); transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; }
	.pic { display: block; border-radius: 8px; border: 1px solid rgb(255 255 255 / 30%); background-color: #000; background-repeat: no-repeat; box-shadow: 0 6px 24px rgb(0 0 0 / 55%); }
	.when { padding: 3px 8px; border-radius: 6px; background: rgb(0 0 0 / 78%); color: #fff; font: 600 12px/1.3 var(--font-ui); font-variant-numeric: tabular-nums; white-space: nowrap; }
	@media (pointer: coarse) { .vol input { display: none; } }
	@media (prefers-reduced-motion: reduce) { .dock, .row, .skipb, .lab, .fill, .vol input { transition: none; } }
	/* A stream warning not yet seen (player-notices.ts): an amber dot on Settings, which opens on Info. */
	.b { position: relative; }
	.warn-dot { position: absolute; top: 7px; right: 7px; width: 9px; height: 9px; border-radius: 50%; background: #ffb224; box-shadow: 0 0 0 2px #12121a; }
</style>
