import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('gives the mobile Highlights source a single-line touch target beside either note action', () => {
    const source = readFileSync('src/interaction.css', 'utf8');
    const rules = (css: string) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        return [...sheet.cssRules].filter((rule): rule is CSSStyleRule => 'selectorText' in rule);
    };
    const target = rules(source).find(rule => rule.selectorText === 'body.is-mobile .library-home .lmg-source > .lmg-source-link');
    expect(target).toBeDefined();
    const {selectorText, style} = target!;
    expect(style.display).toBe('block');
    expect(style.minWidth).toBe('44px');
    expect(style.flexShrink).toBe('1');
    // JSDOM drops max() from the line-height declaration in CSSOM.
    expect(source.split(selectorText)[1].split('}')[0]).toMatch(/line-height:\s*max\(44px,\s*1\.5em\)/u);
    const base = rules(readFileSync('src/home.css', 'utf8'));
    const parent = base.find(rule => rule.selectorText.endsWith(' .lmg-source'))!;
    const link = base.find(rule => rule.selectorText.endsWith(' .lmg-source-link'))!;
    expect(parent.style.display).toBe('flex');
    expect(parent.style.whiteSpace).toBe('nowrap');
    expect(link.style.overflow).toBe('hidden');
    expect(link.style.textOverflow).toBe('ellipsis');
    const body = document.createElement('body');
    body.className = 'is-mobile';
    body.innerHTML = '<div class="library-home"><div class="lmg-source"><a class="lmg-source-link" href="#">It</a>' +
        '<button>Open note</button></div><div class="lmg-action"><button>Make a note</button></div></div>';
    const anchor = body.querySelector('a')!;
    expect(anchor.matches(selectorText)).toBe(true);
    for (const button of body.querySelectorAll('button')) expect(button.matches(selectorText)).toBe(false);
    body.className = '';
    expect(anchor.matches(selectorText)).toBe(false);
});

it('caps only the phone landscape Highlights board inside both safe edges', () => {
    const css = readFileSync('src/interaction.css', 'utf8');
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    const selector = 'body.is-mobile.is-phone .library-home:has(> .lmg-results)';
    const board = [...sheet.cssRules].filter((rule): rule is CSSMediaRule =>
        'conditionText' in rule && rule.conditionText === '(orientation: landscape)')
        .flatMap(group => [...group.cssRules]).find((rule): rule is CSSStyleRule =>
            'selectorText' in rule && rule.selectorText === selector);
    expect(board).toBeDefined();
    expect(board!.style.boxSizing).toBe('border-box');
    expect(board!.style.marginInline).toBe('auto');
    expect(board!.style.paddingInline).toBe('');
    // The CSS parser in JSDOM does not resolve viewport safe-area insets.
    expect(css.split(selector)[1].split('}')[0]).toContain(
        'max-width: min(100%, 100vw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px) - 8px)');
    const body = document.createElement('body');
    body.className = 'is-mobile is-phone';
    body.innerHTML = '<div class="library-home"><header></header><div class="lmg-results"></div></div>' +
        '<div class="library-home"><section><div class="lmg-results"></div></section></div>';
    expect(body.firstElementChild!.matches(selector)).toBe(true);
    expect(body.lastElementChild!.matches(selector)).toBe(false);
    body.classList.remove('is-phone');
    expect(body.firstElementChild!.matches(selector)).toBe(false);
});

it('reserves a 44px column for Make a note and keeps saved Highlights in a single column at every mobile width', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/interaction.css', 'utf8'));
    const body = document.createElement('body');
    body.className = 'is-mobile';
    body.innerHTML = '<div class="library-home"><div class="lmg-results">' +
        '<div class="lmg-row"><div class="lmg-copy"></div><div class="lmg-action"><button class="lmg-add">Make a note</button></div></div>' +
        '<div class="lmg-row is-kept"><div class="lmg-copy"><div class="lmg-source"><button class="lmg-in-slotbox">Open note</button></div></div><div class="lmg-action"></div></div>' +
        '</div></div>';
    const rules = [...sheet.cssRules].filter((rule): rule is CSSStyleRule =>
        'selectorText' in rule && String(rule.selectorText).includes('.lmg-'));
    const styles = (selector: string) => rules.filter(rule => body.querySelector(selector)!.matches(rule.selectorText)).map(rule => rule.style);
    const [add] = styles('.lmg-add'), [open] = styles('.lmg-in-slotbox');
    expect(add?.width).toBe('44px');
    for (const action of [add, open]) {
        expect(action.height).toBe('44px');
        expect(action.minHeight).toBe('44px');
    }
    expect(styles('.lmg-row').map(s => s.gridTemplateColumns)).toEqual(['minmax(0, 1fr) 44px']);
    expect(styles('.is-kept').map(s => s.gridTemplateColumns)).toEqual(['minmax(0, 1fr)']);
    body.className = '';
    for (const selector of ['.lmg-row', '.is-kept', '.lmg-add', '.lmg-in-slotbox']) expect(styles(selector)).toHaveLength(0);
});

