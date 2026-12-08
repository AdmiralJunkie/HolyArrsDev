<script lang="ts">
	// Sign in with a HolyArrs name and password (and a two-factor code when the
	// account has one). Selecting a box opens the TV's on-screen keyboard.
	import { ApiError, signIn, signInCode, whoAmI, type Me } from '../lib/api.ts';
	import { focus, focusFirst } from '../lib/remote.ts';

	let { onsignedin }: { onsignedin: (me: Me) => void } = $props();

	let name = $state('');
	let password = $state('');
	let code = $state('');
	let ticket = $state('');
	let busy = $state(false);
	let problem = $state('');
	let box: HTMLElement;
	let retry = $state<HTMLInputElement | null>(null);

	$effect(() => {
		void ticket;
		requestAnimationFrame(() => focusFirst(box));
	});

	function why(e: unknown): string {
		if (e instanceof ApiError) {
			if (e.status === 429) return 'Too many tries. Wait a little, then try again.';
			if (e.status === 401) return ticket ? "That code didn't work. Try the newest one." : "That name and password didn't match.";
			return e.message;
		}
		return "HolyArrs didn't answer. Try again.";
	}

	async function go(e: Event) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		problem = '';
		try {
			if (ticket) {
				await signInCode(ticket, code.replace(/\s+/g, ''));
			} else {
				const r = await signIn(name.trim(), password);
				if (r.ticket) {
					ticket = r.ticket;
					busy = false;
					return;
				}
			}
			const me = await whoAmI();
			if (me) onsignedin(me);
			else problem = "Signed in, but HolyArrs didn't keep the sign-in. Check the TV's date and time.";
		} catch (err) {
			problem = why(err);
			// The button was disabled while waiting, which drops focus: back to the box to fix.
			requestAnimationFrame(() => {
				if (retry) {
					focus(retry);
					retry.select();
				}
			});
		}
		busy = false;
	}
</script>

<div class="page">
	<div class="box" bind:this={box}>
		<div class="brand">HolyArrs</div>
		<h1>{ticket ? 'Enter your two-factor code' : 'Sign in'}</h1>
		<form onsubmit={go}>
			{#if ticket}
				<input class="field" data-nav data-nav-first bind:this={retry} bind:value={code} inputmode="numeric" autocomplete="one-time-code" placeholder="6-digit code" />
			{:else}
				<input class="field" data-nav data-nav-first bind:value={name} autocomplete="username" autocapitalize="off" placeholder="Name" />
				<input class="field" data-nav bind:this={retry} bind:value={password} type="password" autocomplete="current-password" placeholder="Password" />
			{/if}
			{#if problem}<p class="error">{problem}</p>{/if}
			<div class="acts">
				<button class="btn" type="submit" data-nav disabled={busy}>{busy ? 'Signing in…' : ticket ? 'Continue' : 'Sign in'}</button>
				{#if ticket}
					<button class="btn" type="button" data-nav onclick={() => ((ticket = ''), (code = ''), (problem = ''))}>Back</button>
				{/if}
			</div>
		</form>
		<p class="muted hint">Sign in with Plex, Jellyfin or a single sign-on provider isn't on the TV yet: use a HolyArrs password.</p>
	</div>
</div>

<style>
	.page {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		background: radial-gradient(1200px 700px at 30% 20%, rgba(120, 90, 255, 0.22), transparent 60%), #0b0b10;
	}
	.box {
		width: 720px;
	}
	.brand {
		font-size: 34px;
		font-weight: 700;
		letter-spacing: 0.02em;
		color: rgba(255, 255, 255, 0.7);
		margin-bottom: 12px;
	}
	h1 {
		font-size: 64px;
		margin: 0 0 40px;
	}
	.acts {
		margin-top: 16px;
	}
	.hint {
		margin-top: 48px;
		font-size: 24px;
	}
</style>
