<script lang="ts">
	// HolyArrsDev: the Play menu on a movie's page, where Open in Jellyfin used to be. "Play from <logo>" plays from
	// the server I last played from (the first one I can play from before that); ▾ lists the other servers I can play
	// from and, for people who manage the Library, "Open in <server kind> <logo>" for each media server that has the
	// title. A server is listed to play from only when it is connected, keeps my sign-in ("Keep me signed in to play
	// here") and has the movie; the server decides that (GET /player/titles/{id}). With nothing to play here, the Open
	// in links show as buttons, as before. The pill looks like the Follow button (frosted, see-through); its menu
	// opens centred under the whole pill and as wide as its longest line, which upstream's Popover (aligned to its own
	// button's edge, a set width) can't do, so the menu is drawn here, looking and answering keys as Popover's does:
	// arrows, Home, End, Escape, Tab, and a click outside. A show (step 5) names the episode Play plays on each server:
	// "Play S1 E3 from", or "Resume S1 E3 from" when I stopped part way through it; asked again when the player closes,
	// since my next episode may have moved on.
	import { tick } from 'svelte';
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { api } from '#lib/core/api.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import ActionButton from '#lib/ui/ActionButton.svelte';
	import { LinkLogo } from '#lib/accounts/index.ts';
	import { player, openPlayer } from '#lib/core/trailer/theater.svelte.ts';
	import { canPlay, epCode, offerResume, type PlayServer, type Playable } from './player-api.ts';
	import type { WatchLink } from './types.ts';

	let { titleId, title, play = true, links: showLinks = false }: { titleId: number; title: string; play?: boolean; links?: boolean } = $props();

	let can = $state<Playable | null>(null);
	// Set once asking whether I can play has answered (or there was nothing to ask), so the Open in buttons don't
	// flash up before the menu replaces them.
	let checked = $state(false);
	let links = $state<WatchLink[]>([]);
	let open = $state(false);
	let pill = $state<HTMLElement>();
	let arrow = $state<HTMLButtonElement>();
	let panel = $state<HTMLElement>();
	let at = $state('');

	// Booleans held as derived values: the page passes expressions over the title's state, and a fresh copy of the title
	// (keep switched, a live update) would otherwise re-run the effects below with the same answers, emptying the menu while
	// the server is asked again.
	const ready = $derived(player.ready && play);
	const wantLinks = $derived(showLinks);
	// The title the current answer is for: asking again about the same title keeps the menu as it is until the answer comes.
	let answered = 0;
	let linksFor = 0;

	$effect(() => {
		const id = titleId;
		// Not while the player is open; asked again once it closes (my next episode, my resume point).
		if (player.open) return;
		if (!ready) {
			can = null;
			checked = true;
			answered = 0;
			return;
		}
		if (id !== answered) {
			can = null;
			checked = false;
		}
		canPlay(id).then(
			(r) => {
				if (id !== titleId) return;
				can = r;
				checked = true;
				answered = id;
			},
			() => {
				if (id === titleId) checked = true;
			}
		);
	});

	$effect(() => {
		const id = titleId;
		if (!wantLinks) {
			links = [];
			linksFor = 0;
			return;
		}
		if (id !== linksFor) links = [];
		api.get<{ links: WatchLink[] }>(`/media-servers/watch-links?title=${id}`).then(
			(r) => {
				if (id !== titleId) return;
				links = r.links;
				linksFor = id;
			},
			() => {}
		);
	});

	const servers = $derived<PlayServer[]>(can?.playable ? (can.servers ?? []) : []);
	const first = $derived(servers.find((s) => s.id === can?.server) ?? servers[0]);
	const others = $derived(servers.filter((s) => s.id !== first?.id));
	const more = $derived(others.length > 0 || links.length > 0);
	const kindName: Record<string, string> = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby' };
	const kindOf = (kind: string) => kindName[kind] ?? kind;
	// Two servers of one kind are told apart by their names; one is just its logo.
	const serverName = (s: PlayServer) => (servers.filter((o) => o.kind === s.kind).length > 1 ? s.name : '');
	const linkName = (l: WatchLink) => (links.filter((o) => o.kind === l.kind).length > 1 ? l.server : '');
	const fullName = (kind: string, name: string) => name || kindOf(kind);

	// What Play says: a show's episode (Resume when I stopped part way), else Play from.
	const playWords = (s: PlayServer) =>
		s.episode ? t(offerResume({ playable: true, resume_ticks: s.resume_ticks, runtime_ticks: s.runtime_ticks }) ? 'mediaservers.player.resumeEpFrom' : 'mediaservers.player.playEpFrom', { ep: epCode(s.episode) }) : t('mediaservers.player.playFrom');
	const playLabel = (s: PlayServer) => (s.episode ? t('mediaservers.player.playEpTitle', { title, ep: epCode(s.episode), server: fullName(s.kind, serverName(s)) }) : t('mediaservers.player.playFromTitle', { title, server: fullName(s.kind, serverName(s)) }));

	function playFrom(s: PlayServer) {
		open = false;
		openPlayer(titleId, title, s.id, s.episode ? { season: s.episode.season, episode: s.episode.episode } : undefined);
	}

	// The menu sits under the pill, centred on it, kept inside the window. It is fixed, so a hero that clips its
	// content doesn't cut it off; a fixed box inside a moved ancestor is placed from that ancestor, so that is taken off.
	function place() {
		if (!pill || !panel) return;
		const r = pill.getBoundingClientRect();
		const w = panel.offsetWidth;
		const vw = document.documentElement.clientWidth;
		const op = panel.offsetParent;
		const o = op && op !== document.body && op !== document.documentElement ? op.getBoundingClientRect() : { left: 0, top: 0 };
		const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, 12), vw - w - 12);
		at = `left: ${left - o.left}px; top: ${r.bottom + 8 - o.top}px;`;
	}

	const entries = () => [...(panel?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

	async function toggle(byKey = false) {
		open = !open;
		if (!open) return;
		await tick();
		place();
		if (byKey) entries()[0]?.focus({ preventScroll: true });
	}

	function close(back = false) {
		open = false;
		if (back) arrow?.focus({ preventScroll: true });
	}

	function nav(e: KeyboardEvent) {
		const list = entries();
		const i = list.indexOf(document.activeElement as HTMLElement);
		let to = -1;
		if (e.key === 'ArrowDown') to = (i + 1) % list.length;
		else if (e.key === 'ArrowUp') to = (i - 1 + list.length) % list.length;
		else if (e.key === 'Home') to = 0;
		else if (e.key === 'End') to = list.length - 1;
		else if (e.key === 'Escape') {
			e.preventDefault();
			close(true);
		} else if (e.key === 'Tab') close();
		if (to >= 0) {
			e.preventDefault();
			list[to]?.focus({ preventScroll: true });
		}
	}

	function arrowKey(e: KeyboardEvent) {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			if (!open) void toggle(true);
			else entries()[0]?.focus({ preventScroll: true });
		} else if (e.key === 'Escape' && open) {
			e.preventDefault();
			close(true);
		}
	}

	function outside(e: PointerEvent) {
		const n = e.target as Node;
		if (open && !pill?.contains(n) && !panel?.contains(n)) close();
	}
</script>

<svelte:window onpointerdown={outside} onresize={() => open && place()} onscroll={() => open && place()} />

{#if first}
	<div class="play-menu" class:split={more} bind:this={pill} data-testid="play-menu">
		<button class="main" type="button" aria-label={playLabel(first)} onclick={() => playFrom(first)} data-testid="hero-play">
			<Icon name="play" size={18} />
			<span>{playWords(first)}</span>
			<LinkLogo kind={first.kind} size={18} label={kindOf(first.kind)} />
			{#if serverName(first)}<span class="name">{serverName(first)}</span>{/if}
		</button>
		{#if more}
			<button class="arrow" type="button" bind:this={arrow} aria-label={t('mediaservers.player.moreWays')} aria-haspopup="menu" aria-expanded={open} onclick={(e) => toggle(e.detail === 0)} onkeydown={arrowKey} data-testid="play-more">
				<Icon name="chevronDown" size={18} />
			</button>
		{/if}
	</div>
	{#if open}
		<div class="menu" role="menu" aria-label={t('mediaservers.player.moreWays')} tabindex="-1" bind:this={panel} style={at} onkeydown={nav} data-testid="play-menu-list">
			{#each others as s (s.id)}
				<button class="item" type="button" role="menuitem" tabindex="-1" aria-label={playLabel(s)} onclick={() => playFrom(s)} data-testid="play-from">
					<span class="ic"><Icon name="play" size={17} /></span><span>{playWords(s)}</span><LinkLogo kind={s.kind} size={18} label={kindOf(s.kind)} />{#if serverName(s)}<span class="name">{serverName(s)}</span>{/if}
				</button>
			{/each}
			{#if others.length && links.length}<div class="sep" role="separator"></div>{/if}
			{#each links as l (l.url)}
				<a class="item" role="menuitem" tabindex="-1" href={l.url} target="_blank" rel="noopener noreferrer" aria-label={t('mediaservers.openIn', { name: fullName(l.kind, linkName(l)) })} onclick={() => close()} data-testid="watch-link">
					<span class="ic"><Icon name="arrowUpRight" size={17} /></span><span>{t('mediaservers.openIn', { name: kindOf(l.kind) })}</span><LinkLogo kind={l.kind} size={18} label={kindOf(l.kind)} />{#if linkName(l)}<span class="name">{linkName(l)}</span>{/if}
				</a>
			{/each}
		</div>
	{/if}
{:else if checked}
	{#each links as l (l.url)}
		<ActionButton icon="play" pill href={l.url} target="_blank" label={t('mediaservers.openIn', { name: fullName(l.kind, linkName(l)) })} data-testid="watch-link" />
	{/each}
{/if}

<style>
	/* The Follow button's look (upstream ActionButton): frosted, see-through, white words; split in two when it has a menu. */
	/* The theme's button corners (--r-btn), like the hero's other buttons since 1.4.5, not a pill. */
	.play-menu { display: inline-flex; align-items: stretch; height: 44px; border-radius: var(--r-btn); border: 1px solid rgb(255 255 255 / 22%); background: rgb(255 255 255 / 14%); color: #fff; backdrop-filter: blur(20px) saturate(170%); -webkit-backdrop-filter: blur(20px) saturate(170%); transition: border-color var(--dur-fast) var(--ease-out); }
	.play-menu:hover { border-color: rgb(255 255 255 / 34%); }
	.main, .arrow { display: inline-flex; align-items: center; color: inherit; cursor: pointer; transition: background var(--dur-fast) var(--ease-out); }
	.main { gap: 8px; padding: 0 20px 0 16px; border-radius: var(--r-btn); font: 600 15px/1 var(--font-ui); letter-spacing: -0.005em; white-space: nowrap; }
	.split .main { border-radius: var(--r-btn) 0 0 var(--r-btn); padding-right: 12px; }
	.arrow { justify-content: center; width: 40px; border-left: 1px solid rgb(255 255 255 / 22%); border-radius: 0 var(--r-btn) var(--r-btn) 0; }
	.main:hover, .arrow:hover, .arrow[aria-expanded='true'] { background: rgb(255 255 255 / 10%); }
	.main:focus-visible, .arrow:focus-visible { outline: none; box-shadow: 0 0 0 2px #111, 0 0 0 4px #fff; }
	.name { font-weight: 500; opacity: 0.75; }
	/* The menu, as upstream's Popover panel and Menu entries look, as wide as its longest line. */
	.menu {
		position: fixed; z-index: 70; display: flex; flex-direction: column; width: max-content; max-width: calc(100vw - 24px);
		padding: 6px; border-radius: 14px; background: var(--surface-1); color: var(--text); outline: none;
		box-shadow: var(--shadow-lift), 0 0 0 1px light-dark(var(--line), transparent);
	}
	:global(html[data-tint]) .menu { background: color-mix(in srgb, var(--tint-bg, #1d1d22) 86%, #fff); color: #fff; }
	.item { display: flex; align-items: center; gap: 8px; min-height: 40px; padding-inline: 8px 14px; border-radius: 8px; color: inherit; font: var(--t-callout); font-size: 15px; text-align: start; text-decoration: none; white-space: nowrap; }
	.item:hover, .item:focus-visible { background: var(--surface-3); outline: none; }
	.item:focus-visible { box-shadow: inset 0 0 0 2px var(--accent); }
	.ic { width: 20px; display: grid; place-items: center; color: var(--text-muted); flex: none; }
	.item .name { color: var(--text-muted); font-size: 13px; }
	.sep { height: 1px; margin: 5px 8px; background: var(--line); }
	@media (pointer: coarse) { .item { min-height: 44px; } }
</style>
