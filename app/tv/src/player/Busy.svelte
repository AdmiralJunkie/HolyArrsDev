<script lang="ts">
	// The player's spinner: centred while the picture waits for data, or with a line under it while a play starts
	// (or switches track or quality).
	let { note }: { note?: string } = $props();
</script>

{#if note !== undefined}
	<p class="note"><span class="spin still"></span>{note}</p>
{:else}
	<span class="spin"></span>
{/if}

<style>
	.note {
		position: absolute;
		top: 50%;
		left: 0;
		right: 0;
		margin: -60px 0 0;
		text-align: center;
		font-size: 26px;
	}
	.spin {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 77px;
		height: 77px;
		margin: -38px 0 0 -38px;
		box-sizing: border-box;
		border-radius: 50%;
		border: 5px solid rgb(255 255 255 / 25%);
		border-top-color: #ffffff;
		animation: spin 0.9s linear infinite;
	}
	.spin.still {
		position: static;
		display: block;
		margin: 0 auto 22px;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
