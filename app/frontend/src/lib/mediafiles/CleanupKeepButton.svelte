<!-- HolyArrsDev: the title page's clean-up Keep, a round hero button beside the kept bell (it replaced the "Keep: no
clean-up rule picks this title" tick box under the hero). A green outlined broom with a tick: kept, no clean-up rule picks
the title. A soft white filled broom: clean-up rules may pick it. For owners and admins (the people who could tick it). -->
<script lang="ts">
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { session } from '#lib/core/session.svelte.ts';
	import ActionButton from '#lib/ui/ActionButton.svelte';
	import { cleanupKeep, loadCleanupKeep, setCleanupKeep } from './cleanup-keep.svelte.ts';

	let { titleId }: { titleId: number } = $props();

	const canKeep = $derived(session.can('users'));
	$effect(() => {
		if (canKeep) loadCleanupKeep(titleId);
	});
	const info = $derived(cleanupKeep.id === titleId ? cleanupKeep.info : null);
	const kept = $derived(!!info?.keep);
</script>

{#if canKeep && info}
	<ActionButton icon="trash" label={t(kept ? 'mediafiles.cleanup.heroKept' : 'mediafiles.cleanup.heroOpen')} tipAt="above-start" busy={cleanupKeep.busy} onclick={() => setCleanupKeep(titleId, !kept)} data-testid="hero-cleanup-keep" data-kept={kept}>
		{#snippet glyph()}
			<span class="broom" class:kept>
				<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
					{#if kept}
						<g transform="rotate(32 12 12)">
							<path d="M12 1.6v7.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
							<path d="M9.6 9.4 H14.4 L14.9 11.4 H9.1 Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
							<path d="M9.4 12.3 H14.6 L18.5 20.2 L17.20 21.70 L15.90 20.20 L14.60 21.70 L13.30 20.20 L12.00 21.70 L10.70 20.20 L9.40 21.70 L8.10 20.20 L6.80 21.70 L5.50 20.20 Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
							<path d="M9.7 16.1l1.6 1.6 3-3.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
						</g>
					{:else}
						<g transform="rotate(32 12 12)">
							<path d="M12 1.6v7.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
							<path d="M9.6 9.4 H14.4 L14.9 11.4 H9.1 Z" fill="currentColor" stroke="currentColor" stroke-width="0.6" stroke-linejoin="round" />
							<path d="M9.4 12.3 H14.6 L18.5 20.2 L17.20 21.70 L15.90 20.20 L14.60 21.70 L13.30 20.20 L12.00 21.70 L10.70 20.20 L9.40 21.70 L8.10 20.20 L6.80 21.70 L5.50 20.20 Z" fill="currentColor" stroke="currentColor" stroke-width="0.6" stroke-linejoin="round" />
						</g>
					{/if}
				</svg>
			</span>
		{/snippet}
	</ActionButton>
{/if}

<style>
	.broom { display: grid; place-items: center; color: rgb(255 255 255 / 78%); }
	.broom.kept { color: #5fd38d; }
</style>
