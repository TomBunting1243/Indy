import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

const sheet = new CSSStyleSheet();
sheet.replaceSync(['src/kit/tokens.css', 'src/kit/kit.css', 'src/widgets.css']
    .map(path => readFileSync(path, 'utf8')).join('\n'));
const rules = Array.from(sheet.cssRules);
const styles = rules.filter((r): r is CSSStyleRule => r instanceof CSSStyleRule);
const style = (selector: string) => styles.find(r => r.selectorText === selector)?.style;
const body = '.library-title-wiki .library-title-wiki-body';
const sections = '.library-title-wiki .library-title-wiki-sections';

it('keeps both Wikipedia action groups centered vertically with room to wrap', () => {
    const kit = style('body .fd-actions');
    expect(kit?.display).toBe('flex');
    expect(kit?.alignItems).toBe('center');
    expect(kit?.flexWrap).toBe('wrap');
    expect(style('body')?.getPropertyValue('--fd-space-2')).toBe('8px');
    const actions = style(body + ' .fd-actions');
    expect(actions?.flexWrap).toBe('wrap');
    expect(actions?.gap).toBe('var(--fd-space-2)');
    expect(actions?.marginTop).toBe('8px');
    expect(actions?.marginBottom).toBe('8px');
});

it('groups only Select all and Clear on mobile, preserving desktop spacing and footer alignment', () => {
    const alignment = styles.filter(r => r.selectorText.includes('.library-title-wiki') &&
        r.selectorText.includes('.fd-actions') && r.style.justifyContent);
    expect(alignment.map(r => [r.selectorText, r.style.justifyContent])).toEqual([
        [sections + ' .fd-actions:first-of-type', 'space-between'],
        ['body.is-mobile ' + sections + ' > .fd-actions:first-of-type', 'flex-start'],
    ]);
    expect(style(body + ' .library-title-wiki-keep')?.marginInlineStart).toBe('auto');
});

it('keeps targets full size and expands Keep in narrow panes and both Choose and Keep on phones', () => {
    const button = style(body + ' .fd-btn');
    expect(button?.minHeight).toBe('44px');
    expect(button?.minInlineSize).toMatch(/^min\(100%,\s*44px\)$/);
    expect(button?.maxWidth).toBe('100%');
    expect(button?.whiteSpace).toBe('normal');
    expect(button?.overflowWrap).toBe('anywhere');
    expect(style(body)?.getPropertyValue('container')).toBe('wiki-body / inline-size');
    const narrow = rules.find(r => /^@container wiki-body \(max-width:\s*420px\)/.test(r.cssText));
    expect(narrow?.cssText).toMatch(/\.library-title-wiki \.library-title-wiki-keep\s*\{\s*width: 100%/);
    const phone = rules.find((r): r is CSSMediaRule => r instanceof CSSMediaRule &&
        /max-width:\s*600px/.test(r.conditionText) && r.cssText.includes('.library-title-wiki-keep'));
    expect(phone?.cssText).toMatch(/\.library-title-wiki :is\(\.library-title-wiki-choose,\s*\.library-title-wiki-keep\)\s*\{\s*width: 100%;\s*min-height: 44px/);
});
