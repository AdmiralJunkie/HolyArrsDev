<script lang="ts">
	// HolyArrsDev: the player's controls, design B (the Floating dock): one frosted pill along the bottom with
	// Play/Pause (white), back and forward 10 seconds, the time played, the progress bar, the time left, Volume
	// (a slider opens beside it on hover), Picture in picture where the browser has it (P1), and Full screen.
	// Episodes, Subtitles and Settings join it with their panels.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import PlayerIcon from './PlayerIcon.svelte';
	import PlayerScrub from './PlayerScrub.svelte';
	import { fmt, SKIP } from './player-controls.ts';
	import type { PlayerMedia } from './player-media.svelte.ts';

	let { media, root }: { media: PlayerMedia; root: HTMLElement | undefined } = $props();

	const left = $derived(Math.max(0, media.length - media.time));
	const volIcon = $derived(media.muted || media.volume === 0 ? 'muted' : media.volume < 0.5 ? 'volumeLow' : 'volume');
</script>

<div class="dock" role="group" aria-label={t('mediaservers.player.controls')} data-testid="player-dock">
	<button type="button" class="b main" aria-label={t(media.playing ? 'mediaservers.player.pause' : 'mediaservers.player.play')} title={t(media.playing ? 'mediaservers.player.pause' : 'mediaservers.player.play')} onclick={() => media.toggle()} data-testid="player-toggle"><PlayerIcon name={media.playing ? 'pause' : 'play'} /></button>
	<button type="button" class="b skip" aria-label={t('mediaservers.player.back10', { n: SKIP })} title={t('mediaservers.player.back10', { n: SKIP })} onclick={() => media.skip(-SKIP)} data-testid="player-back"><PlayerIcon name="back10" size={26} /></button>
	<button type="button" class="b skip" aria-label={t('mediaservers.player.forward10', { n: SKIP })} title={t('mediaservers.player.forward10', { n: SKIP })} onclick={() => media.skip(SKIP)} data-testid="player-forward"><PlayerIcon name="forward10" size={26} /></button>
	<span class="time" data-testid="player-time">{fmt(media.time)}</span>
	<PlayerScrub time={media.time} length={media.length} buffered={media.buffered} onseek={(s) => media.seek(s)} />
	<span class="time left" aria-label={t('mediaservers.player.timeLeft', { time: fmt(left) })} data-testid="player-left">−{fmt(left)}</span>
	<span class="vol">
		<button type="button" class="b" aria-label={t(media.muted ? 'mediaservers.player.unmute' : 'mediaservers.player.mute')} title={t(media.muted ? 'mediaservers.player.unmute' : 'mediaservers.player.mute')} onclick={() => media.toggleMute()} data-testid="player-mute"><PlayerIcon name={volIcon} /></button>
		<input type="range" min="0" max="1" step="0.05" value={media.muted ? 0 : media.volume} aria-label={t('mediaservers.player.volume')} oninput={(e) => media.setVolume(Number(e.currentTarget.value))} style:--v="{(media.muted ? 0 : media.volume) * 100}%" data-testid="player-volume" />
	</span>
	{#if media.canPip}
		<button type="button" class="b" class:on={media.pip} aria-label={t(media.pip ? 'mediaservers.player.pipBack' : 'mediaservers.player.pip')} title={t(media.pip ? 'mediaservers.player.pipBack' : 'mediaservers.player.pip')} onclick={() => media.togglePip()} data-testid="player-pip"><PlayerIcon name={media.pip ? 'pipBack' : 'pip'} /></button>
	{/if}
	<button type="button" class="b" aria-label={t(media.full ? 'mediaservers.player.exitFull' : 'mediaservers.player.full')} title={t(media.full ? 'mediaservers.player.exitFull' : 'mediaservers.player.full')} onclick={() => media.toggleFull(root)} data-testid="player-full"><PlayerIcon name={media.full ? 'exitFull' : 'full'} /></button>
</div>

<style>
	.dock { position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom, 0px) + 28px); transform: translateX(-50%); width: min(1000px, calc(100% - 32px)); box-sizing: border-box; display: flex; align-items: center; gap: 6px; padding: 8px 14px 8px 8px; border-radius: 999px; background: rgb(18 18 26 / 58%); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); border: 1px solid rgb(255 255 255 / 12%); color: #fff; }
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
	/* Narrow screens keep the essentials until the phone layout (H1) comes. */
	@media (max-width: 640px) { .dock { gap: 2px; padding-right: 8px; } .time, .vol { display: none; } }
	@media (pointer: coarse) { .vol input { display: none; } }
	@media (prefers-reduced-motion: reduce) { .vol input { transition: none; } }
</style>
