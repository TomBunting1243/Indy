import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('keeps review and note labels alongside two lines only in a compact landscape sheet', () => {
    const style = document.createElement('style');
    style.textContent = readFileSync('src/tv-sheets.css', 'utf8');
    const sheet = document.createElement('div');
    sheet.className = 'modal library-mobile-sheet library-finish-modal library-ui library-sheet-short';
    sheet.innerHTML = '<div class="library-finish-group is-review">' + ['Review', 'Viewing notes', 'Note', 'Notes'].map(label =>
        `<div class="setting-item library-tv-review">
            <div class="setting-item-info"><div class="setting-item-name">${label}</div></div>
            <div class="setting-item-control"><textarea aria-label="${label}"></textarea></div>
        </div>`).join('') + '</div>';
    document.head.append(style);
    document.body.append(sheet);
    const mobile = document.body.classList.contains('is-mobile');
    try {
        const [review, ...notes] = sheet.querySelectorAll('.setting-item');
        document.body.classList.add('is-mobile');
        expect(getComputedStyle(review).display).toBe('block');
        sheet.classList.add('library-sheet-compact');
        expect(getComputedStyle(review).display).toBe('grid');
        expect(getComputedStyle(review).gridTemplateColumns).toMatch(/auto minmax\(0(?:px)?,\s*1fr\)/u);
        expect(getComputedStyle(review.querySelector('.setting-item-info')!).marginBottom).toBe('0px');
        const field = getComputedStyle(review.querySelector('textarea')!);
        expect(field.minHeight).toBe('44px');
        expect(field.height).toContain('2lh');
        expect(field.padding).toBe('8px 12px');
        for (const row of notes) {
            expect(getComputedStyle(row).display).toBe('grid');
            expect(getComputedStyle(row.querySelector('textarea')!).height).toContain('2lh');
        }
        document.body.classList.remove('is-mobile');
        expect(getComputedStyle(review).display).toBe('block');
        for (const row of notes) expect(getComputedStyle(row).display).toBe('block');
    } finally {
        document.body.classList.toggle('is-mobile', mobile);
        sheet.remove();
        style.remove();
    }
});

it('insets the phone writing controls without changing other inputs or the adapter height cap', () => {
    const style = document.createElement('style');
    style.textContent = readFileSync('src/tv-sheets.css', 'utf8');
    const fixture = document.createElement('div');
    fixture.innerHTML = `
      <div class="modal library-mobile-sheet library-ui library-finish-modal">
        <div class="library-finish-group is-review"><textarea></textarea></div>
        <textarea class="library-quick-note-input"></textarea>
        <div class="library-finish-group"><input type="text"></div>
      </div>
      <div class="modal library-mobile-sheet library-ui library-finish-modal library-book-highlight">
        <div class="library-finish-group"><div class="setting-group">
          <div class="setting-item"><div class="setting-item-info"></div><div class="setting-item-control"><textarea rows="4"></textarea></div></div>
          <div class="setting-item"><div class="setting-item-control"><input type="text"></div></div>
        </div></div>
      </div>`;
    document.head.append(style);
    document.body.append(fixture);
    const mobile = document.body.classList.contains('is-mobile');
    try {
        const rules = Array.from(style.sheet!.cssRules) as CSSStyleRule[];
        const prose = rules.find(rule => rule.selectorText?.includes('textarea.library-quick-note-input') && rule.style.padding)!;
        expect(prose.style.padding).toBe('8px 12px');
        expect(prose.style.borderRadius).toContain('--fd-radius-m');
        expect(prose.style.getPropertyValue('max-height')).toBe('');
        const fields = () => Array.from(fixture.querySelectorAll('textarea,input')).filter(el => el.matches(prose.selectorText));
        document.body.classList.remove('is-mobile');
        expect(fields()).toHaveLength(0);
        document.body.classList.add('is-mobile');
        expect(fields().map(el => el.tagName)).toEqual(['TEXTAREA','TEXTAREA','TEXTAREA','INPUT']);
        const highlight = fixture.querySelector('.library-book-highlight')!;
        expect(getComputedStyle(highlight.querySelector('.setting-item')!).flexDirection).toBe('column');
        expect(getComputedStyle(highlight.querySelector('.setting-item-control')!).width).toBe('100%');
        expect(getComputedStyle(highlight.querySelector('input')!).minHeight).toBe('44px');
        expect(getComputedStyle(highlight.querySelector('textarea')!).height).toContain('4lh');
        highlight.classList.add('library-sheet-short', 'library-sheet-compact');
        for (const row of highlight.querySelectorAll('.setting-item')) expect(getComputedStyle(row).display).toBe('grid');
        expect(getComputedStyle(highlight.querySelector('textarea')!).height).toContain('2lh');
        expect(getComputedStyle(highlight.querySelector('input')!).height).toBe('44px');
        expect(getComputedStyle(highlight.querySelector('.setting-item-info')!).width).toBe('auto');
    } finally {
        document.body.classList.toggle('is-mobile',mobile);
        fixture.remove();
        style.remove();
    }
});
