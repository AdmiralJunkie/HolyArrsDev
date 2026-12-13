<script lang="ts">
	// The TV app's frame: checks who is signed in and whether they can play
	// here, shows the sign-in or set-up screen or the current screen, and turns
	// remote keys into focus moves and Back.
	import { onMount } from 'svelte';
	import { onSignedOut, whoAmI, type Me } from './lib/api.ts';
	import { caretKeeps, dirOf, focus, focusFirst, isBack, move } from './lib/remote.ts';
	import { back, current, home, keys, screens } from './lib/screens.svelte.ts';
	import Home from './screens/Home.svelte';
	import Player from './screens/Player.svelte';
	import SignIn from './screens/SignIn.svelte';
	import TitlePage from './screens/TitlePage.svelte';
	import Exit from './screens/Exit.svelte';
	import Startup from './screens/Startup.svelte';
	import Frames from './browse/Frames.svelte';
	import { frames } from './lib/frames.svelte.ts';
	import { forgetLibrary } from './lib/library.ts';
	import { playing } from './lib/playing.svelte.ts';
	import { browsing, checkPlaying, setBrowsing } from './lib/startup.ts';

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

	// The start-up check, once someone is signed in (again after Account's Set it up).
	let checkedFor = 0;
	$effect(() => {
		const who = me;
		if (!who) {
			checkedFor = 0;
			playing.mode = 'checking';
			forgetLibrary();
			return;
		}
		if (checkedFor === who.id) return;
		checkedFor = who.id;
		void startCheck(who.id);
	});

	async function startCheck(user: number) {
		playing.mode = 'checking';
		try {
			playing.check = await checkPlaying();
		} catch {
			// No answer: carry on as before; a title says why it can't play.
			playing.check = null;
			playing.mode = 'ready';
			return;
		}
		if (playing.check.playing === 'ready') {
			if (browsing(user)) setBrowsing(user, false);
			playing.mode = 'ready';
		} else playing.mode = browsing(user) ? 'browse' : 'setup';
	}

	function playHere() {
		if (me) setBrowsing(me.id, false);
		forgetLibrary();
		home();
		playing.mode = 'ready';
	}

	function browseOnly() {
		if (me) setBrowsing(me.id, true);
		forgetLibrary();
		home();
		playing.mode = 'browse';
	}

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
		void playing.mode;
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
{:else if playing.mode === 'checking'}
	<div class="center muted">Loading…</div>
{:else if playing.mode === 'setup' && playing.check}
	<Startup {me} check={playing.check} onready={playHere} onbrowse={browseOnly} />
	{#if exiting}
		<Exit oncancel={stay} />
	{/if}
{:else}
	{#key screenKey}
		{#if screen.name === 'home'}
			<Home {me} onsignedout={() => (me = null)} onsetup={() => me && startCheck(me.id).then(() => (playing.mode = playing.mode === 'ready' ? 'ready' : 'setup'))} />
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
{#if frames.on}
	<Frames />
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
