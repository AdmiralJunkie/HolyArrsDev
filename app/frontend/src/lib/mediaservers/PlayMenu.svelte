<script lang="ts">
	// HolyArrsDev: the Play menu on a movie's page, where Open in Jellyfin used to be. "Play from <logo>" plays from
	// the server I last played from (the first one I can play from before that); ▾ lists the other servers I can play
	// from and, for people who manage the Library, "Open in <logo>" for each media server that has the title. A server
	// is listed to play from only when it is connected, keeps my sign-in ("Keep me signed in to play here") and has
	// the movie; the server decides that (GET /player/titles/{id}). With nothing to play here, the Open in links show
	// as buttons, as before.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { api } from '#lib/core/api.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Popover from '#lib/ui/Popover.svelte';
	import ActionButton from '#lib/ui/ActionButton.svelte';
	import { LinkLogo } from '#lib/accounts/index.ts';
	import { player, openPlayer } from '#lib/core/trailer/theater.svelte.ts';
	import { canPlay, type PlayServer, type Playable } from './player-api.ts';
	import type { WatchLink } from './types.ts';

	let { titleId, title, play = true, links: showLinks = false }: { titleId: number; title: string; play?: boolean; links?: boolean } = $props();

	let can = $state<Playable | null>(null);
	// Set once asking whether I can play has answered (or there was nothing to ask), so the Open in buttons don't
	// flash up before the menu replaces them.
	let checked = $state(false);
	let links = $state<WatchLink[]>([]);
	let open = $state(false);

	$effect(() => {
		const id = titleId;
		const ready = player.ready && play;
		can = null;
		checked = !ready;
		if (!ready) return;
		canPlay(id).then(
			(r) => {
				if (id !== titleId) return;
				can = r;
				checked = true;
			},
			() => {
				if (id === titleId) checked = true;
			}
		);
	});

	$effect(() => {
		const id = titleId;
		links = [];
		if (!showLinks) return;
		api.get<{ links: WatchLink[] }>(`/media-servers/watch-links?title=${id}`).then(
			(r) => {
				if (id === titleId) links = r.links;
			},
			() => {}
		);
	});

	const servers = $derived<PlayServer[]>(can?.playable ? (can.servers ?? []) : []);
	const first = $derived(servers.find((s) => s.id === can?.server) ?? servers[0]);
	const others = $derived(servers.filter((s) => s.id !== first?.id));
	const kindName: Record<string, string> = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby' };
	// Two servers of one kind are told apart by their names; one is just its logo.
	const serverName = (s: PlayServer) => (servers.filter((o) => o.kind === s.kind).length > 1 ? s.name : '');
	const linkName = (l: WatchLink) => (links.filter((o) => o.kind === l.kind).length > 1 ? l.server : '');
	const fullName = (kind: string, name: string) => name || kindName[kind] || kind;

	// Keys as in upstream's Menu: the first entry takes focus on open, arrows move and wrap, Tab closes.
	const entries = (panel: HTMLElement) => [...panel.querySelectorAll<HTMLElement>('[role="menuitem"]')];
	function focusFirst(panel: HTMLElement) {
		entries(panel)[0]?.focus({ preventScroll: true });
	}
	function nav(e: KeyboardEvent) {
		const list = entries(e.currentTarget as HTMLElement);
		const i = list.indexOf(document.activeElement as HTMLElement);
		let to = -1;
		if (e.key === 'ArrowDown') to = (i + 1) % list.length;
		else if (e.key === 'ArrowUp') to = (i - 1 + list.length) % list.length;
		else if (e.key === 'Home') to = 0;
		else if (e.key === 'End') to = list.length - 1;
		else if (e.key === 'Tab') open = false;
		if (to >= 0) {
			e.preventDefault();
			list[to]?.focus({ preventScroll: true });
		}
	}

	function playFrom(s: PlayServer, close?: () => void) {
		close?.();
		open = false;
		openPlayer(titleId, title, s.id);
	}
</script>

