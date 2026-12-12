<script lang="ts">
	// Shown before Home when this person can't play on the TV yet: sign in to
	// Jellyfin here, scan a code to do it in My account on a phone, or browse
	// without playing. Checks again every few seconds, so finishing on the
	// phone moves this screen on by itself.
	import { onMount, untrack } from 'svelte';
	import { ApiError, type Me } from '../lib/api.ts';
	import { qrModules } from '../lib/qr.ts';
	import { focusFirst, isBack } from '../lib/remote.ts';
	import { keys } from '../lib/screens.svelte.ts';
	import { accountLink, checkPlaying, confirmPassword, linkHere, needsPassword, type Check } from '../lib/startup.ts';

	let { me, check, onready, onbrowse }: { me: Me; check: Check; onready: () => void; onbrowse: () => void } = $props();

	let now = $state<Check>(untrack(() => check));
	let view = $state<'intro' | 'signin' | 'password'>('intro');
	let jfName = $state('');
	let jfPassword = $state('');
	let ownPassword = $state('');
	let code = $state('');
	let busy = $state(false);
	let problem = $state('');
	let box: HTMLElement;

	const setUp = $derived(now.playing === 'unlinked' || now.playing === 'lost');
	const qr = $derived(setUp ? qrPath(accountLink()) : null);

	function qrPath(text: string): { d: string; n: number } | null {
		const m = qrModules(text);
		if (!m) return null;
		let d = '';
		m.forEach((row, y) => row.forEach((dark, x) => dark && (d += `M${x + 4} ${y + 4}h1v1h-1z`)));
		return { d, n: m.length + 8 };
	}

	async function again(quiet = false) {
		if (!quiet) busy = true;
		try {
			now = await checkPlaying();
			if (now.playing === 'ready') onready();
			else if (!quiet) problem = '';
		} catch {
			if (!quiet) problem = "HolyArrs didn't answer. Try again in a moment.";
		}
		busy = false;
	}

	onMount(() => {
		const t = setInterval(() => {
			if (view === 'intro' && !busy) void again(true);
		}, 5000);
		// The remote's Back steps back through the forms; on the first view it asks whether to leave.
		const mine = (e: KeyboardEvent) => {
			if (view === 'intro' || !isBack(e)) return false;
			back();
			return true;
		};
		keys.handler = mine;
		return () => {
			clearInterval(t);
			if (keys.handler === mine) keys.handler = null;
		};
	});

	$effect(() => {
		void view;
		requestAnimationFrame(() => box && focusFirst(box));
	});

	function why(e: unknown): string {
		if (e instanceof ApiError) {
			if (e.status === 429) return 'Too many tries. Wait a little, then try again.';
			if (e.status === 401) return view === 'password' ? 'That password or code is wrong.' : "Jellyfin didn't accept that name and password.";
			return e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.';
		}
		return "HolyArrs didn't answer. Try again.";
	}

	async function link(e?: Event) {
		e?.preventDefault();
		if (busy || !now.server) return;
		busy = true;
		problem = '';
		try {
			const l = await linkHere(now.server.id, jfName.trim(), jfPassword);
			jfPassword = '';
			if (l.kept) {
				onready();
				return;
			}
			problem = "Jellyfin signed you in, but HolyArrs couldn't keep the sign-in for playing. Ask whoever runs HolyArrs to check its secret store.";
		} catch (err) {
			if (needsPassword(err)) {
				view = 'password';
			} else {
				problem = why(err);
			}
		}
		busy = false;
	}

	async function confirm(e: Event) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		problem = '';
		try {
			await confirmPassword(ownPassword, code.replace(/\s+/g, '') || undefined);
			ownPassword = '';
			code = '';
			view = 'signin';
			busy = false;
			await link();
			return;
		} catch (err) {
			problem = why(err);
		}
		busy = false;
	}

	function back() {
		problem = '';
		view = view === 'password' ? 'signin' : 'intro';
	}
</script>

