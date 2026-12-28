import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('keeps the inline picker within both safe edges only for mobile Library suggestions', () => {
    const css = new CSSStyleSheet();
    css.replaceSync(readFileSync('src/editor-surfaces.css', 'utf8'));
    const rule = Array.from(css.cssRules).find((rule): rule is CSSStyleRule =>
        'selectorText' in rule && String(rule.selectorText).includes('.suggestion-container:has('))!;
    const host = document.createElement('div');
    const popover = host.appendChild(document.createElement('div'));
    popover.className = 'suggestion-container';
    const item = popover.appendChild(document.createElement('div'));
    item.className = 'library-editor-suggest-row';
    expect(popover.matches(rule.selectorText)).toBe(false);
    host.className = 'is-mobile';
    expect(popover.matches(rule.selectorText)).toBe(true);
    item.className = 'library-editor-suggest-empty';
    expect(popover.matches(rule.selectorText)).toBe(true);
    item.className = 'suggestion-item';
    expect(popover.matches(rule.selectorText)).toBe(false);
    for (const side of ['left', 'right']) {
        expect(rule.style.getPropertyValue('--library-inline-' + side)).toContain('env(safe-area-inset-' + side);
        expect(rule.style.getPropertyValue('--library-inline-' + side)).toContain('10px');
        expect(rule.style.getPropertyValue(side)).toBe('var(--library-inline-' + side + ')');
    }
    expect(rule.style.width).toBe('calc(100vw - var(--library-inline-left) - var(--library-inline-right))');
    expect(rule.style.maxWidth).toBe(rule.style.width);
});

// Obsidian anchors short landscape suggestions five points above the caret
// and limits the outer border box. The list must remain the scroll owner.
it.each([
    {kind: 'link', row: 52, cap: 43.2812, bottom: 95.7188, caret: 117.28},
    {kind: 'lens', row: 44, cap: 45.6146, bottom: 93.3854, caret: 119.61},
    {kind: 'empty', row: 44, cap: 43.2812, bottom: 95.7188, caret: 117.28},
])('fits a complete first inline row above the caret ($kind)', ({kind, row, cap, bottom, caret}) => {
    const css = new CSSStyleSheet();
    css.replaceSync(readFileSync('src/editor-surfaces.css', 'utf8'));
    const host = document.createElement('div');
    host.className = 'is-mobile';
    host.innerHTML = '<div class="suggestion-container"><div class="suggestion"><div class="suggestion-item"></div></div></div>';
    const popup = host.firstElementChild as HTMLElement;
    const item = popup.querySelector('.suggestion-item')!;
    popup.style.bottom = bottom + 'px';
    popup.style.maxHeight = cap + 'px';
    const minimum = () => Array.from(css.cssRules).filter((r): r is CSSStyleRule =>
        'selectorText' in r && Boolean((r as CSSStyleRule).style.minHeight) && popup.matches(String(r.selectorText)));
    expect(minimum()).toHaveLength(0);
    if (kind === 'empty') {
        item.className = 'suggestion-empty library-editor-suggest-empty';
        item.setAttribute('role', 'status');
    } else {
        item.classList.add('library-editor-suggest-row');
        if (kind === 'lens') item.classList.add('library-editor-suggest-lens');
    }
    const style = minimum().at(-1)?.style;
    // Two 6px paddings, the 1px item margin and both fractional borders.
    const height = parseFloat(style?.minHeight ?? '0');
    expect(height).toBe(Math.ceil(row + 12 + 1 + 2 / 3));
    expect(208 - bottom - height).toBeGreaterThan(0);
    expect(caret - (208 - bottom)).toBeCloseTo(5, 2);
    expect(style?.overflow).toBe('');
    expect(style?.maxHeight).toBe('');
    popup.style.bottom = '';
    popup.style.top = '70px';
    expect(minimum()).toHaveLength(0);
});

