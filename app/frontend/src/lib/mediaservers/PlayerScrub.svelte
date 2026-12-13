<script lang="ts">
	// HolyArrsDev: the player's progress bar (design B): played in red with a rounded end, loaded in light white,
	// a white knob, and the time under the pointer in a bubble above it. Dragging moves the knob and seeks once on
	// letting go (a stream seeks once, not at every step). The arrow keys move 10 seconds, Page Up and Down a minute.
	// An episode's intro, recap and credits show as lighter bands (K3), named in the bubble over them.
	// The bubble itself is drawn by the dock, outside its frame (which clips), with the frame from the media
	// server's preview pictures when it has them: the bar says where the pointer is through onpreview.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { fmt, fraction, SKIP } from './player-controls.ts';
	import type { Part } from './player-skip.ts';
	import type { Preview } from './player-trickplay.ts';

	let { time, length, buffered, marks = [], onseek, onpreview }: { time: number; length: number; buffered: number; marks?: Part[]; onseek: (seconds: number) => void; onpreview?: (p: Preview | null) => void } = $props();
	const markAt = (s: number) => marks.find((m) => s >= m.from && s < m.to);

	let bar = $state<HTMLDivElement>();
	// Where the knob is while dragging (seconds); null otherwise.
	let drag = $state<number | null>(null);
	// Where a mouse is over the bar (0 to 1); null when it isn't.
	let hover = $state<number | null>(null);

	const shown = $derived(drag ?? time);
	const pct = (s: number) => (length > 0 ? Math.min(100, Math.max(0, (s / length) * 100)) : 0);
	const tipAt = $derived(drag !== null ? pct(drag) : hover !== null ? hover * 100 : null);
	const tipMark = $derived(tipAt === null ? undefined : markAt((tipAt / 100) * length));
	// Where the bubble goes: the pointer's (or knob's) place on screen, kept off the bar's ends.
	$effect(() => {
		if (tipAt === null || !length || !bar) return onpreview?.(null);
		const r = bar.getBoundingClientRect();
		const x = Math.min(r.right - 24, Math.max(r.left + 24, r.left + (r.width * tipAt) / 100));
		onpreview?.({ x, seconds: (tipAt / 100) * length, mark: tipMark?.kind });
	});

	function at(e: PointerEvent) {
		const r = bar!.getBoundingClientRect();
		return fraction(e.clientX, r.left, r.width);
	}

	function down(e: PointerEvent) {
		if (!length || e.button > 0) return;
		bar!.setPointerCapture(e.pointerId);
		drag = at(e) * length;
	}

	function move(e: PointerEvent) {
		const f = at(e);
		hover = e.pointerType === 'mouse' ? f : null;
		if (drag !== null) drag = f * length;
	}

	function up() {
		if (drag === null) return;
		onseek(drag);
		drag = null;
	}

	function key(e: KeyboardEvent) {
		const by: Record<string, number> = { ArrowLeft: -SKIP, ArrowRight: SKIP, PageDown: -60, PageUp: 60 };
		let to: number | null = null;
		if (e.key in by) to = time + by[e.key];
		else if (e.key === 'Home') to = 0;
		else if (e.key === 'End') to = length;
		if (to === null || !length) return;
		e.preventDefault();
		onseek(Math.min(length, Math.max(0, to)));
	}
</script>

<div
	bind:this={bar}
	class="scrub"
	class:dragging={drag !== null}
	role="slider"
	tabindex="0"
	aria-label={t('mediaservers.player.seek')}
	aria-valuemin={0}
	aria-valuemax={Math.round(length)}
	aria-valuenow={Math.round(shown)}
	aria-valuetext={t('mediaservers.player.seekAt', { time: fmt(shown), length: fmt(length) })}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={() => (drag = null)}
	onpointerleave={() => (hover = null)}
	onkeydown={key}
	data-testid="player-scrub"
>
	<span class="track" aria-hidden="true">
		<span class="buf" style:width="{pct(buffered)}%"></span>
		{#each marks as m (m.kind)}
			<span class="mark" style:left="{pct(m.from)}%" style:width="{pct(m.to) - pct(m.from)}%" data-testid="player-mark-{m.kind}"></span>
		{/each}
		<span class="done" style:width="{pct(shown)}%"></span>
	</span>
	<span class="knob" style:left="{pct(shown)}%" aria-hidden="true"></span>
</div>

<style>
	.scrub { position: relative; flex: 1 1 auto; min-width: 60px; height: 24px; display: flex; align-items: center; cursor: pointer; touch-action: none; border-radius: 12px; }
	.scrub:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.track { position: relative; width: 100%; height: 4px; border-radius: 999px; background: rgb(255 255 255 / 22%); overflow: hidden; transition: height 0.12s; }
	.scrub:hover .track, .dragging .track { height: 6px; }
	.buf, .done { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 999px; }
	.buf { background: rgb(255 255 255 / 38%); }
	.mark { position: absolute; top: 0; bottom: 0; background: rgb(255 255 255 / 55%); }
	.done { background: #e5484d; }
	.knob { position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; background: #fff; box-shadow: 0 1px 6px rgb(0 0 0 / 45%); pointer-events: none; transition: transform 0.12s; }
	.scrub:hover .knob, .dragging .knob { transform: scale(1.25); }
	@media (prefers-reduced-motion: reduce) { .track, .knob { transition: none; } }
</style>
