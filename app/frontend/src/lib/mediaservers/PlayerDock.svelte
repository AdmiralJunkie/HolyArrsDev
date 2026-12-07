<script lang="ts">
	// HolyArrsDev: the player's controls, design B (the Floating dock): one frosted pill along the bottom with
	// Play/Pause (white), back and forward 10 seconds, the time played, the progress bar, the time left, Volume
	// (a slider opens beside it on hover), Picture in picture where the browser has it (P1), and Full screen.
	// A show's dock has Episodes (E1) after Volume, which opens the Episodes panel. Subtitles and audio (CC) and
	// Settings follow it: both open the Settings panel, on Subtitles and on Quality (step 4).
	// During an intro or a recap a Skip button sits after the time played (K3 with L5's outlined pill, filling as
	// the part runs). stub: the controls are hidden, so the dock shrinks to just that button with the time left in
	// the part beside it (L2); the button slides along as the dock narrows, and back as it grows.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import PlayerIcon from './PlayerIcon.svelte';
	import PlayerScrub from './PlayerScrub.svelte';
	import { fmt, SKIP } from './player-controls.ts';
	import type { PlayerMedia } from './player-media.svelte.ts';
	import { through, type Part } from './player-skip.ts';

	let { media, root, marks = [], skip = null, stub = false, quiet = false, onskip, onepisodes, episodesOpen = false, onsubtitles, onsettings, panel = null }: { media: PlayerMedia; root: HTMLElement | undefined; marks?: Part[]; skip?: Part | null; stub?: boolean; quiet?: boolean; onskip?: () => void; onepisodes?: () => void; episodesOpen?: boolean; onsubtitles?: () => void; onsettings?: () => void; panel?: 'subtitles' | 'settings' | null } = $props();

	const left = $derived(Math.max(0, media.length - media.time));
	const volIcon = $derived(media.muted || media.volume === 0 ? 'muted' : media.volume < 0.5 ? 'volumeLow' : 'volume');

	// Measured: the controls before the Skip button, the button itself and the words beside it in the stub.
	let leadW = $state(0);
	let btnW = $state(0);
	let labW = $state(0);
	let slot = $state<HTMLSpanElement>();
	let slotX = $state(0);
	$effect(() => {
		void leadW;
		void btnW;
		slotX = slot?.offsetLeft ?? 0;
	});
	// The stub's width (border, padding, words, gap, button, padding) and where the button sits in each shape.
	const stubW = $derived(2 + 18 + labW + 10 + btnW + 8);
	const btnLeft = $derived(stub ? stubW - 2 - 8 - btnW : slotX);
	const skipWords = $derived(skip?.kind === 'recap' ? 'mediaservers.player.skipRecap' : 'mediaservers.player.skipIntro');
	const leftWords = $derived(skip?.kind === 'recap' ? 'mediaservers.player.recapLeft' : 'mediaservers.player.introLeft');
</script>