it('reserves scrollbar clearance only on mobile inline lists with multiple Library rows', () => {
    const css = new CSSStyleSheet();
    css.replaceSync(readFileSync('src/editor-surfaces.css', 'utf8'));
    const host = document.createElement('div');
    host.className = 'is-mobile';
    host.innerHTML = '<div class="suggestion-container"><div class="suggestion"></div></div>';
    const list = host.querySelector('.suggestion')!;
    const clearance = () => Array.from(css.cssRules).find((rule): rule is CSSStyleRule =>
        'selectorText' in rule && Boolean((rule as CSSStyleRule).style.paddingInlineEnd) && list.matches(String(rule.selectorText)));
    list.innerHTML = '<div class="library-editor-suggest-empty" role="status"></div>';
    expect(clearance()).toBeUndefined();
    list.innerHTML = '<div class="suggestion-item"></div>'.repeat(2);
    expect(clearance()).toBeUndefined();
    list.firstElementChild!.classList.add('library-editor-suggest-row');
    expect(clearance()).toBeUndefined();
    list.lastElementChild!.classList.add('library-editor-suggest-row');
    expect(clearance()?.style.paddingInlineEnd).toBe('16px');
    expect(clearance()?.style.overflow).toBe('');
    host.className = '';
    expect(clearance()).toBeUndefined();
});

it('keeps Queue readable across dark mobile inline selection states outside forced colors', () => {
    const css = new CSSStyleSheet();
    css.replaceSync(readFileSync('src/editor-surfaces.css', 'utf8'));
    const media = Array.from(css.cssRules).find((rule): rule is CSSMediaRule =>
        'conditionText' in rule && rule.conditionText === '(forced-colors: none)')!;
    const blue = Array.from(media.cssRules).find((rule): rule is CSSStyleRule =>
        'selectorText' in rule && String(rule.selectorText).endsWith('.library-editor-suggest-status.is-blue'));
    expect(blue?.selectorText).toBe('body.is-mobile.theme-dark .suggestion-container .library-editor-suggest-row .library-editor-suggest-status.is-blue');
    expect(blue?.style.color).toBe('color-mix(in srgb, var(--color-blue) 60%, var(--text-normal))');

    // Scan 60 painted blue and computed blue, with normal text #dadada.
    const linear = (channel: number) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    for (const source of [[53, 120, 247], [2, 122, 255]]) {
        const [r, g, b] = source.map(channel => linear(Math.round(channel * 0.6 + 218 * 0.4)));
        const foreground = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        for (const background of [0x1b, 0x2a, 0x30]) {
            expect((foreground + 0.05) / (linear(background) + 0.05)).toBeGreaterThanOrEqual(4.5);
        }
    }
});

it('protects Watching in both light rows while retaining the existing selected dark rule', () => {
    const css = new CSSStyleSheet();
    css.replaceSync(readFileSync('src/editor-surfaces.css', 'utf8'));
    const media = Array.from(css.cssRules).find((rule): rule is CSSMediaRule =>
        'conditionText' in rule && rule.conditionText === '(forced-colors: none)')!;
    const green = Array.from(media.cssRules).find((rule): rule is CSSStyleRule =>
        'selectorText' in rule && String(rule.selectorText).includes('.library-editor-suggest-status.is-green'))!;
    expect(green.style.color).toBe('color-mix(in srgb, var(--color-green) 50%, var(--color-base-100))');
    const body = document.createElement('body');
    body.innerHTML = '<div class="suggestion-container"><div class="library-editor-suggest-row"><span class="library-editor-suggest-status is-green"></span></div></div>';
    const status = body.querySelector('span')!;
    for (const theme of ['theme-dark', 'theme-light']) {
        body.className = 'is-mobile ' + theme;
        status.parentElement!.classList.remove('is-selected');
        expect(status.matches(green.selectorText)).toBe(theme === 'theme-light');
        status.parentElement!.classList.add('is-selected');
        expect(status.matches(green.selectorText)).toBe(true);
        body.classList.remove('is-mobile');
        expect(status.matches(green.selectorText)).toBe(false);
    }
});
