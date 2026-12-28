import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('groups mobile Wikipedia section actions with room to wrap and keeps phone targets full size', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/widgets.css', 'utf8'));
    const rules = Array.from(sheet.cssRules);
    const sections = '.library-title-wiki .library-title-wiki-sections';
    const style = (selector: string) => rules.find((r): r is CSSStyleRule =>
        r instanceof CSSStyleRule && r.selectorText === selector)?.style;
    const actions = style('body.is-mobile ' + sections + ' > .fd-actions');
    expect(actions?.display).toBe('flex');
    expect(actions?.flexWrap).toBe('wrap');
    expect(actions?.alignItems).toBe('center');
    expect(actions?.justifyContent).toBe('flex-start');
    expect(actions?.gap).toMatch(/^var\(--fd-space-2,\s*8px\)$/);
    const base = style(sections + ' .fd-actions');
    expect(base?.marginTop).toBe('8px');
    expect(base?.marginBottom).toBe('8px');
    expect(base?.justifyContent).toBe('space-between');
    expect(style(sections + ' .fd-btn')?.minHeight).toBe('44px');
    const phone = rules.find((r): r is CSSMediaRule => r instanceof CSSMediaRule &&
        /max-width:\s*600px/.test(r.conditionText) && r.cssText.includes('.library-title-wiki-keep'));
    expect(phone?.cssText).toContain('width: 100%');
});
