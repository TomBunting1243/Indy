import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('extends only native phone sheet switch labels and reserves space in each row', () => {
    const css = new CSSStyleSheet();
    css.replaceSync(readFileSync('src/interaction.css', 'utf8'));
    const rules = [...css.cssRules].filter((rule): rule is CSSStyleRule =>
        'selectorText' in rule && String(rule.selectorText).includes('label.checkbox-container'));
    const extension = rules.find(rule => rule.selectorText.endsWith('::before'))!;
    const row = rules.find(rule => rule.selectorText.includes(':has('))!;
    const input = rules.find(rule => rule.selectorText.includes('input['))!;
    const labelSelector = extension.selectorText.replace(/::before$/u, '');
    const fixture = document.createElement('div');
    fixture.className = 'modal library-mobile-sheet';
    fixture.innerHTML = '<div><div class="setting-item-control"><label class="checkbox-container"><input type="checkbox"></label></div></div>';
    document.body.append(fixture);
    const group = fixture.firstElementChild!;
    const label = fixture.querySelector('label')!;
    try {
        document.body.classList.add('is-mobile');
        for (const name of ['library-finish-group', 'library-finish-group library-qs-group', 'library-playlist-config']) {
            group.className = name;
            expect(label.matches(labelSelector)).toBe(true);
            expect(label.parentElement!.matches(row.selectorText)).toBe(true);
            expect(label.control?.matches(input.selectorText)).toBe(true);
        }
        for (const name of ['folio-settings', 'jp is-compact']) {
            group.className = name;
            expect(label.matches(labelSelector)).toBe(false);
        }
        group.className = 'library-finish-group';
        document.body.classList.remove('is-mobile');
        expect(label.matches(labelSelector)).toBe(false);
        expect(row.style.minHeight).toBe('44px');
        expect(row.style.alignItems).toBe('center');
        expect(extension.style.position).toBe('absolute');
        expect(extension.style.inset).toBe('min(0px, 50% - 22px)');
        expect(extension.style.pointerEvents).toBe('auto');
        expect(input.style.height).toBe('100%');
        expect(input.style.width).toBe('100%');
    } finally {
        fixture.remove();
        document.body.classList.remove('is-mobile');
    }
});
