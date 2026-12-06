<script lang="ts">
	// HolyArrsDev: the end of an episode (design G2 with Cancel). The finished episode shrinks to a window top left
	// (the player moves the video itself; this screen leaves its place: windowW by windowH), with the show and
	// episode under it and, while its credits still roll, Watch the credits. The next episode fills the rest: its
	// still with a countdown ring, its name, length and overview, Play now, Episodes (a round button: the Episodes
	// panel) and Cancel (back to the show's page).
	// Narrow screens have no window: the next episode alone.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { sized } from '#lib/core/tmdb-image.ts';
	import { runtimeWords } from '#lib/ui/TitleHero.svelte';
	import PlayerIcon from './PlayerIcon.svelte';
	import { epCode, epLine, type Episode } from './player-api.ts';
	import type { EpisodeArt } from './player-art.svelte.ts';

	let {
		show,
		now,
		ep,
		art,
		fallback,
		count,
		total,
		early,
		windowW,
		windowH,
		onplay,
		oncancel,
		oncredits,
		onepisodes
	}: {
		show: string;
		now: Episode | null;
		ep: Episode;
		art: EpisodeArt;
		fallback: string | null;
		count: number;
		total: number;
		early: boolean;
		windowW: number;
		windowH: number;
		onplay: () => void;
		oncancel: () => void;
		oncredits: () => void;
		onepisodes?: () => void;
	} = $props();

	const pic = $derived(art.still ?? fallback);
	let bad = $state(false);
	$effect(() => {
		void pic;
		bad = false;
	});
	// The ring empties as the seconds run out.
	const R = 44;
	const C = 2 * Math.PI * R;
	const left = $derived(total > 0 ? Math.max(0, Math.min(1, count / total)) : 0);
	const meta = $derived([runtimeWords(art.runtime), art.overview ?? ''].filter(Boolean).join(' · '));
	let playBtn = $state<HTMLButtonElement>();
	$effect(() => {
		playBtn?.focus();
	});
</script>

<div class="end" class:wide={windowW > 0} style:--ww="{windowW}px" style:--wh="{windowH}px" role="group" aria-label={t('mediaservers.player.upNext')} data-testid="player-up-next">
	{#if windowW > 0}
		<div class="was">
			<span class="was-name" dir="auto">{show}{#if now} · {epLine(now)}{/if}</span>
			{#if early}<button type="button" class="ghost" onclick={oncredits} data-testid="player-credits"><PlayerIcon name="back" size={16} />{t('mediaservers.player.watchCredits')}</button>{/if}
		</div>
	{/if}
	<div class="next">
		<small>{t('mediaservers.player.upNext')}</small>
		<div class="still">
			{#if pic && !bad}<img src={sized(pic, 'backdrop', 780)} alt="" decoding="async" onerror={() => (bad = true)} />{/if}
			<span class="ring" role="timer" aria-label={t('mediaservers.player.playingIn', { n: count })}>
				<svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r={R} class="bg" /><circle cx="48" cy="48" r={R} class="fg" stroke-dasharray="{C} {C}" stroke-dashoffset={C * (1 - left)} /></svg>
				<span class="n" aria-hidden="true">{count}<span>{t('mediaservers.player.seconds')}</span></span>
			</span>
		</div>
		<b dir="auto">{epCode(ep)}{#if ep.name} · {ep.name}{/if}</b>
		{#if meta}<p class="meta" dir="auto">{meta}</p>{/if}
		<div class="buttons">
			<button bind:this={playBtn} type="button" class="play" onclick={onplay} data-testid="player-play-now"><PlayerIcon name="play" size={20} />{t('mediaservers.player.playNow')}</button>
			{#if onepisodes}<button type="button" class="ghost round" aria-label={t('mediaservers.player.episodes')} title={t('mediaservers.player.episodes')} onclick={onepisodes} data-testid="player-end-episodes"><PlayerIcon name="episodes" size={22} /></button>{/if}
			<button type="button" class="ghost big" aria-label={t('mediaservers.player.endCancelLabel')} onclick={oncancel} data-testid="player-stay"><PlayerIcon name="back" size={18} />{t('mediaservers.player.endCancel')}</button>
			{#if !windowW && early}<button type="button" class="ghost big" onclick={oncredits} data-testid="player-credits">{t('mediaservers.player.watchCredits')}</button>{/if}
		</div>
	</div>
</div>

<style>
	.end { position: absolute; inset: 0; z-index: 1; display: flex; align-items: center; padding: 24px; box-sizing: border-box; background: radial-gradient(120% 90% at 75% 40%, #2a1f2e, #0b0c12 70%); color: #fff; animation: in 0.35s ease both; }
	.end.wide { padding: 48px 48px 48px calc(48px + var(--ww) + 56px); }
	@keyframes in { from { opacity: 0; } }
	.was { position: absolute; left: 48px; top: calc(48px + var(--wh) + 14px); width: var(--ww); display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
	.was-name { font: 400 14px/1.4 var(--font-ui); opacity: 0.75; }
	.next { flex: 1; min-width: 0; max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
	small { font: 500 13px/1.3 var(--font-ui); letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.75; }
	.still { position: relative; width: 100%; aspect-ratio: 16 / 9; max-height: 52vh; border-radius: 16px; overflow: hidden; background: rgb(255 255 255 / 6%); }
	.still img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.ring { position: absolute; left: 50%; top: 50%; width: 96px; height: 96px; transform: translate(-50%, -50%); display: grid; place-items: center; }
	.ring svg { position: absolute; inset: 0; transform: rotate(-90deg); }
	.ring circle { fill: none; stroke-width: 3; }
	.ring .bg { fill: rgb(0 0 0 / 45%); stroke: rgb(255 255 255 / 28%); }
	.ring .fg { stroke: #fff; stroke-linecap: round; transition: stroke-dashoffset 1s linear; }
	.n { position: relative; display: flex; flex-direction: column; align-items: center; font: 700 28px/1 var(--font-ui); font-variant-numeric: tabular-nums; }
	.n span { font: 500 11px/1.3 var(--font-ui); opacity: 0.8; }
	b { font: 700 30px/1.2 var(--font-ui); }
	.meta { margin: 0; font: 400 14px/1.5 var(--font-ui); opacity: 0.75; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.buttons { display: flex; flex-wrap: wrap; gap: 10px; }
	.play { display: inline-flex; align-items: center; gap: 6px; height: 44px; padding: 0 20px 0 14px; border: 0; border-radius: 999px; background: #fff; color: #111; font: 600 15px/1 var(--font-ui); cursor: pointer; }
	.play:hover { background: rgb(255 255 255 / 86%); }
	.ghost { display: inline-flex; align-items: center; gap: 4px; height: 34px; padding: 0 14px 0 10px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 999px; background: rgb(255 255 255 / 10%); color: #fff; font: 500 13px/1 var(--font-ui); cursor: pointer; }
	.ghost.big { height: 44px; padding: 0 16px 0 10px; font-size: 15px; }
	.ghost.round { width: 44px; height: 44px; padding: 0; justify-content: center; }
	.ghost:hover { background: rgb(255 255 255 / 18%); }
	.play:focus-visible, .ghost:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	@media (max-width: 640px) { b { font-size: 22px; } .ring { width: 72px; height: 72px; } .n { font-size: 22px; } }
	@media (prefers-reduced-motion: reduce) { .end { animation: none; } .ring .fg { transition: none; } }
</style>