it('extends only the Questions switch label inside the mobile Highlights filters', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/interaction.css', 'utf8'));
    const scope = 'body.is-mobile .library-home:has(> .lmg-results) .lrv-toggle';
    const rules = [...sheet.cssRules].filter((rule): rule is CSSStyleRule =>
        'selectorText' in rule && String(rule.selectorText).startsWith(scope));
    const row = rules.find(rule => rule.selectorText === scope);
    const target = rules.find(rule => rule.selectorText === scope + ' > label.checkbox-container::before');
    expect(row?.style.minHeight).toBe('44px');
    expect(target?.style.position).toBe('absolute');
    expect(target!.style.inset).toBe('min(0px, 50% - 22px)');
    expect(target!.style.pointerEvents).toBe('auto');
    expect(rules).toHaveLength(2);

    const body = document.createElement('body');
    body.className = 'is-mobile';
    body.innerHTML = '<div class="library-home"><div class="lrv-filters"><select><option>Topic</option></select>' +
        '<div class="lrv-toggle"><span>Questions</span><label class="checkbox-container"><input type="checkbox"></label></div>' +
        '</div><div class="lmg-results"></div></div>';
    const label = body.querySelector('label')!;
    const selector = target!.selectorText.replace(/::before$/u, '');
    expect([...body.querySelectorAll('*')].filter(el => el.matches(selector))).toEqual([label]);
    body.className = '';
    expect(label.matches(selector)).toBe(false);
    body.className = 'is-mobile';
    body.querySelector('.lmg-results')!.remove();
    expect(label.matches(selector)).toBe(false);
    expect(label.parentElement!.matches(scope)).toBe(false);

    sheet.replaceSync(readFileSync('src/home.css', 'utf8'));
    const base = [...sheet.cssRules].filter((rule): rule is CSSStyleRule => 'selectorText' in rule);
    expect(base.find(rule => rule.selectorText.endsWith(' .lrv-toggle'))?.style.alignItems).toBe('center');
    expect(base.find(rule => rule.selectorText.endsWith(' .lrv-filters'))?.style.gap).toBe('12px');
});

it('makes room for Outlet only in narrow mobile Highlights filters without moving the chevrons', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/interaction.css', 'utf8'));
    const selector = 'body.is-mobile .library-home:has(> .lmg-results) .lrv-dropdowns select';
    const narrow = [...sheet.cssRules].filter((rule): rule is CSSContainerRule =>
        rule.cssText.startsWith('@container') && 'conditionText' in rule && rule.conditionText === '(max-width: 320px)')
        .flatMap(group => [...group.cssRules]).find((rule): rule is CSSStyleRule =>
            'selectorText' in rule && rule.selectorText === selector);
    expect(narrow?.style.paddingInlineStart).toBe('8px');
    expect(narrow!.style.length).toBe(1);

    const body = document.createElement('body');
    body.className = 'is-mobile';
    body.innerHTML = '<div class="fp library-home"><div class="lhm-section"><div class="lrv-dropdowns">' +
        ['Year', 'Outlet', 'Topic'].map(label => '<select><option>' + label + '</option></select>').join('') +
        '</div></div><div class="lmg-results"></div></div>';
    const selects = [...body.querySelectorAll('select')];
    expect(selects.every(select => select.matches(selector))).toBe(true);
    body.className = '';
    expect(selects.some(select => select.matches(selector))).toBe(false);
    body.className = 'is-mobile';
    body.querySelector('.lmg-results')!.remove();
    expect(selects.some(select => select.matches(selector))).toBe(false);

    sheet.replaceSync(readFileSync('src/home.css', 'utf8'));
    const base = [...sheet.cssRules].filter((rule): rule is CSSStyleRule => 'selectorText' in rule);
    const grid = base.find(rule => rule.selectorText.endsWith(' .lrv-dropdowns'))!;
    expect(grid.style.gridTemplateColumns.replaceAll(' ', '')).toBe('repeat(3,minmax(0,1fr))');
    expect(grid.style.gap).toBe('8px');
    expect(base.find(rule => rule.selectorText.endsWith(' .lrv-dropdowns select'))?.style.textOverflow).toBe('ellipsis');
});

it('limits Highlights contrast changes to the mobile search hint, light links and enabled note icon', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/interaction.css', 'utf8'));
    const scope = 'body.is-mobile .library-home:has(> .lmg-results)';
    const rules = [...sheet.cssRules].filter((rule): rule is CSSStyleRule => 'selectorText' in rule);
    const style = (selector: string) => rules.find(rule => rule.selectorText === selector)?.style;
    const hint = style(scope + ' .lrv-filters input[type=search]::placeholder');
    const icon = style(scope + ' button.lmg-add:enabled');
    const link = style('body.is-mobile.theme-light .library-home:has(> .lmg-results) button.lhm-clear');
    const quiet = 'var(--lib-quiet, color-mix(in srgb, var(--text-muted) 65%, var(--text-normal)))';
    expect(hint?.color).toBe(quiet);
    expect(hint?.opacity).toBe('1');
    expect(icon?.color).toBe(quiet);
    expect(icon?.length).toBe(1);
    expect(link?.color).toBe('color-mix(in srgb, var(--text-accent) 58%, var(--text-normal))');
    expect(link?.length).toBe(1);
    expect(style(scope + ' button.lhm-clear')).toBeUndefined();
});