{#if first}
	<div class="play-menu" data-testid="play-menu">
		<button class="main" type="button" aria-label={t('mediaservers.player.playFromTitle', { title, server: fullName(first.kind, serverName(first)) })} onclick={() => playFrom(first)} data-testid="hero-play">
			<Icon name="play" size={18} />
			<span>{t('mediaservers.player.playFrom')}</span>
			<LinkLogo kind={first.kind} size={18} label={kindName[first.kind] ?? first.kind} />
			{#if serverName(first)}<span class="name">{serverName(first)}</span>{/if}
		</button>
		{#if others.length || links.length}
			<Popover label={t('mediaservers.player.moreWays')} icon="chevronDown" align="end" width={200} bind:open haspopup="menu" panelRole="none" onopen={focusFirst}>
				{#snippet children(close)}
					<div class="menu" role="menu" aria-label={t('mediaservers.player.moreWays')} tabindex="-1" onkeydown={nav}>
						{#each others as s (s.id)}
							<button class="item" type="button" role="menuitem" tabindex="-1" aria-label={t('mediaservers.player.playFromTitle', { title, server: fullName(s.kind, serverName(s)) })} onclick={() => playFrom(s, close)} data-testid="play-from">
								<span class="ic"><Icon name="play" size={17} /></span><span class="grow">{t('mediaservers.player.playFrom')}</span><LinkLogo kind={s.kind} size={18} label={kindName[s.kind] ?? s.kind} />{#if serverName(s)}<span class="name">{serverName(s)}</span>{/if}
							</button>
						{/each}
						{#if others.length && links.length}<div class="sep" role="separator"></div>{/if}
						{#each links as l (l.url)}
							<a class="item" role="menuitem" tabindex="-1" href={l.url} target="_blank" rel="noopener noreferrer" aria-label={t('mediaservers.openIn', { name: fullName(l.kind, linkName(l)) })} onclick={() => close()} data-testid="watch-link">
								<span class="ic"><Icon name="arrowUpRight" size={17} /></span><span class="grow">{t('mediaservers.player.openIn')}</span><LinkLogo kind={l.kind} size={18} label={kindName[l.kind] ?? l.kind} />{#if linkName(l)}<span class="name">{linkName(l)}</span>{/if}
							</a>
						{/each}
					</div>
				{/snippet}
			</Popover>
		{/if}
	</div>
{:else if checked}
	{#each links as l (l.url)}
		<ActionButton icon="play" pill href={l.url} target="_blank" label={t('mediaservers.openIn', { name: fullName(l.kind, linkName(l)) })} data-testid="watch-link" />
	{/each}
{/if}

<style>
	/* One white pill split in two, like the hero's main button: Play on the left, the menu's arrow on the right. */
	.play-menu { display: inline-flex; align-items: stretch; height: 44px; border-radius: 999px; background: #fff; color: #111; box-shadow: 0 6px 20px rgb(0 0 0 / 22%); }
	.main { display: inline-flex; align-items: center; gap: 8px; padding: 0 16px 0 18px; border-radius: 999px; color: inherit; font: 600 15px/1 var(--font-ui); white-space: nowrap; cursor: pointer; }
	.play-menu:has(:global(.ui-pop)) .main { border-radius: 999px 0 0 999px; padding-right: 12px; }
	.main:hover { background: rgb(0 0 0 / 6%); }
	.main:focus-visible { outline: none; box-shadow: 0 0 0 2px #111, 0 0 0 4px #fff; }
	.name { font-weight: 500; opacity: 0.75; }
	.play-menu :global(.ui-pop) { border-left: 1px solid rgb(0 0 0 / 14%); }
	.play-menu :global(.ui-pop > .trigger) { width: 40px; height: 44px; border-radius: 0 999px 999px 0; color: #111; }
	.play-menu :global(.ui-pop > .trigger:hover), .play-menu :global(.ui-pop > .trigger[aria-expanded='true']) { background: rgb(0 0 0 / 6%); color: #111; }
	/* The menu itself, as upstream's Menu draws its entries. */
	.menu { display: flex; flex-direction: column; outline: none; }
	.item { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 40px; padding-inline: 8px 10px; border-radius: 8px; color: var(--text); font: var(--t-callout); font-size: 15px; text-align: start; text-decoration: none; }
	.item:hover, .item:focus-visible { background: var(--surface-3); outline: none; }
	.item:focus-visible { box-shadow: inset 0 0 0 2px var(--accent); }
	.ic { width: 20px; display: grid; place-items: center; color: var(--text-muted); flex: none; }
	/* The logo sits right after the words ("Open in [logo]"), not pushed to the far edge. */
	.grow { flex: none; padding-block: 6px; }
	.item .name { color: var(--text-muted); font-size: 13px; }
	.sep { height: 1px; margin: 5px 8px; background: var(--line); }
	@media (pointer: coarse) { .item { min-height: 44px; } }
</style>
