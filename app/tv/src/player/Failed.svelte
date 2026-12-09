<script lang="ts">
	// What went wrong with a play, with Try again (as a converted stream) and Back.
	let { problem, onretry, onback }: { problem: string; onretry: () => void; onback: () => void } = $props();
</script>

<div class="failed" data-nav-modal>
	<p>{problem}</p>
	<div class="choices">
		<button type="button" class="primary" data-nav onclick={onretry}>Try again</button>
		<button type="button" class="secondary" data-nav onclick={onback}>Back</button>
	</div>
</div>

<style>
	.failed {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 768px;
		transform: translate(-50%, -50%);
		padding: 38px;
		box-sizing: border-box;
		border-radius: 26px;
		background: rgb(0 0 0 / 70%);
		text-align: center;
	}
	.failed p {
		margin: 0 0 26px;
		font-size: 26px;
	}
	.choices button {
		height: 70px;
		margin: 0 10px;
		padding: 0 32px;
		border-radius: 35px;
		font-size: 24px;
		font-weight: 600;
		transition: transform 0.15s ease;
	}
	.primary {
		background: #ffffff;
		color: #111111;
	}
	.secondary {
		border: 2px solid rgb(255 255 255 / 22%);
		background: rgb(255 255 255 / 10%);
		color: #ffffff;
	}
	.choices button:focus {
		box-shadow:
			0 0 0 4px #000000,
			0 0 0 8px #ffffff;
		transform: scale(1.06);
	}
</style>
