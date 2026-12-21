<script lang="ts">
	// The warning toast (design W4) at TV size, as the web player's (PlayerNotice.svelte): a new warning (skips
	// unavailable, the picture being converted) shows once while the app is open, top right, for 10 seconds; Details
	// opens Playback settings on Info, which lists every notice. Solid, not frosted, and only opacity and movement
	// change, as everything over the video.
	//
	// The remote: the toast takes no focus. While it shows with the controls hidden, OK opens Info (Player.svelte), and
	// the Details pill carries an OK key to say so. The Skip button comes first: while one is on screen the toast waits
	// (held), and if one comes while the toast shows, OK is Skip's again and the OK key goes (okOpens false). The
	// Magic Remote's pointer can click Details and Dismiss.
	import { untrack } from 'svelte';
	import Icon from './Icon.svelte';
	import { nextToast, type Notice } from './notices.ts';

	let { notices, held, okOpens, ondetails }: { notices: Notice[]; held: boolean; okOpens: boolean; ondetails: () => void } = $props();

	const SHOW_MS = 10000;
	let shown = $state.raw<{ notice: Notice; more: number } | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const list = notices;
		// Waits while a Skip button shows; one at a time (a warning that comes while one shows waits in Info).
		if (held || untrack(() => shown)) return;
		const next = nextToast(list);
		if (!next) return;
		shown = next;
		clearTimeout(timer);
		timer = setTimeout(() => (shown = null), SHOW_MS);
	});
	$effect(() => () => clearTimeout(timer));

	/** Whether the toast is on screen (OK opens Info only then). */
	export function showing(): boolean {
		return !!shown;
	}

	export function dismiss() {
		clearTimeout(timer);
		shown = null;
	}

	function details() {
		dismiss();
		ondetails();
	}
</script>

{#if shown}
	{@const words = shown.notice.toast || [shown.notice.title, shown.notice.body]}
	<div class="toast" role="status">
		<span class="mark"><Icon name="warn" size={32} /></span>
		<div class="words">
			<b>{words[0]}</b>
			<span>{words[1]}{#if shown.more}{' '}One more notice in Info.{/if}</span>
			<button type="button" class="details" tabindex="-1" onclick={details}>{#if okOpens}<span class="key">OK</span>{/if}Details</button>
		</div>
		<button type="button" class="x" tabindex="-1" aria-label="Dismiss" onclick={dismiss}><Icon name="close" size={29} /></button>
	</div>
{/if}

<style>
	/* The web app's toast at 1.6 times its size: 380 px wide there, 608 here. */
	.toast {
		position: absolute;
		z-index: 4;
		top: 38px;
		right: 38px;
		width: 608px;
		box-sizing: border-box;
		display: flex;
		align-items: flex-start;
		padding: 22px 16px 22px 26px;
		border-radius: 26px;
		background: rgb(18 18 26 / 92%);
		border: 2px solid rgb(255 255 255 / 12%);
		color: #ffffff;
		animation: in 0.3s ease-out both;
		will-change: opacity, transform;
	}
	@keyframes in {
		from {
			opacity: 0;
			transform: translateY(-13px);
		}
	}
	.mark {
		flex: none;
		display: flex;
		margin: 2px 19px 0 0;
		color: #ffb224;
	}
	.words {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
	}
	b {
		font-size: 22px;
		font-weight: 600;
		line-height: 1.3;
	}
	.words span {
		margin-top: 6px;
		font-size: 21px;
		line-height: 1.4;
		color: rgb(255 255 255 / 78%);
	}
	.words .details {
		display: flex;
		align-items: center;
		margin-top: 16px;
		height: 51px;
		padding: 0 22px;
		border-radius: 26px;
		background: #ffffff;
		color: #111111;
		font-size: 21px;
		font-weight: 600;
	}
	/* The remote's OK key, drawn as a key cap: what pressing OK does now. */
	.details .key {
		margin: 0 11px 0 -8px;
		padding: 4px 9px;
		border-radius: 8px;
		background: #111111;
		color: #ffffff;
		font-size: 16px;
		font-weight: 700;
		line-height: 1;
		letter-spacing: 0.06em;
	}
	.x {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 51px;
		height: 51px;
		margin-top: -6px;
		border-radius: 50%;
		background: transparent;
		color: #ffffff;
	}
</style>
