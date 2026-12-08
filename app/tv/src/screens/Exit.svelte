<script lang="ts">
	// Back on the home screen: ask before leaving the app.
	import { focusFirst } from '../lib/remote.ts';

	let { oncancel }: { oncancel: () => void } = $props();
	let box: HTMLElement;

	$effect(() => {
		focusFirst(box);
	});

	function leave() {
		window.close();
	}
</script>

<div class="shade" data-nav-modal>
	<div class="box" bind:this={box}>
		<h2>Leave HolyArrs?</h2>
		<div class="row">
			<button class="btn" data-nav data-nav-first onclick={oncancel}>Stay</button>
			<button class="btn" data-nav onclick={leave}>Leave</button>
		</div>
	</div>
</div>

<style>
	.shade {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: rgba(5, 5, 8, 0.78);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 50;
	}
	.box {
		text-align: center;
	}
	h2 {
		font-size: 48px;
		margin: 0 0 48px;
	}
	.row .btn:last-child {
		margin-right: 0;
	}
</style>
