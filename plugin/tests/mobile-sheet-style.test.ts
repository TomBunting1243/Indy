import {readFileSync} from 'node:fs';
import {afterEach, expect, it} from 'vitest';

// Exercise the shipped selectors against both Obsidian button conventions.
// JSDOM exposes nested CSS via CSSOM but doesn't paint color-mix or safe areas.
function sheet(file: string) {
    const style = new CSSStyleSheet();
    style.replaceSync(readFileSync('src/' + file + '.css', 'utf8'));
    return Array.from(style.cssRules);
}
afterEach(() => {
    document.body.replaceChildren();
    document.body.classList.remove('is-mobile');
});

it('caps standalone phone receipts and their settled width at both safe edges', () => {
    const rule = sheet('interaction').find(entry => entry.cssText.includes('--library-toast-cap:')) as CSSStyleRule;
    document.body.innerHTML = '<div class="notice library-toast"></div><div class="notice library-toast library-one-receipt"></div>';
    const [toast, inline] = document.body.children;
    document.body.classList.add('is-mobile');
    expect(toast.matches(rule.selectorText)).toBe(false);
    document.body.classList.add('is-phone');
    try {
        expect(toast.matches(rule.selectorText)).toBe(true);
        expect(inline.matches(rule.selectorText)).toBe(false);
        const value = (name: string) => rule.style.getPropertyValue(name).replace(/\s/g, '');
        expect(value('box-sizing')).toBe('border-box');
        expect(value('margin-inline')).toBe('auto');
        expect(value('--library-toast-cap')).toBe('min(100%,100vw-env(safe-area-inset-left,0px)-env(safe-area-inset-right,0px)-24px)');
        expect(value('max-width')).toBe('var(--library-toast-cap)');
        expect(value('min-width')).toBe('min(var(--library-toast-settled-width,0px),var(--library-toast-cap))');
    } finally {document.body.classList.remove('is-phone');}
});

it.each(['mod-destructive', 'mod-warning'])('keeps %s out of neutral actions on both confirmation and game sheets', cls => {
    const interaction = sheet('interaction');
    const colors = interaction.find(rule => (rule as CSSMediaRule).conditionText === '(forced-colors: none)') as CSSMediaRule;
    const destructive = Array.from(colors.cssRules).find(rule => rule.cssText.includes('--color-red')) as CSSStyleRule;
    const neutral = interaction.find(rule => rule.cssText.includes('.library-confirm-sheet') && rule.cssText.includes('button:not(') && rule.cssText.includes('background: transparent;')) as CSSStyleRule;
    const personal = sheet('personal-appearance').find(rule => rule.cssText.includes('--personal-control:')) as CSSStyleRule;
    const game = Array.from(personal.cssRules).find(rule => rule.cssText.includes('background-color: var(--personal-control)') &&
        rule.cssText.includes('library-finish-actions')) as CSSStyleRule;
    const secondary = game.selectorText.replace('&', personal.selectorText);
    document.body.innerHTML = '<div class="modal library-ui library-mobile-sheet" data-sheet-size="task" data-folio-appearance="apple">' +
        '<div class="library-mobile-sheet-footer"><button>Cancel</button><button class="'+cls+'">Discard</button></div></div>';
    const root = document.body.firstElementChild!;
    const [cancel,discard] = root.querySelectorAll('button');
    for (const mobile of [true, false]) {
        document.body.classList.toggle('is-mobile',mobile);
        root.classList.add('library-finish-modal');
        cancel.parentElement!.classList.add('library-finish-actions');
        expect(cancel.matches(secondary)).toBe(true);
        expect(discard.matches(secondary)).toBe(false);
        expect(discard.matches(destructive.selectorText)).toBe(true);
        cancel.parentElement!.classList.remove('library-finish-actions');
        root.classList.remove('library-finish-modal');
    }
    document.body.classList.add('is-mobile');
    root.classList.remove('library-ui');
    root.classList.add('library-confirm-sheet');
    expect(cancel.matches(neutral.selectorText)).toBe(true);
    expect(discard.matches(neutral.selectorText)).toBe(false);
    expect(discard.matches(destructive.selectorText)).toBe(true);
    expect(destructive.cssText).toContain('var(--color-red)');
});


