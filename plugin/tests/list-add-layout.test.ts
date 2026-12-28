import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

const sheet = new CSSStyleSheet();
sheet.replaceSync(readFileSync('src/editor-surfaces.css', 'utf8'));
const scope = 'body.is-mobile .modal.library-list-add.library-mobile-sheet';

function rule(parent: CSSStyleSheet | CSSGroupingRule, selector: string) {
    return Array.from(parent.cssRules).find(r =>
        'selectorText' in r && r.selectorText === selector) as CSSStyleRule;
}

it('insets both new and existing playlist hints on the mobile settings rail and wraps paths', () => {
    const hint = rule(rule(sheet, scope), '& .library-playlist-destination').style;
    expect(hint.boxSizing).toBe('border-box');
    expect(hint.paddingInline).toBe('var(--setting-items-padding-x, 16px)');
    expect(hint.paddingBlockEnd).toBe('8px');
    expect(hint.fontSize).toBe('13px');
    expect(hint.lineHeight).toBe('1.35');
    expect(hint.whiteSpace).toBe('pre-wrap');
    expect(hint.overflowWrap).toBe('anywhere');
});

it('fits the focused playlist name and one destination line in the short landscape review', () => {
    const wide = Array.from(sheet.cssRules).find((r): r is CSSMediaRule =>
        'conditionText' in r && r.conditionText === '(min-width: 600px)')!;
    const review = rule(wide, scope + '.library-sheet-short:has(.library-list-rows)');
    const name = rule(review, '& .library-list-playlist.setting-item:has(input)').style;
    const hint = rule(rule(sheet, scope), '& .library-playlist-destination').style;
    expect(name.marginBlockEnd).toBe('0px');
    expect(rule(review, '& .library-playlist-destination').style.marginBlockStart).toBe('0px');
    // Allow space for the focus outline above and below the 44px input.
    const gap = parseFloat(name.paddingBlockEnd);
    expect(gap).toBeGreaterThanOrEqual(4);
    expect(4 + 44 + gap + parseFloat(hint.fontSize) * Number(hint.lineHeight)
        + parseFloat(hint.paddingBlockEnd)).toBeLessThanOrEqual(80);
});
