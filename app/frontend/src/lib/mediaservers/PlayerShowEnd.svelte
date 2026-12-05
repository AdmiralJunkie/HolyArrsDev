<script lang="ts">
	// HolyArrsDev: the end of a show (design G4): its last episode is over, so a card bottom right says I've finished
	// it, counts down to closing the player, and offers Back to the show now and, while the credits still roll,
	// Watch the credits.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import PlayerIcon from './PlayerIcon.svelte';

	let { show, count, early, onback, oncredits }: { show: string; count: number; early: boolean; onback: () => void; oncredits: () => void } = $props();

	let backBtn = $state<HTMLButtonElement>();
	$effect(() => {
		backBtn?.focus();
	});
</script>

<div class="show-end" role="group" aria-label={t('mediaservers.player.lastEpisode')} data-testid="player-show-end">
	<small>{t('mediaservers.player.lastEpisode')}</small>
	<b dir="auto">{t('mediaservers.player.finished', { title: show })}</b>
	<span class="count" role="timer" aria-live="off">{t('mediaservers.player.closingIn', { n: count })}</span>
	<div class="buttons">
		<button bind:this={backBtn} type="button" class="back" onclick={onback} data-testid="player-back-to-show">{t('mediaservers.player.backToShow')}</button>
		{#if early}<button type="button" class="ghost" onclick={oncredits} data-testid="player-credits"><PlayerIcon name="back" size={16} />{t('mediaservers.player.watchCredits')}</button>{/if}
	</div>
</div>

<style>
	.show-end { position: absolute; right: 24px; bottom: calc(env(safe-area-inset-bottom, 0px) + 112px); z-index: 1; width: 360px; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px; padding: 16px; border-radius: 18px; background: rgb(18 18 26 / 58%); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); border: 1px solid rgb(255 255 255 / 12%); color: #fff; }
	small { font: 500 12px/1.3 var(--font-ui); letter-spacing: 0.06em; text-transform: uppercase; opacity: 0.75; }
	b { font: 600 17px/1.3 var(--font-ui); }
	.count { font: 400 13px/1.4 var(--font-ui); opacity: 0.72; font-variant-numeric: tabular-nums; }
	.buttons { display: flex; flex-wrap: wrap; gap: 8px; }
	.back { height: 34px; padding: 0 14px; border: 0; border-radius: 999px; background: #fff; color: #111; font: 600 13px/1 var(--font-ui); cursor: pointer; }
	.back:hover { background: rgb(255 255 255 / 86%); }
	.ghost { display: inline-flex; align-items: center; gap: 5px; height: 34px; padding: 0 14px 0 10px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 999px; background: rgb(255 255 255 / 10%); color: #fff; font: 500 13px/1 var(--font-ui); cursor: pointer; }
	.ghost:hover { background: rgb(255 255 255 / 18%); }
	.back:focus-visible, .ghost:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	@media (max-width: 640px) { .show-end { left: 16px; right: 16px; width: auto; bottom: calc(env(safe-area-inset-bottom, 0px) + 96px); } }
</style>