<div class="start" bind:this={box}>
	<div class="brand">HolyArrs</div>

	{#if view === 'intro'}
		<div class="col">
			{#if now.playing === 'unlinked'}
				<h1>Playing isn't set up for you yet</h1>
				<p class="body">To play here, HolyArrs needs you signed in to Jellyfin with "Keep me signed in to play here" ticked. You can browse in the meantime.</p>
			{:else if now.playing === 'lost'}
				<h1>Sign in to Jellyfin again</h1>
				<p class="body">Your sign-in for playing went with a Jellyfin server that was removed from HolyArrs. Sign in again to play here, or browse in the meantime.</p>
			{:else if now.playing === 'offline'}
				<h1>The media server isn't answering</h1>
				<p class="body">HolyArrs couldn't reach its Jellyfin server, so nothing can play on this TV right now. Check that it's running, then check again.</p>
			{:else}
				<h1>No media server to play from</h1>
				<p class="body">HolyArrs isn't connected to a Jellyfin server, so nothing can play on this TV. Whoever runs HolyArrs can connect one in Settings › Media servers.</p>
			{/if}
			<div class="acts">
				{#if setUp}
					<button class="btn" data-nav data-nav-first onclick={() => (view = 'signin')}>Sign in to Jellyfin here</button>
				{:else}
					<button class="btn" data-nav data-nav-first disabled={busy} onclick={() => again()}>{busy ? 'Checking…' : 'Check again'}</button>
				{/if}
				<button class="btn" data-nav onclick={onbrowse}>Browse without playing</button>
			</div>
			{#if problem}<p class="error">{problem}</p>{/if}
			<p class="who muted">Signed in to HolyArrs as {me.name}</p>
		</div>
		{#if qr}
			<div class="phone">
				<svg class="qr" viewBox="0 0 {qr.n} {qr.n}" aria-label="QR code for My account" shape-rendering="crispEdges">
					<rect width={qr.n} height={qr.n} fill="#ffffff" />
					<path d={qr.d} fill="#0b0b10" />
				</svg>
				<p class="ph">Or on your phone</p>
				<p class="muted small">Opens My account › Linked sign-ins. This screen moves on by itself once you're set up.</p>
			</div>
		{/if}
	{:else if view === 'signin'}
		<form class="col" onsubmit={link}>
			<p class="kicker muted">Jellyfin{now.server ? ' · ' + now.server.name : ''}</p>
			<h1>Sign in to play here</h1>
			<input class="field" data-nav data-nav-first bind:value={jfName} placeholder="Jellyfin user name" autocomplete="username" autocapitalize="off" spellcheck="false" />
			<input class="field" data-nav type="password" bind:value={jfPassword} placeholder="Password" autocomplete="current-password" />
			<div class="acts">
				<button class="btn" data-nav type="submit" disabled={busy || !jfName.trim()}>{busy ? 'Signing in…' : 'Sign in'}</button>
				<button class="btn" data-nav type="button" onclick={back}>Back</button>
			</div>
			{#if problem}<p class="error">{problem}</p>{/if}
			<p class="muted small note">The same as linking Jellyfin in My account with "Keep me signed in to play here" ticked. Your password goes to HolyArrs only to sign you in; HolyArrs keeps the Jellyfin sign-in, never the password.</p>
		</form>
	{:else}
		<form class="col" onsubmit={confirm}>
			<p class="kicker muted">HolyArrs</p>
			<h1>Confirm your HolyArrs password</h1>
			<p class="body">HolyArrs asks for its own password again before linking a sign-in.</p>
			<input class="field" data-nav data-nav-first type="password" bind:value={ownPassword} placeholder="HolyArrs password" autocomplete="current-password" />
			<input class="field" data-nav bind:value={code} placeholder="Two-factor code, if you use one" autocomplete="one-time-code" inputmode="numeric" />
			<div class="acts">
				<button class="btn" data-nav type="submit" disabled={busy || !ownPassword}>{busy ? 'Checking…' : 'Confirm'}</button>
				<button class="btn" data-nav type="button" onclick={back}>Back</button>
			</div>
			{#if problem}<p class="error">{problem}</p>{/if}
		</form>
	{/if}
</div>

<style>
	.start {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background:
			radial-gradient(ellipse at 80% 20%, rgba(91, 140, 255, 0.16), rgba(11, 11, 16, 0) 60%),
			#0b0b10;
	}
	.brand {
		position: absolute;
		top: 56px;
		left: 160px;
		font-size: 36px;
		font-weight: 700;
		color: rgba(255, 255, 255, 0.8);
	}
	.col {
		position: absolute;
		top: 240px;
		left: 160px;
		width: 900px;
	}
	h1 {
		margin: 0 0 24px;
		font-size: 60px;
		line-height: 1.1;
		font-weight: 700;
	}
	.kicker {
		margin: 0 0 12px;
		font-size: 26px;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.body {
		margin: 0 0 40px;
		font-size: 32px;
		line-height: 1.45;
		color: rgba(244, 244, 246, 0.86);
	}
	.acts {
		margin-top: 16px;
		display: flex;
	}
	.error {
		margin: 28px 0 0;
		font-size: 28px;
	}
	.who {
		margin: 48px 0 0;
		font-size: 24px;
	}
	.small {
		font-size: 24px;
		line-height: 1.45;
	}
	.note {
		margin: 32px 0 0;
		width: 780px;
	}
	.phone {
		position: absolute;
		top: 240px;
		left: 1260px;
		width: 500px;
		padding: 36px;
		box-sizing: border-box;
		border-radius: 28px;
		background: rgba(255, 255, 255, 0.06);
		border: 2px solid rgba(255, 255, 255, 0.12);
	}
	.qr {
		display: block;
		width: 300px;
		height: 300px;
		margin: 0 0 24px;
		border-radius: 12px;
	}
	.ph {
		margin: 0 0 8px;
		font-size: 30px;
		font-weight: 600;
	}
	.phone .small {
		margin: 0;
	}
</style>
