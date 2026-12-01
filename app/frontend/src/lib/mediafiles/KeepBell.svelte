<script lang="ts">
	// The kept bell, the same in every Library view: whether a title is kept up to date, apart from its status.
	// on: a solid bell with the tick cut out of it (the colour behind shows through the tick); part: the outlined bell
	// with a tick, for a show that still keeps a season or an episode; off: the plain grey bell. Its words say the
	// same, with the quality the title was added at (keepWords in library-state.ts). bare draws just the bell, for a
	// button that brings its own box and words (a poster's keep button). href makes it a link (a show's bell opens its
	// Library settings, where its seasons and episodes are ticked).
	import Icon from '#lib/ui/Icon.svelte';
	import type { KeepLook } from './library-state.ts';

	let { look, label = '', size = 16, bare = false, href }: { look: KeepLook; label?: string; size?: number; bare?: boolean; href?: string } = $props();

	// The cut-out tick needs a mask with an id of its own on the page.
	const id = $props.id();
</script>

{#snippet bell()}
	{#if look === 'on'}
		<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" class="solid">
			<defs>
				<mask id="keep-tick-{id}" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
					<rect width="24" height="24" fill="#fff" />
					<path d="M9.4 12.1l1.85 1.85 3.35-3.5" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
				</mask>
			</defs>
			<g mask="url(#keep-tick-{id})">
				<path d="M6.75 10.75a5.25 5.25 0 0 1 10.5 0v3.4c0 .8.3 1.55.85 2.1l.6.6c.4.4.12 1.15-.45 1.15H5.75c-.57 0-.85-.75-.45-1.15l.6-.6c.55-.55.85-1.3.85-2.1z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
			</g>
			<path d="M12 3.5v1.25M9.9 20.1a2.25 2.25 0 0 0 4.2 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
		</svg>
	{:else}
		<Icon name={look === 'part' ? 'bellOn' : 'bell'} {size} />
	{/if}
{/snippet}

{#if bare}
	{@render bell()}
{:else if href}
	<a class="keep {look} link" {href} aria-label={label} title={label} data-testid="keep-bell" data-keep={look}>{@render bell()}</a>
{:else}
	<span class="keep {look}" role="img" aria-label={label} title={label} data-testid="keep-bell" data-keep={look}>{@render bell()}</span>
{/if}

<style>
	.keep { display: grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 50%; color: var(--text-muted); }
	.keep.on, .keep.part { color: var(--ok, #2fa36b); background: color-mix(in srgb, var(--ok, #2fa36b) 14%, transparent); }
	.solid { display: block; flex: none; }
	.link { text-decoration: none; transition: box-shadow var(--dur-fast) var(--ease-out); }
	.link:hover { box-shadow: 0 0 0 1.5px currentColor; }
	.link:focus-visible { outline: 2px solid var(--focus, var(--accent)); outline-offset: 2px; }
</style>