it('shares the viewport and safe-area rules with owned prompts only and clears the last row of an unpinned modal', () => {
    const rules = sheet('interaction').filter((rule): rule is CSSStyleRule => 'selectorText' in rule);
    const shell = rules.find(rule => rule.style.left.includes('--library-sheet-left'))!;
    const bottom = rules.find(rule => rule.selectorText.includes(':not(:has(> .library-mobile-sheet-footer))'))!;
    expect(shell.style.height).toContain('safe-area-inset-top');
    // JSDOM drops border shorthands containing env() when serializing CSSOM.
    const source = readFileSync('src/interaction.css', 'utf8');
    const geometry = source.split(shell.selectorText)[1].split('}')[0];
    expect(geometry).toContain('safe-area-inset-left');
    expect(geometry).toContain('safe-area-inset-right');
    expect(bottom.cssText).toContain('safe-area-inset-bottom');
    document.body.innerHTML = '<div class="prompt library-mobile-sheet" data-sheet-size="task"><div class="modal-content"></div></div>';
    const root = document.body.firstElementChild!;
    expect(root.matches(shell.selectorText)).toBe(false);
    document.body.classList.add('is-mobile');
    expect(root.matches(shell.selectorText)).toBe(true);
    root.classList.remove('library-mobile-sheet');
    expect(root.matches(shell.selectorText)).toBe(false);
    root.className = 'modal library-mobile-sheet';
    expect(root.matches(shell.selectorText)).toBe(true);
    expect(root.firstElementChild!.matches(bottom.selectorText)).toBe(true);
    const footer = document.createElement('div');
    footer.className = 'library-mobile-sheet-footer';
    root.append(footer);
    expect(root.firstElementChild!.matches(bottom.selectorText)).toBe(false);
});

it('keeps the native month picker sized by its value and styled only inside mobile finish groups', () => {
    const rules = sheet('interaction').filter((rule): rule is CSSStyleRule => 'selectorText' in rule);
    document.body.innerHTML = '<div class="modal library-mobile-sheet"><div class="library-finish-group"><input type="month"></div></div>';
    const input = document.querySelector('input')!;
    const month = rules.find(rule => rule.selectorText.includes('month') && rule.style.borderRadius)!;
    expect(input.matches(month.selectorText)).toBe(false);
    document.body.classList.add('is-mobile');
    expect(input.matches(month.selectorText)).toBe(true);
    expect(month.style.borderRadius).toBe('var(--folio-radius-m)');
    expect(month.style.background).toBe('var(--interactive-normal)');
    expect(month.style.fontFamily).toBe('var(--font-interface)');
    expect(month.style.fontVariantNumeric).toBe('tabular-nums');
    expect(month.style.padding).toBe('0px 8px');
    expect(month.style.width).toBe('');
    expect(month.style.appearance).toBe('');
    // JSDOM omits max() with custom properties from the parsed declaration.
    const type = rules.find(rule => rule.selectorText.includes(':is(input,textarea,select)') && input.matches(rule.selectorText))!;
    const shared = readFileSync('src/interaction.css', 'utf8').split(type.selectorText)[1].split('}')[0];
    expect(shared).toMatch(/font-size:\s*max\(16px,/u);
    const focus = rules.find(rule => rule.selectorText === month.selectorText + ':focus-visible')!;
    expect(focus.style.outlineOffset).toBe('2px');
    input.type = 'date';
    expect(input.matches(month.selectorText)).toBe(false);
    input.type = 'month';
    input.parentElement!.className = '';
    expect(input.matches(month.selectorText)).toBe(false);
});

it('centers short mobile confirmations without losing the start of overflowing content', () => {
    const rules = sheet('interaction').filter((rule): rule is CSSStyleRule => 'selectorText' in rule);
    document.body.innerHTML = '<div class="modal library-mobile-sheet library-confirm-sheet"><div class="modal-content"></div></div>';
    const content = document.querySelector('.modal-content')!;
    const centered = rules.find(rule => rule.selectorText.includes('library-confirm-sheet') && rule.style.justifyContent)!;
    expect(content.matches(centered.selectorText)).toBe(false);
    document.body.classList.add('is-mobile');
    expect(content.matches(centered.selectorText)).toBe(true);
    expect(centered.style.justifyContent).toBe('safe center');
    expect(rules.some(rule => rule.style.overflowY === 'auto' && content.matches(rule.selectorText))).toBe(true);
});
