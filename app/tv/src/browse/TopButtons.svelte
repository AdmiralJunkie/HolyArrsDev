<script lang="ts">
	// Search and Account, top right on Home and every section.
	import Icon from '../player/Icon.svelte';

	let { onsearch, onaccount }: { onsearch: () => void; onaccount: () => void } = $props();
</script>

<div class="top">
	<button class="pill" data-nav data-nav-group="top" onclick={onsearch}><Icon name="search" size={30} /><span>Search</span></button>
	<button class="round" data-nav data-nav-group="top" onclick={onaccount} aria-label="Account"><Icon name="user" size={34} /></button>
</div>

<style>
	.top {
		display: flex;
		align-items: center;
	}
	.pill,
	.round {
		height: 66px;
		margin-left: 18px;
		border-radius: 33px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(11, 11, 16, 0.6);
		box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.18);
		color: #ffffff;
		font-size: 24px;
		font-weight: 600;
		transition: transform 0.15s ease;
	}
	.pill {
		padding: 0 30px 0 24px;
	}
	.pill span {
		margin-left: 12px;
	}
	.round {
		width: 66px;
	}
	.pill:focus,
	.round:focus {
		background: #ffffff;
		color: #111111;
		box-shadow:
			0 0 0 4px #0b0b10,
			0 0 0 9px #ffffff;
		transform: scale(1.06);
	}
</style>
