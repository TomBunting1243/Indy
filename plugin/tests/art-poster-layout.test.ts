import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

const sheet = new CSSStyleSheet();
sheet.replaceSync(readFileSync('src/widgets.css', 'utf8'));
const mobile = 'body.is-mobile .modal.library-mobile-sheet.library-art-modal.is-poster';
const short = mobile + '.library-sheet-short';

function rule(selector: string, parent: CSSStyleSheet | CSSStyleRule = sheet) {
    const result = Array.from(parent.cssRules).find((entry): entry is CSSStyleRule =>
        'selectorText' in entry && entry.selectorText === selector);
    expect(result, selector).toBeDefined();
    return result!;
}

it('sizes sparse, loading and full grids to the short mobile poster scroller', () => {
    const root = rule(short);
    expect(rule('& > .modal-content', root).style.containerType).toBe('size');
    const grid = rule('& .library-art-grid', root).style;
    expect(grid.gridTemplateColumns).toBe('repeat(auto-fill, var(--poster-width))');
    expect(grid.getPropertyValue('--poster-width')).toMatch(/clamp\(44px,.*100cqh.*108px\)/);
    expect(grid.gridAutoRows).toBe('max-content');
    expect(grid.gap).toBe('8px');
    expect(grid.overflow).toBe('visible');
    expect(rule('.is-mobile .library-shots-grid').style.gridTemplateColumns).toMatch(/^repeat\(2,/);
    expect(rule('.library-art-modal.is-banner .library-shot-tile').style.aspectRatio).toMatch(/^16\s*\/\s*9$/);
});

it('keeps the download beside a wrappable path and Current beside a smaller complete preview', () => {
    const root = rule(short);
    expect(rule('& .library-art-destination', root).style.flexWrap).toBe('wrap');
    expect(rule('& .library-document-path', root).style.margin).toBe('0px');
    expect(rule('& .library-art-reference', root).style.display).toBe('flex');
    const current = rule('& .library-art-reference > .library-art-grid', root).style;
    expect(current.gridTemplateColumns).toMatch(/clamp\(44px,.*100cqh.*80px\)/);
});
