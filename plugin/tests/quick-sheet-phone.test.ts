import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('reserves space outside the Quick scroller only on phones with the raised Close button', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/quick-sheet.css', 'utf8'));
    const rules = [...sheet.cssRules].filter((rule): rule is CSSStyleRule => 'selectorText' in rule);
    const inset = rules.find(rule => rule.selectorText.includes('.modal-header-button.mod-raised'))!;
    const link = rules.find(rule => rule.selectorText.includes('.is-phone') && rule.selectorText.includes('.library-qs-add-playlist'))!;
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = '<div class="modal library-quick-sheet library-mobile-sheet">' +
        '<div class="modal-header-button mod-raised"></div><div class="modal-content">' +
        '<div class="library-qs-add-playlist"><div class="setting-item-name"></div></div></div></div>';
    const modal = doc.body.firstElementChild!;
    const scroller = doc.querySelector('.modal-content')!;
    const label = doc.querySelector('.setting-item-name')!;
    for (const device of ['', 'is-mobile', 'is-mobile is-phone']) {
        doc.body.className = device;
        const phone = doc.body.classList.contains('is-phone');
        expect(label.matches(link.selectorText)).toBe(phone);
        modal.classList.replace('library-quick-sheet', 'library-seen');
        expect(label.matches(link.selectorText)).toBe(phone);
        expect(scroller.matches(inset.selectorText)).toBe(false);
        modal.classList.replace('library-seen', 'library-quick-sheet');
        for (const short of [true, false]) {
            modal.classList.toggle('library-sheet-short', short);
            expect(scroller.matches(inset.selectorText)).toBe(phone);
        }
    }
    expect(inset.style.marginTop).toBe('16px');
    expect(inset.style.paddingTop).toBe('0px');
    expect(link.style.color).toContain('var(--text-accent) 52%');
    expect(link.style.color).toContain('var(--text-normal)');
    modal.querySelector('.modal-header-button')!.remove();
    expect(scroller.matches(inset.selectorText)).toBe(false);
    modal.classList.remove('library-quick-sheet');
    expect(label.matches(link.selectorText)).toBe(false);
});

it('puts the inline Quick note alongside its label only with a short landscape keyboard', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/quick-sheet.css', 'utf8'));
    const style = document.createElement('style');
    style.textContent = [...sheet.cssRules].filter(rule => rule.cssText.includes('.library-qs-note')).map(rule => rule.cssText).join('\n');
    const modal = document.createElement('div');
    modal.className = 'modal library-quick-sheet library-mobile-sheet library-sheet-short';
    modal.innerHTML = '<div class="library-qs-group"><div class="setting-item library-qs-note">' +
        '<div class="setting-item-info">Quick note</div><div class="setting-item-control"></div>' +
        '<textarea class="library-quick-note-input"></textarea></div></div>';
    const mobile = document.body.classList.contains('is-mobile');
    document.head.append(style);
    document.body.append(modal);
    try {
        document.body.classList.add('is-mobile');
        const row = modal.querySelector('.setting-item')!;
        const area = modal.querySelector('textarea')!;
        expect(getComputedStyle(row).display).toBe('block');
        modal.classList.add('library-sheet-compact');
        expect(getComputedStyle(row).display).toBe('grid');
        expect(getComputedStyle(row).gridTemplateColumns).toContain('minmax(0');
        expect(getComputedStyle(area).height).toBe('56px');
        expect(getComputedStyle(area).minHeight).toBe('44px');
        expect(getComputedStyle(area).fontSize).toBe('16px');
        document.body.classList.remove('is-mobile');
        expect(getComputedStyle(row).display).toBe('block');
    } finally {
        document.body.classList.toggle('is-mobile', mobile);
        modal.remove();
        style.remove();
    }
});
