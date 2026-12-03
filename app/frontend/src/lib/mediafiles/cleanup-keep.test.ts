import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// HolyArrsDev: the clean-up Keep moved from a tick box under the hero to a broom button in it.
const get = vi.fn(async (..._a: unknown[]) => ({ keep: false, leaves_at: '2026-12-20T00:00:00Z' }));
const put = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('#lib/core/api.ts', () => ({ api: { get: (...a: unknown[]) => get(...a), put: (...a: unknown[]) => put(...a) }, message: (e: unknown) => String(e) }));
vi.mock('#lib/core/toasts.svelte.ts', () => ({ toasts: { push: vi.fn() } }));
const { cleanupKeep, loadCleanupKeep, setCleanupKeep } = await import('./cleanup-keep.svelte.ts');

const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

describe('clean-up Keep', () => {
	beforeEach(() => {
		get.mockClear();
		put.mockClear();
	});
	it('asks once per title, however many parts of the page show it', async () => {
		loadCleanupKeep(41);
		loadCleanupKeep(41);
		await vi.waitFor(() => expect(cleanupKeep.info).toEqual({ keep: false, leaves_at: '2026-12-20T00:00:00Z' }));
		loadCleanupKeep(41);
		expect(get.mock.calls).toEqual([['/titles/41/keep']]);
	});
	it('switching Keep on saves it and clears the leave day at once', async () => {
		await setCleanupKeep(41, true);
		expect(put.mock.calls).toEqual([['/titles/41/keep', { keep: true }]]);
		expect(cleanupKeep.info).toEqual({ keep: true, leaves_at: null });
	});
	it('is a round hero button before Following: green outlined broom with a tick when kept, soft white filled when not', () => {
		const b = read('./CleanupKeepButton.svelte');
		expect(b).toMatch(/onclick=\{\(\) => setCleanupKeep\(titleId, !kept\)\}/);
		expect(b).toMatch(/\.broom \{ display: grid; place-items: center; color: rgb\(255 255 255 \/ 78%\); \}/);
		expect(b).toMatch(/\.broom\.kept \{ color: #5fd38d; \}/);
		expect(b).toMatch(/\{#if kept\}[\s\S]*?fill="none"[\s\S]*?M9\.7 16\.1l1\.6 1\.6 3-3\.1[\s\S]*?\{:else\}[\s\S]*?fill="currentColor"/);
		const page = read('../discover/TitlePage.svelte');
		expect(page).toMatch(/\{#if owned && \(d\.kind === 'show' \|\| d\.kind === 'movie'\)\}<CleanupKeepButton titleId=\{owned\.id\} \/>\{\/if\}\n\t*\{#if d\.kind === 'show' \|\| d\.kind === 'movie'\}<FollowButton/);
	});
	it('the badge under the hero only says when the title leaves; the tick box is gone', () => {
		const badge = read('./LeavingBadge.svelte');
		expect(badge).not.toMatch(/type="checkbox"|keepLabel/);
		expect(badge).toMatch(/\{#if info\?\.leaves_at\}/);
	});
});
