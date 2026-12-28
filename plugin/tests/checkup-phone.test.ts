import {readFileSync} from 'node:fs';
import {afterEach, expect, it} from 'vitest';

// Include the shared rounded group and 60px row rules in the cascade.
function checkup() {
    const style = document.createElement('style');
    for (const name of ['widgets', 'tv-sheets', 'interaction']) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(readFileSync('src/' + name + '.css', 'utf8'));
        for (const rule of Array.from(sheet.cssRules)) {
            if (rule instanceof CSSStyleRule && /library-(checkup|finish-group|mobile-sheet)/.test(rule.selectorText))
                style.append(rule.cssText);
        }
    }
    document.body.classList.add('is-mobile');
    document.body.innerHTML = `<div class="modal library-checkup library-mobile-sheet library-sheet-short">
        <div class="modal-content library-finish-group">
            <div class="setting-group"><div class="setting-items">
                ${Array.from({length: 5}, () => '<div class="setting-item" data-rule="check"></div>').join('')}
                <div class="setting-item">Couldn’t run this check.</div>
            </div></div>
            <div class="library-checkup-quiet"><button>Review</button></div>
        </div></div>`;
    document.body.append(style);
    return (selector: string) => getComputedStyle(document.querySelector(selector)!);
}
afterEach(() => {
    document.body.replaceChildren();
    document.body.classList.remove('is-mobile');
});

it('keeps Checkup rows and Review at intrinsic height in one mobile scroller', () => {
    const css = checkup();
    expect(css('.modal-content').overflowY).toBe('auto');
    for (const selector of ['.setting-group', '.setting-items', '.library-checkup-quiet'])
        expect(css(selector).flexShrink).toBe('0');
    expect(css('.setting-items').overflow).toBe('visible');
    expect(css('.setting-group').overflow).toBe('hidden');
});

it('fits five simple rules into the 231px landscape list without fixing their height', () => {
    const css = checkup();
    const row = css('[data-rule]');
    expect(parseFloat(row.minHeight)).toBeGreaterThanOrEqual(44);
    expect(5 * parseFloat(row.minHeight)).toBeLessThanOrEqual(231);
    expect(row.paddingBlock).toBe('1px');
    expect(row.height).toBe('auto');
    expect(row.boxSizing).toBe('border-box');
    expect(css('.setting-item:not([data-rule])').minHeight).toBe('60px');
    const modal = document.querySelector('.modal')!;
    modal.classList.add('library-sheet-compact');
    expect(css('[data-rule]').minHeight).toBe('60px');
    modal.classList.remove('library-sheet-short', 'library-sheet-compact');
    expect(css('[data-rule]').minHeight).toBe('60px');
});
