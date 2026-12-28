import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

// CSSOM checks the scope and layout contract. Painted bounds belong to mobile QA.
const sheet = new CSSStyleSheet();
sheet.replaceSync(readFileSync('src/dashboard.css', 'utf8'));

function child(parent: CSSStyleSheet | CSSGroupingRule, selector: string): CSSStyleRule {
    return Array.from(parent.cssRules).find(rule =>
        ('selectorText' in rule ? String(rule.selectorText) : rule.cssText.split('{')[0]).includes(selector)
    ) as CSSStyleRule;
}

it('bounds the mobile Lens result pane while leaving embedded search and inline naming alone', () => {
    const scope = child(sheet, '.library-lens-sheet > .modal-content:has(');
    expect(scope.selectorText).toContain('body.is-mobile .modal.library-mobile-sheet');
    expect(scope.style.paddingBlock).toBe('0px');
    expect(child(scope, '.library-lens-sheet-body').style.height).toBe('100%');
    expect(child(scope, '& :is(.fp-lens-host').style.gridTemplateRows).toBe('minmax(0, 1fr)');
    const picker = child(scope, '.jp.is-inline:not(:has(> .library-lens-naming))');
    expect(child(picker, '> .jp-bar').style.position).toBe('sticky');
    expect(child(picker, '> .jp-main > .jp-results').style.overflowY).toBe('auto');
    const wide = child(picker, '@container lens-picker (min-width: 600px) and (max-height: 440px)');
    expect(child(wide, '> .jp-head').style.gridArea).toBe('2 / 1');
    expect(child(wide, '> .jp-facets').style.gridArea).toBe('2 / 2');
    expect(child(wide, '> .jp-search-filters').style.gridArea).toBe('3 / 1 / 4 / -1');
    expect(child(picker, '> .jp-main').style.minHeight).toBe('76px');
});

it('keeps Lens filters and removal controls readable at every mobile height', () => {
    const selector = 'body.is-mobile .fp-lens-picker > .jp.is-inline > .jp-search-filters';
    const strip = child(sheet, selector);
    expect(strip?.selectorText).toBe(selector);
    const positive = child(strip, '&:is(.theme-light *) > .jp-token:not(.is-negated)');
    expect(positive?.style.color).toBe('color-mix(in srgb, var(--text-accent) 52%, var(--text-normal))');
    expect(positive.style.length).toBe(1);
    expect(child(strip, '& > .jp-token.is-negated').style.color).toBe('color-mix(in srgb, var(--color-red) 46%, var(--text-normal))');
    const remove = child(strip, '& > .jp-token > button').style;
    expect(remove.opacity).toBe('1');
    expect(remove.length).toBe(1);
});

it('keeps dark mobile Lens status colours independent of the pressed row background', () => {
    const widgets = new CSSStyleSheet();
    widgets.replaceSync(readFileSync('src/widgets.css', 'utf8'));
    const scope = child(widgets, '.is-mobile .modal.library-mobile-sheet.library-lens-sheet');
    const badge = child(scope, '& .jp-row .jp-badge.is-inline:is(');
    for (const tone of ['green', 'orange', 'blue', 'purple']) {
        expect(child(badge, '&.is-' + tone).style.getPropertyValue('--lens-tone')).toBe('var(--color-' + tone + ')');
    }
    expect(badge.cssText).toContain('color: color-mix(in srgb, var(--lens-tone) 48%, var(--text-normal))');
    expect(child(badge, '&:is(.theme-dark *)').style.backgroundColor)
        .toBe('color-mix(in srgb, var(--lens-tone) 20%, var(--background-primary))');
});

it('keeps committed Lens filters reachable in short sheets with a stacked fallback', () => {
    const scope = child(sheet, '.library-lens-sheet > .modal-content:has(');
    const picker = child(scope, '.jp.is-inline:not(:has(> .library-lens-naming))');
    const short = child(picker, '@container lens-picker (max-height: 440px)');
    const strip = child(short, '> .jp-search-filters:not(:empty)');
    expect(strip.style.minHeight).toBe('52px');
    expect(strip.style.overflowX).toBe('auto');
    expect(strip.style.padding).toBe('4px');
    expect(child(strip, '.jp-token > span').style.textOverflow).toBe('ellipsis');
    expect(child(strip, '.jp-token > button').style.flex).toBe('0 0 44px');
    expect(child(strip, '.jp-token > button').style.height).toBe('44px');
    expect(child(strip, '.jp-token > button').style.opacity).toBe('');
    expect(child(strip, '.jp-token.is-negated')).toBeUndefined();

    const wide = child(picker, '@container lens-picker (min-width: 700px) and (max-height: 440px)');
    const row = child(wide, '&:has(> .jp-search-filters:not(:empty))');
    expect(row.style.gridTemplateColumns).toContain('minmax(0, 1fr)');
    expect(row.style.gridTemplateRows).toBe('64px auto minmax(72px, 1fr)');
    expect(child(row, '> .jp-search-filters').style.gridArea).toBe('2 / 2');
    expect(child(row, '> .jp-facets').style.gridArea).toBe('2 / 3');
    const results = child(row, '> .jp-main').style;
    expect(results.gridArea).toBe('3 / 1 / 4 / -1');
    expect(results.minHeight).toBe('72px');
});

it('limits compact builder alignment to the name section and puts its explanation below', () => {
    const group = child(sheet, '.library-lens-builder-modal.library-sheet-compact .library-lens-name');
    const save = child(group, '> .library-lens-save');
    expect(group.style.gridTemplateColumns).toBe('minmax(0, 1fr) auto');
    expect(child(group, 'input[type="text"]').style.width).toBe('100%');
    expect(child(save, '> button').style.gridArea).toBe('1 / 2');
    expect(child(save, '> span').style.gridArea).toBe('2 / 1 / 3 / -1');
});
