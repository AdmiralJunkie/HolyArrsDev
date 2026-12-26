import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The build keeps only the last of the pair, so with -webkit- last Chrome and Edge get no blur at all.
describe('glass buttons', () => {
	it('name -webkit-backdrop-filter first, so Chrome and Edge keep the blur', () => {
		for (const dir of ['./', '../mediafiles/', '../ui/', '../discover/'])
			for (const f of readdirSync(new URL(dir, import.meta.url)).filter((n) => n.endsWith('.svelte')))
				expect(readFileSync(new URL(dir + f, import.meta.url), 'utf8'), dir + f).not.toMatch(/[^-]backdrop-filter:[^;}]*;\s*-webkit-backdrop-filter/);
	});
});