<div class="dock" class:stub class:quiet role="group" aria-label={t('mediaservers.player.controls')} style:--stub-w="{stubW}px" data-testid="player-dock">
	<div class="row" class:skipping={!!skip} inert={stub}>
		<span class="lead" bind:clientWidth={leadW}>
			<button type="button" class="b main" aria-label={t(media.playing ? 'mediaservers.player.pause' : 'mediaservers.player.play')} title={t(media.playing ? 'mediaservers.player.pause' : 'mediaservers.player.play')} onclick={() => media.toggle()} data-testid="player-toggle"><PlayerIcon name={media.playing ? 'pause' : 'play'} /></button>
			<button type="button" class="b skip" aria-label={t('mediaservers.player.back10', { n: SKIP })} title={t('mediaservers.player.back10', { n: SKIP })} onclick={() => media.skip(-SKIP)} data-testid="player-back"><PlayerIcon name="back10" size={26} /></button>
			<button type="button" class="b skip" aria-label={t('mediaservers.player.forward10', { n: SKIP })} title={t('mediaservers.player.forward10', { n: SKIP })} onclick={() => media.skip(SKIP)} data-testid="player-forward"><PlayerIcon name="forward10" size={26} /></button>
			<span class="time" data-testid="player-time">{fmt(media.time)}</span>
		</span>
		{#if skip}<span class="slot" bind:this={slot} style:width="{btnW}px" aria-hidden="true"></span>{/if}
		<PlayerScrub time={media.time} length={media.length} buffered={media.buffered} {marks} onseek={(s) => media.seek(s)} />
		<span class="time left" aria-label={t('mediaservers.player.timeLeft', { time: fmt(left) })} data-testid="player-left">−{fmt(left)}</span>
		<span class="vol">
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
			<button type="button" class="b" class:on={panel === 'settings'} aria-label={t('mediaservers.player.settings')} title={t('mediaservers.player.settings')} aria-expanded={panel === 'settings'} onclick={onsettings} data-testid="player-settings-button"><PlayerIcon name="settings" /></button>
		{/if}
		{#if media.canPip}
			<button type="button" class="b" class:on={media.pip} aria-label={t(media.pip ? 'mediaservers.player.pipBack' : 'mediaservers.player.pip')} title={t(media.pip ? 'mediaservers.player.pipBack' : 'mediaservers.player.pip')} onclick={() => media.togglePip()} data-testid="player-pip"><PlayerIcon name={media.pip ? 'pipBack' : 'pip'} /></button>
		{/if}
		<button type="button" class="b" aria-label={t(media.full ? 'mediaservers.player.exitFull' : 'mediaservers.player.full')} title={t(media.full ? 'mediaservers.player.exitFull' : 'mediaservers.player.full')} onclick={() => media.toggleFull(root)} data-testid="player-full"><PlayerIcon name={media.full ? 'exitFull' : 'full'} /></button>
	</div>
	{#if skip}
		<span class="lab" bind:clientWidth={labW} aria-hidden={!stub} data-testid="player-skip-left">{t(leftWords, { time: fmt(Math.max(0, skip.to - media.time)) })}</span>
		<button type="button" class="skipb" bind:offsetWidth={btnW} style:left="{btnLeft}px" onclick={() => onskip?.()} data-testid="player-skip">
			<span class="fill" style:width="{through(skip, media.time) * 100}%"></span>
			<span class="words">{t(skipWords)}</span>
		</button>
	{/if}
</div>

<style>
	/* The dock is as wide as the player's free width allows (the dock-wrap is the container; an open side panel
	   narrows it). It is a fixed-height frame whose width eases between the full row and the stub; the row keeps its own
	   width inside it, centred, so nothing reflows while the frame narrows. */
	.dock { --w: min(1000px, calc(100cqw - 32px)); --ease: cubic-bezier(.2, .8, .2, 1); position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom, 0px) + 28px); transform: translateX(-50%); width: var(--w); height: 62px; box-sizing: border-box; overflow: hidden; border-radius: 999px; background: rgb(18 18 26 / 58%); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); border: 1px solid rgb(255 255 255 / 12%); color: #fff; transition: width 0.6s var(--ease); }
	.dock.stub { width: var(--stub-w); }
	.dock.quiet, .dock.quiet .row, .dock.quiet .skipb, .dock.quiet .lab { transition: none; }
	.row { position: absolute; top: 0; bottom: 0; left: 50%; transform: translateX(-50%); width: calc(var(--w) - 2px); box-sizing: border-box; display: flex; align-items: center; gap: 6px; padding: 8px 14px 8px 8px; transition: opacity 0.18s 0.12s; }
	.stub .row { opacity: 0; transition: opacity 0.18s; }
	.lead { flex: none; display: flex; align-items: center; gap: 6px; }
	.slot { flex: none; height: 36px; }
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
	/* Narrow screens keep the essentials until the phone layout (H1) comes. */
	@media (max-width: 640px) { .row { gap: 2px; padding-right: 8px; } .lead { gap: 2px; } .time, .vol, .skipping .skip { display: none; } }
	@media (pointer: coarse) { .vol input { display: none; } }
	@media (prefers-reduced-motion: reduce) { .dock, .row, .skipb, .lab, .fill, .vol input { transition: none; } }
</style>
