<script lang="ts">
	// Account, sliding in from the right: who is signed in, setting up playing
	// when browsing without it, and Sign out. Back closes it (Home handles the key).
	import { onMount } from 'svelte';
	import type { Me } from '../lib/api.ts';
	import { focusFirst } from '../lib/remote.ts';
	import Icon from '../player/Icon.svelte';
	import { frames, setFrames } from '../lib/frames.svelte.ts';

	let { me, browsing, onsetup, onsignout }: { me: Me; browsing: boolean; onsetup: () => void; onsignout: () => void } = $props();

	let panel: HTMLElement;
	onMount(() => requestAnimationFrame(() => focusFirst(panel)));
</script>

<div class="shade"></div>
<div class="panel" data-nav-modal bind:this={panel} role="dialog" aria-label="Account">
	<div class="who">
		<span class="face"><Icon name="user" size={44} /></span>
		<div>
			<p class="name">{me.name}</p>
			<p class="sub muted">{browsing ? "Playing isn't set up on this TV" : 'Playing on this TV is on'}</p>
		</div>
	</div>
	{#if browsing}
		<button class="item" data-nav data-nav-first onclick={onsetup}>Set up playing on this TV</button>
	{/if}
	<button class="item" data-nav onclick={onsignout}>Sign out</button>
	<button class="item quiet" data-nav onclick={() => setFrames(!frames.on)}>Frame counter: {frames.on ? 'On' : 'Off'}</button>
	<p class="foot muted">Back closes this panel.</p>
</div>

<style>
	.shade {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: rgba(0, 0, 0, 0.5);
		animation: fade 0.2s ease both;
	}
	.panel {
		position: absolute;
		top: 0;
		right: 0;
		width: 600px;
		height: 1080px;
		box-sizing: border-box;
		padding: 72px 52px;
		background: #15151d;
		box-shadow: -30px 0 90px rgba(0, 0, 0, 0.6);
		animation: slide 0.25s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	@keyframes slide {
		from {
			transform: translateX(600px);
		}
		to {
			transform: none;
		}
	}
	.who {
		display: flex;
		align-items: center;
		margin-bottom: 48px;
	}
	.face {
		width: 88px;
		height: 88px;
		margin-right: 22px;
		border-radius: 44px;
		background: #2b2b38;
		display: flex;
		align-items: center;
		justify-content: center;
		flex: none;
	}
	.name {
		margin: 0;
		font-size: 30px;
		font-weight: 700;
	}
	.sub {
		margin: 6px 0 0;
		font-size: 22px;
	}
	.item {
		display: flex;
		align-items: center;
		width: 100%;
		height: 82px;
		margin-bottom: 12px;
		padding: 0 28px;
		box-sizing: border-box;
		border-radius: 18px;
		background: rgba(255, 255, 255, 0.06);
		font-size: 27px;
		font-weight: 600;
		text-align: left;
	}
	.item:focus {
		background: #ffffff;
		color: #111111;
		box-shadow:
			0 0 0 4px #15151d,
			0 0 0 9px #ffffff;
	}
	.item.quiet {
		margin-top: 40px;
		font-size: 22px;
		color: rgba(255, 255, 255, 0.7);
	}
	.item.quiet:focus {
		color: #111111;
	}
	.foot {
		position: absolute;
		left: 52px;
		bottom: 56px;
		margin: 0;
		font-size: 21px;
	}
</style>
