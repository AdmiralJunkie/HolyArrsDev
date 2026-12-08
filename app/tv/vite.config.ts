import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
import { join } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vitest/config';

// Svelte scopes the later parts of a selector as :where(.svelte-x), which
// Chromium 79 doesn't know (it drops the whole rule). Plain .svelte-x does the
// same job; it only weighs a little more, which these styles don't rely on.
function plainScopes(): Plugin {
	return {
		name: 'holyarrsdev-tv-plain-scopes',
		apply: 'build',
		enforce: 'post',
		writeBundle(options, bundle) {
			for (const file of Object.values(bundle)) {
				if (!file.fileName.endsWith('.css')) continue;
				const at = join(options.dir ?? 'dist', file.fileName);
				writeFileSync(at, readFileSync(at, 'utf8').replace(/:where\((\.svelte-[a-z0-9]+)\)/g, '$1'));
			}
		}
	};
}

// A brotli copy (name.br) beside each script and style, which HolyArrs sends
// to browsers that take it (webserver.ServeBrotli), as it does for the web app.
function brotliCopies(): Plugin {
	return {
		name: 'holyarrsdev-tv-brotli',
		apply: 'build',
		enforce: 'post',
		writeBundle(options, bundle) {
			for (const file of Object.values(bundle)) {
				if (!/\.(js|css)$/.test(file.fileName)) continue;
				const at = join(options.dir ?? 'dist', file.fileName);
				writeFileSync(at + '.br', brotliCompressSync(readFileSync(at), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }));
			}
		}
	};
}

export default defineConfig({
	base: './',
	plugins: [svelte(), plainScopes(), brotliCopies()],
	build: {
		target: 'chrome79',
		cssTarget: 'chrome79',
		outDir: 'dist',
		emptyOutDir: true,
		assetsDir: 'immutable',
		// One script and one style file: the TV fetches few files, and fast.
		cssCodeSplit: false,
		modulePreload: false
	},
	server: {
		proxy: {
			'/api': (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.HOLYARRS_DEV_BACKEND ?? 'http://127.0.0.1:18730'
		}
	},
	test: {
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});
