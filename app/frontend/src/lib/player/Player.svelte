<script lang="ts">
	// HolyArrsDev: the built-in Jellyfin player, step 2. Mounted once in the app frame; shows over everything while
	// player.open is set (a Play button sets it). It starts the movie with my own kept Jellyfin sign-in, plays the
	// HLS stream HolyArrs relays (hls.js where the browser has Media Source, the browser's own HLS otherwise) with the
	// browser's own controls, and ends the play when closed or when the page goes, so Jellyfin stops transcoding.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { player, closePlayer } from '#lib/core/player.svelte.ts';
	import { loadHls } from '#lib/core/trailer/hls-player.ts';
	import { startPlay, stopPlay, whyNot } from './player-api.ts';

	let video = $state<HTMLVideoElement>();
	let closeBtn = $state<HTMLButtonElement>();
	let phase = $state<'starting' | 'playing' | 'failed'>('starting');
	let error = $state('');
	let current: string | null = null;
	let detach: (() => void) | null = null;

	$effect(() => {
		const open = player.open;
		if (!open) return;
		const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		phase = 'starting';
		error = '';
		let gone = false;
		queueMicrotask(() => closeBtn?.focus());
		void (async () => {
			try {
				const s = await startPlay(open.titleId);
				if (gone) {
					void stopPlay(s.play);
					return;
				}
				current = s.play;
				await attach(s.url, () => gone);
			} catch (e) {
				if (!gone) {
					phase = 'failed';
					error = whyNot(e);
				}
			}
		})();
		return () => {
			gone = true;
			finish();
			returnTo?.focus();
		};
	});

	async function attach(url: string, gone: () => boolean) {
		const v = video;
		if (!v) return;
		const Hls = await loadHls().catch(() => null);
		if (gone()) return;
		if (Hls?.isSupported()) {
			// A movie buffers further ahead than a trailer; it never needs the whole file.
			const hls = new Hls({ maxBufferLength: 60, maxMaxBufferLength: 120, backBufferLength: 30, enableWorker: true });
			let retried = false;
			hls.on(Hls.Events.ERROR, (_e, d) => {
				if (!d.fatal) return;
				if (!retried && d.type === Hls.ErrorTypes.NETWORK_ERROR) {
					retried = true;
					hls.startLoad();
					return;
				}
				if (!retried && d.type === Hls.ErrorTypes.MEDIA_ERROR) {
					retried = true;
					hls.recoverMediaError();
					return;
				}
				phase = 'failed';
				error = t('mediaservers.player.whyStream');
			});
			hls.loadSource(url);
			hls.attachMedia(v);
			detach = () => {
				hls.destroy();
				v.removeAttribute('src');
				v.load();
			};
		} else if (v.canPlayType('application/vnd.apple.mpegurl')) {
			v.src = url;
			detach = () => {
				v.removeAttribute('src');
				v.load();
			};
		} else {
			phase = 'failed';
			error = t('mediaservers.player.whyBrowser');
			return;
		}
		phase = 'playing';
		// Starting with sound may need a tap first; the controls are there for it.
		void v.play().catch(() => {});
	}

	function finish() {
		detach?.();
		detach = null;
		if (current) {
			void stopPlay(current);
			current = null;
		}
	}

	function onkey(e: KeyboardEvent) {
		if (e.key === 'Escape' && player.open && !document.fullscreenElement) {
			e.preventDefault();
			closePlayer();
		}
	}
</script>

<svelte:window onkeydown={onkey} onpagehide={() => current && void stopPlay(current)} />

{#if player.open}
	<div class="player" role="dialog" aria-modal="true" aria-label={t('mediaservers.player.playTitle', { title: player.open.title })} data-testid="player">
		<!-- svelte-ignore a11y_media_has_caption -->
		<video bind:this={video} class="video" controls playsinline data-testid="player-video"></video>
		<div class="top">
			<button bind:this={closeBtn} type="button" class="close" aria-label={t('mediaservers.player.close')} title={t('mediaservers.player.close')} onclick={closePlayer} data-testid="player-close"><Icon name="back" size={22} /></button>
			<span class="name" dir="auto">{player.open.title}</span>
		</div>
		{#if phase === 'starting'}<p class="note" role="status" data-testid="player-starting">{t('mediaservers.player.starting')}</p>{/if}
		{#if phase === 'failed'}
			<div class="note failed" role="alert" data-testid="player-failed">
				<p>{error}</p>
				<Button variant="secondary" onclick={closePlayer}>{t('mediaservers.player.close')}</Button>
			</div>
		{/if}
	</div>
{/if}

<style>
	.player { position: fixed; inset: 0; z-index: 90; background: #000; color: #fff; display: grid; place-items: center; }
	.video { width: 100%; height: 100%; object-fit: contain; background: #000; }
	.top { position: absolute; inset: 0 0 auto 0; display: flex; align-items: center; gap: 12px; padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 24px; background: linear-gradient(rgb(0 0 0 / 0.6), transparent); pointer-events: none; }
	.close { pointer-events: auto; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; border: 0; background: rgb(255 255 255 / 0.14); color: #fff; cursor: pointer; }
	.close:hover { background: rgb(255 255 255 / 0.24); }
	.close:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.name { font: var(--t-headline); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.note { position: absolute; margin: 0; padding: 0 24px; text-align: center; font: var(--t-body); }
	.failed { display: grid; gap: 16px; justify-items: center; max-width: 480px; }
</style>
