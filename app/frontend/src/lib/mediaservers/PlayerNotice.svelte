<script lang="ts">
	// HolyArrsDev: the warning toast (design W4). A new warning (skips unavailable, the picture being converted) shows
	// once a page, top right, for a few seconds; Details opens Playback settings on Info, which lists every notice.
	// Solid, not frosted, and only opacity and movement change: a blur over an HDR video made parts of it flicker.
	import { untrack } from 'svelte';
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import PlayerIcon from './PlayerIcon.svelte';
	import { nextToast, type Notice } from './player-notices.ts';

	let { notices, ondetails }: { notices: Notice[]; ondetails: () => void } = $props();

	const SHOW_MS = 10_000;
	let shown = $state.raw<{ notice: Notice; more: number } | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const list = notices;
		// One at a time: a warning that comes while one shows waits in Info, under the amber dot.
		if (untrack(() => shown)) return;
		const next = nextToast(list);
		if (!next) return;
		shown = next;
		clearTimeout(timer);
		timer = setTimeout(() => (shown = null), SHOW_MS);
	});
	$effect(() => () => clearTimeout(timer));
</script>

{#if shown}
	{@const [title, body] = shown.notice.toast ?? [shown.notice.title, shown.notice.body]}
	<div class="toast" role="status" data-testid="player-notice-toast">
		<span class="mark"><PlayerIcon name="warn" size={20} /></span>
		<div class="words">
			<b>{title}</b>
			<span>{body}{#if shown.more}{' '}{t('mediaservers.player.toast.more')}{/if}</span>
			<button type="button" class="details" onclick={ondetails} data-testid="player-notice-details">{t('mediaservers.player.toast.details')}</button>
		</div>
		<button type="button" class="x" aria-label={t('mediaservers.player.toast.dismiss')} title={t('mediaservers.player.toast.dismiss')} onclick={() => (shown = null)} data-testid="player-notice-dismiss"><PlayerIcon name="close" size={18} /></button>
	</div>
{/if}

<style>
	.toast { position: absolute; z-index: 3; top: 24px; right: 24px; width: min(380px, calc(100vw - 48px)); box-sizing: border-box; display: flex; gap: 12px; align-items: flex-start; padding: 14px 10px 14px 16px; border-radius: 16px; background: rgb(18 18 26 / 92%); border: 1px solid rgb(255 255 255 / 12%); color: #fff; animation: in 0.3s ease-out both; will-change: opacity, transform; }
	@keyframes in { from { opacity: 0; transform: translateY(-8px); } }
	.mark { flex: none; display: grid; margin-top: 1px; color: #ffb224; }
	.words { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
	b { font: 600 14px/1.3 var(--font-ui); }
	.words span { font: 400 13px/1.4 var(--font-ui); color: rgb(255 255 255 / 78%); }
	.details { align-self: flex-start; margin-top: 6px; height: 32px; padding: 0 14px; border: 0; border-radius: 999px; background: #fff; color: #111; font: 600 13px/1 var(--font-ui); cursor: pointer; }
	.x { flex: none; display: grid; place-items: center; width: 32px; height: 32px; margin-top: -4px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: #fff; cursor: pointer; }
	.x:hover { background: rgb(255 255 255 / 14%); }
	button:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	/* A phone: under the title, across the screen. */
	@media (max-width: 640px) { .toast { top: 76px; left: 12px; right: 12px; width: auto; } }
	@media (prefers-reduced-motion: reduce) { .toast { animation: none; } }
</style>
