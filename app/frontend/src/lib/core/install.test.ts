import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Chrome offers to install HolyArrs, and opens it without the browser bar,
// only when the page links a manifest like this one.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const manifest = JSON.parse(read('../../../static/brand/manifest.json'));

describe('installing HolyArrs as an app', () => {
	it('has a manifest Chrome accepts', () => {
		expect(manifest.name).toBe('HolyArrs');
		expect(manifest.short_name).toBe('HolyArrs');
		expect(manifest.display).toBe('standalone');
		// Relative to /brand/, so the app still works under a URL base.
		expect(manifest.start_url).toBe('../');
		expect(manifest.scope).toBe('../');
		const sizes = manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes} ${i.purpose ?? 'any'}`);
		expect(sizes).toEqual(expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']));
		for (const icon of manifest.icons) expect(() => read(`../../../static/brand/${icon.src}`)).not.toThrow();
	});

	// The page's install tags are upstream's (the theme sets the bar colour); the manifest adds standalone.
	it('links the manifest and colours the bar from the page', () => {
		const html = read('../../app.html');
		expect(html).toContain('<link rel="manifest" href="/brand/manifest.json" crossorigin="use-credentials" />');
		expect(html).toMatch(/<meta name="theme-color" content="#[0-9a-fA-F]{6}" \/>/);
	});

	it('has a service worker that only answers page loads and keeps nothing', () => {
		const sw = read('../../../static/sw.js');
		expect(sw).toContain("event.request.mode === 'navigate'");
		expect(sw).not.toMatch(/caches|cache\.put/);
	});
});
