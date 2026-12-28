import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('gives only the mobile Highlights saved count a centered, in-flow 44px target', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/page.css', 'utf8'));
    const rules = [...sheet.cssRules].filter((rule): rule is CSSStyleRule => 'selectorText' in rule);
    const doc = document.implementation.createHTMLDocument();
    doc.body.className = 'is-mobile';
    doc.body.innerHTML = `
        <div class="library-header">
            <div class="library-header-facts">
                <span class="lh-fact">2026</span>
                <button class="lh-fact is-slotbox is-line-start">1 of 2 saved</button>
                <button class="lh-fact is-slotbox">2 of 2 saved</button>
                <span class="lh-fact"><button class="lh-studio">Publisher</button></span>
            </div>
            <button class="library-header-navbtn">Next</button>
        </div>
        <button class="lh-fact is-slotbox">Outside header</button>`;
    const saved = [...doc.querySelectorAll('.library-header button.is-slotbox')];
    const target = rules.find(rule => rule.selectorText.includes('is-slotbox') && rule.style.minHeight === '44px');
    expect(target).toBeDefined();
    expect([...doc.querySelectorAll(target!.selectorText)]).toEqual(saved);
    // Actual layout space, without enlarged hit areas over neighbouring facts.
    const style = target!.style;
    expect(style.display).toBe('inline-flex');
    expect(style.alignItems).toBe('center');
    expect(style.justifyContent).toBe('center');
    expect(Array.from(style).sort()).toEqual(['align-items', 'display', 'justify-content', 'min-height']);
    doc.body.className = '';
    expect(doc.querySelector(target!.selectorText)).toBeNull();
});
