<script lang="ts">
	// The TV app's frame: checks who is signed in, shows the sign-in screen or
	// the current screen, and turns remote keys into focus moves and Back.
	import { onMount } from 'svelte';
	import { onSignedOut, whoAmI, type Me } from './lib/api.ts';
	import { caretKeeps, dirOf, focus, focusFirst, isBack, move } from './lib/remote.ts';
	import { back, current, home, keys, screens } from './lib/screens.svelte.ts';
	import Home from './screens/Home.svelte';
	import Player from './screens/Player.svelte';
	import SignIn from './screens/SignIn.svelte';
	import TitlePage from './screens/TitlePage.svelte';
	import Exit from './screens/Exit.svelte';

	let me = $state<Me | null>(null);
	let checking = $state(true);
	let problem = $state('');
	let exiting = $state(false);
	// Where focus was before the Leave question, to go back to on Stay.
	let before: HTMLElement | null = null;

	async function check() {
		checking = true;
		problem = '';
		try {
			me = await whoAmI();
		} catch {
			problem = "HolyArrs didn't answer. Check that it's running, then press OK to try again.";
		}
		checking = false;
	}

	onMount(() => {
		onSignedOut(() => {
			me = null;
			home();
		});
		void check();
		const down = (e: KeyboardEvent) => {
			if (keys.handler && keys.handler(e)) {
				e.preventDefault();
				return;
			}
			if (isBack(e)) {
				e.preventDefault();
				if (exiting) stay();
				else if (me && !back()) {
					before = document.activeElement as HTMLElement | null;
					exiting = true;
				}
				return;
			}
			const dir = dirOf(e.keyCode);
			if (dir) {
				if (caretKeeps(document.activeElement, dir)) return;
				e.preventDefault();
				move(dir);
			}
		};
		window.addEventListener('keydown', down);
		return () => window.removeEventListener('keydown', down);
	});

	function stay() {
		exiting = false;
		const el = before;
		requestAnimationFrame(() => el && el.isConnected && focus(el));
	}

	const screen = $derived(current());
	// A new key mounts the screen afresh: a deeper screen, or the player going on to another episode.
	const screenKey = $derived(screens.stack.length + ':' + JSON.stringify(screen));

	// Each new screen starts with focus on its first control.
	$effect(() => {
		void screens.stack.length;
		void me;
		void exiting;
		requestAnimationFrame(() => {
			if (!document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected) focusFirst();
		});
	});
</script>

{#if checking}
	<div class="center muted">Loading…</div>
{:else if problem}
	<div class="center">
		<p>{problem}</p>
		<button class="btn" data-nav data-nav-first onclick={check}>Try again</button>
	</div>
{:else if !me}
	<SignIn onsignedin={(m) => (me = m)} />
{:else}
	{#key screenKey}
		{#if screen.name === 'home'}
			<Home {me} onsignedout={() => (me = null)} />
		{:else if screen.name === 'title'}
			<TitlePage id={screen.id} />
		{:else if screen.name === 'player'}
			<Player {...screen} />
		{/if}
	{/key}
	{#if exiting}
		<Exit oncancel={stay} />
	{/if}
{/if}

<style>
	.center {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
	}
	.center p {
		max-width: 1100px;
		margin: 0 0 40px;
	}
</style>
