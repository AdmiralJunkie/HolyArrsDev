import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8');

describe('the kinds bar on Explore, New & Popular and Search', () => {
	it('is one shared pill on all three pages, with no bar styles of their own', () => {
		for (const page of ['../../routes/explore/+page.svelte', '../../routes/popular/+page.svelte', '../../routes/search/SearchTypes.svelte']) {
			const s = read(page);
			expect(s).toContain('<KindBar ');
			expect(s).not.toMatch(/\.pillbox|\.filter-seg|:global\(\.ui-seg/);
		}
	});

	it('floats as one piece: the kinds never scale on their own inside it', () => {
		const bar = read('./KindBar.svelte');
		expect(bar).toContain('.kind-bar :global(.ui-seg) { flex: 1 1 auto; min-width: 0; background: transparent !important; box-shadow: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; transform: none !important; }');
		expect(bar).toMatch(/:global\(\.stuck\) > \.kind-bar, :global\(html\.bar-hidden \[data-pin-pills\]\) > \.kind-bar \{ transform: scale\(0\.9\);/);
		expect(read('../../app.css')).not.toMatch(/\[data-pin-pills\] \.ui-seg/);
	});

	it('keeps Filters in place, faded, when it does not apply, so the bar keeps its width', () => {
		expect(read('./KindBar.svelte')).toContain('<div class="filter-seg" class:off={filterOff} inert={filterOff}');
		expect(read('../../routes/search/SearchTypes.svelte')).toContain('filterOff={!filtersApply}');
	});

	it('the segments hold their bold width, and the thumb sits on the picked one as measured', () => {
		const seg = read('../ui/SegmentedControl.svelte');
		expect(seg).toContain('<span data-label={o.label}>{o.label}</span>');
		expect(seg).toContain("button span::after { content: attr(data-label); height: 0; overflow: hidden; visibility: hidden; font-weight: 600;");
		expect(seg).toContain('at = b && bar && b.offsetWidth ? { x: b.offsetLeft, w: b.offsetWidth } : null;');
		expect(seg).toContain('.at .thumb { inset-inline: auto; left: 0; width: var(--w); transform: translateX(var(--x));');
	});
});
