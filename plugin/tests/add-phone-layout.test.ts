import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {JackLens, defineSchema} from '../src/lens';
import {installObsidianDom, Notice, Scope, setIcon} from './obsidian-mock';

// Test selector ownership against JackPicker's rendered structures. CSSOM does
// not simulate a keyboard or paint the sheet. Geometry belongs to phone QA.
const sheet = new CSSStyleSheet();
const css = readFileSync('src/tv-sheets.css', 'utf8');
sheet.replaceSync(css);

function child(parent: CSSStyleSheet | CSSGroupingRule, pattern: string): CSSStyleRule {
    return Array.from(parent.cssRules).find(rule =>
        ('selectorText' in rule ? String(rule.selectorText) : rule.cssText.split('{')[0]).includes(pattern)
    ) as CSSStyleRule;
}

it('keeps the compact preview inset and its sticky actions separate from the search prompt', () => {
    const preview = child(sheet, '.jp-peek[role="dialog"] > .jp-peek-card');
    const root = document.createElement('div');
    root.innerHTML = '<div class="modal library-mobile-sheet jp-modal jp-sheet"><div class="jp is-compact" data-media-kind="movie">' +
        '<div class="jp-peek" role="dialog"><div class="jp-peek-card has-key-facts"></div></div>' +
        '<div class="jp-peek"><div class="jp-peek-card is-prompt"></div></div></div></div>';
    expect([...root.querySelectorAll(preview.selectorText)]).toEqual([root.querySelector('.has-key-facts')]);
    expect(preview.style.paddingBlock).toMatch(/^20px 0/);
    expect(child(preview, '.jp-peek-head').style.paddingInlineEnd).toBe('52px');
    const landscape = child(preview, '@container add-canvas (min-width: 520px) and (max-height: 499px)');
    const facts = child(landscape, '&.has-key-facts');
    expect(facts.style.getPropertyValue('--detail-art')).toBe('64px');
    expect(child(facts, '.jp-peek-body').style.marginTop).toBe('8px');
    const picker = root.querySelector<HTMLElement>('.jp')!;
    const step = document.createElement('div');
    step.className = 'jp-step-preview has-key-facts';
    picker.append(step);
    const overlay = picker.querySelector('.jp-peek-card')!;
    const compactFacts = facts.selectorText.replace('&', preview.selectorText);
    for (const kind of ['movie', 'book', 'tv', 'game']) {
        picker.dataset.mediaKind = kind;
        expect(overlay.matches(compactFacts)).toBe(true);
        expect(step.matches(compactFacts)).toBe(false);
    }
    picker.classList.remove('is-compact');
    expect(overlay.matches(compactFacts)).toBe(false);
    const actions = child(preview, '.jp-peek-actions');
    expect(actions.style.bottom).toMatch(/^0(px)?$/);
    expect(actions.style.background).toBe('');
    expect(css).toMatch(/& \.jp-peek-actions\s*\{[^}]*position: sticky;[^}]*background: var\(--modal-background,var\(--background-primary\)\)/u);
    // JSDOM drops the env() shorthand when serializing CSSOM.
    expect(css).toMatch(/& > \.jp-peek-actions\s*\{[^}]*padding-block:[^}]*safe-area-inset-bottom/u);
});

it('reserves the same landscape destination width with and without Details', () => {
    const compact = child(sheet, '.modal.jp-modal.jp-sheet .jp.is-compact[data-media-kind]');
    expect(compact.style.getPropertyValue('--jp-destination-width')).toBe('156px');
    const wide = child(compact, '@container add-canvas (min-width: 520px) and (max-height: 499px)');
    const preview = child(wide, '.jp-foot:has(.jp-show-detail):not(:has(.jp-link))');
    const details = child(preview, '&:has(.jp-secondary:not([hidden]))');
    expect(preview.style.gridTemplateColumns).toBe('minmax(0,1fr) var(--jp-destination-width) minmax(132px,auto)');
    expect(details.style.gridTemplateColumns).toBe('minmax(0,1fr) var(--jp-destination-width) 96px minmax(128px,auto)');
    expect(child(preview, '&:not(:has(.jp-destination))').style.gridTemplateColumns).toBe('minmax(0,1fr) auto');
    expect(child(preview, '&:not(:has(.jp-destination)):has(.jp-secondary').style.gridTemplateColumns).toBe('minmax(0,1fr) 100px auto');
    expect(child(compact, '& > .jp-foot').style.gridTemplateColumns).toBe('repeat(2,minmax(0,1fr))');
    const footer = document.createElement('div');
    footer.className = 'jp-foot';
    footer.innerHTML = '<div class="jp-summary"><button class="jp-show-detail"></button></div>' +
        '<div class="jp-actions"><select class="jp-destination"><option>In progress</option></select>' +
        '<button class="jp-secondary" hidden>Details</button><button class="mod-cta">Add</button></div>';
    const layout = preview.selectorText.replace('& ', '');
    const expanded = details.selectorText.replace('&', layout);
    expect(footer.matches(layout)).toBe(true);
    expect(footer.matches(expanded)).toBe(false);
    footer.querySelector('select')!.add(new Option('Backlog'));
    footer.querySelector('button.jp-secondary')!.removeAttribute('hidden');
    expect(footer.matches(expanded)).toBe(true);
    footer.querySelector('.jp-summary')!.appendChild(document.createElement('a')).className = 'jp-link';
    expect(footer.matches(layout)).toBe(false);
});

it('uses readable ink for the enabled compact Add receipt and its check only on mobile', () => {
    const mobile = child(sheet, 'body.is-mobile .modal.library-mobile-sheet.jp-modal.jp-sheet .jp.is-compact[data-media-kind]');
    const link = child(mobile, '> .jp-summary > button.jp-link:enabled');
    const root = document.createElement('body');
    root.className = 'is-mobile';
    root.innerHTML = '<div class="modal library-mobile-sheet jp-modal jp-sheet"><div class="jp is-compact" data-media-kind="game">' +
        '<div class="jp-foot"><div class="jp-summary"><button class="jp-link"><span class="library-saved-receipt-mark"></span>1 added</button>' +
        '<button class="jp-show-detail">Preview</button></div></div></div></div>';
    const button = root.querySelector('button')!;
    const selector = link.selectorText.replace('&', mobile.selectorText);
    expect(button.matches(selector)).toBe(true);
    expect(root.querySelector('.jp-show-detail')!.matches(selector)).toBe(false);
    expect(link.style.color).toBe('color-mix(in srgb, var(--color-green) 36%, var(--text-normal))');
    expect(link.style.background).toBe('');
    const mark = child(link, '& > .library-saved-receipt-mark');
    expect(mark.style.color).toBe('inherit');
    expect(mark.style.backgroundColor).toBe('color-mix(in srgb, var(--color-green) 18%, transparent)');
    button.disabled = true;
    expect(button.matches(selector)).toBe(false);
    button.disabled = false;
    root.classList.remove('is-mobile');
    expect(button.matches(selector)).toBe(false);
});

it('keeps a batch and added link together under full-width, naturally sized receipts', () => {
    const mobile = child(sheet, 'body.is-mobile .modal.library-mobile-sheet.jp-modal.jp-sheet .jp.is-compact[data-media-kind]');
    const wide = child(mobile, '@container add-canvas (min-width: 640px) and (max-height: 499px)');
    const dock = child(wide, '& > .jp-foot > .jp-receipts');
    expect(dock.style.maxHeight).toBe('89px');
    expect(dock.style.height).toBe('');
    expect(dock.style.gridColumn).toBe('1 / -1');
    expect(child(mobile, '&:not(.jp-step) > .jp-foot > .jp-receipts').style.paddingInlineEnd).toBe('16px');
    const count = child(wide, '[data-jp-batch]');
    const selector = count.selectorText.replace('& > ', '');
    const footer = document.createElement('div');
    footer.className = 'jp-foot';
    footer.innerHTML = '<div class="jp-summary"><span>Coming soon</span></div>' +
        '<div class="jp-actions"><select class="jp-destination"></select><button class="mod-cta">Add 2 books to queue</button></div>';
    expect(footer.matches(selector)).toBe(false);
    const caption = footer.querySelector('span')!;
    caption.setAttribute('data-jp-batch', '');
    caption.textContent = '2 books selected';
    expect(footer.matches(selector)).toBe(true);
    footer.insertAdjacentHTML('afterbegin', '<div class="jp-receipts"><div class="jp-progress">Adding…</div></div>');
    expect(footer.matches(selector)).toBe(true);
    caption.insertAdjacentHTML('afterend', '<button class="jp-link">1 added</button>');
    expect(footer.matches(selector)).toBe(true);
    expect(count.style.gridTemplateColumns).toBe('minmax(0, 1fr) var(--jp-destination-width) minmax(132px, auto)');
    for (const name of ['.jp-summary', '.jp-destination', '.mod-cta']) {
        expect(child(count, name).style.gridColumn).toBe('auto');
    }
    const extra = footer.querySelector('.jp-actions')!.appendChild(document.createElement('button'));
    extra.className = 'jp-secondary';
    expect(footer.matches(selector)).toBe(false);
    extra.hidden = true;
    expect(footer.matches(selector)).toBe(true);
    footer.classList.add('is-post-save-idle');
    expect(footer.matches(selector)).toBe(false);
    footer.classList.remove('is-post-save-idle');
    footer.querySelector('select')!.remove();
    expect(footer.matches(selector)).toBe(false);
});

it('reserves the sticky Close band and at least one complete result at keyboard height', () => {
    const mobile = child(sheet, 'body.is-mobile .modal.library-mobile-sheet.jp-modal.jp-sheet .jp.is-compact[data-media-kind]');
    const short = child(mobile, '@container add-canvas (min-width: 640px) and (max-height: 240px)');
    const picker = child(short, '&:not(.jp-step):has(> .jp-foot > .jp-receipts)');
    expect(picker.style.overflowY).toBe('auto');
    expect(child(picker, '.jp-head').style.position).toBe('sticky');
    expect(child(picker, '.jp-head').style.minHeight).toBe(picker.style.scrollPaddingTop);
    expect(child(picker, '.jp-main').style.minHeight).toBe('78px');
    expect(child(picker, '.jp-foot').style.rowGap).toBe('4px');
});

it('insets the complete list and swipe rows from the short receipt sheet scrollbar', () => {
    const mobile = child(sheet, 'body.is-mobile .modal.library-mobile-sheet.jp-modal.jp-sheet .jp.is-compact[data-media-kind]');
    const short = child(mobile, '@container add-canvas (min-width: 640px) and (max-height: 240px)');
    const picker = child(short, '&:not(.jp-step):has(> .jp-foot > .jp-receipts)');
    const gutter = child(picker, '.jp-main > .jp-results:has(> .jp-list[role=listbox])');
    expect(gutter).toBeDefined();
    expect(gutter.style.boxSizing).toBe('border-box');
    expect(gutter.style.paddingInlineEnd).toBe('16px');
    expect(gutter.style.paddingBlock).toBe('');
    const root = document.createElement('div');
    root.className = 'jp';
    root.innerHTML = '<div class="jp-main"><div class="jp-results"><div class="jp-list" role="listbox">' +
        '<div class="jp-swipe"><button class="jp-row"></button></div></div></div></div>' +
        '<div class="jp-foot"><div class="jp-receipts"></div></div>';
    const selector = gutter.selectorText.replace('&', picker.selectorText.replace('&', '.jp'));
    const results = root.querySelector('.jp-results')!;
    expect(results.matches(selector)).toBe(true);
    const list = root.querySelector('.jp-list')!;
    list.className = 'jp-grid';
    expect(results.matches(selector)).toBe(false);
    list.className = 'jp-list';
    root.classList.add('jp-step');
    expect(results.matches(selector)).toBe(false);
    root.classList.remove('jp-step');
    root.querySelector('.jp-receipts')!.remove();
    expect(results.matches(selector)).toBe(false);
});

it.each([false, true])('tracks real book batch counts through last-row picks and poster round trips (locked=%s)', locked => {
    installObsidianDom();
    class Modal {
        scope = new Scope();
        modalEl = document.createElement('div');
        contentEl = this.modalEl.createDiv();
        open() {document.body.append(this.modalEl); this.onOpen();}
        close() {this.onClose(); this.modalEl.remove();}
        onOpen() {}
        onClose() {}
    }
    const rows = ['Harbor Walks', 'Harbor Lights', 'Harbor Almanac'].map(title => ({title}));
    const picker = JackPicker().openSheet({}, {
        id: 'book-add', title: 'Add book', compact: true, multi: true, noun: ['book', 'books'],
        Lens: JackLens, obsidian: {Modal, Notice, Scope, setIcon},
        destinations: ['Queue', 'Reading'], lockDestination: locked, idleSummary: () => 'Coming soon',
        keyOf: (row: typeof rows[number]) => row.title,
        sources: {local: {label: 'Library', rows: () => rows, schema: defineSchema({text: ['title']}),
            item: (row: typeof rows[number]) => row, preview: async () => ({})}},
    });
    try {
        const root: HTMLElement = picker.picker.root;
        const click = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!.click();
        const pick = (index: number) => click(`[role=option][data-index="${index}"]`);
        const caption = () => root.querySelector('[data-jp-batch]')?.textContent;
        expect(caption()).toBeUndefined();
        pick(2);
        expect(root.querySelector('.jp-show-detail')?.textContent).toContain('Harbor Almanac');
        expect(caption()).toBeUndefined();
        pick(1);
        expect(caption()).toBe(locked ? undefined : '2 books selected');
        expect(root.querySelector('.mod-cta')?.textContent).toBe('Add 2 books to queue');
        click('.jp-view button:last-of-type');
        expect(root.querySelectorAll('.jp-card.is-selected')).toHaveLength(2);
        pick(0);
        expect(caption()).toBe(locked ? undefined : '3 books selected');
        click('.jp-view button:first-of-type');
        expect(root.querySelectorAll('.jp-row.is-selected')).toHaveLength(3);
        pick(0);
        expect(caption()).toBe(locked ? undefined : '2 books selected');
        pick(1);
        expect(caption()).toBeUndefined();
        expect(root.querySelector('.jp-show-detail')?.textContent).toContain('Harbor Almanac');
    } finally {picker.close();}
});

it('caps the manual Quick note on a short sheet without shrinking the touch target', () => {
    const manual = child(sheet, 'body.is-mobile .modal.jp-modal.jp-sheet.library-add-sheet[data-folio-appearance] .jp-step.is-compact');
    const review = child(child(manual, '& > .jp-step-body'), '.library-finish:not(.library-add-watch)');
    const note = child(child(review, '@container add-canvas (max-height: 240px)'), 'textarea');
    expect(note.style.minHeight).toBe('44px');
    expect(note.style.height).toContain('--library-sheet-field-max-height');
});

it('hands Close to a visible Add preview or naming prompt only for its lifetime', () => {
    const rule = child(sheet, '.jp-modal.jp-sheet:not([hidden],[inert]):has(');
    expect(rule.style.display).toBe('none');
    const host = document.implementation.createHTMLDocument().body;
    host.className = 'is-mobile';
    host.innerHTML = '<div class="modal library-mobile-sheet jp-modal jp-sheet">' +
        '<div class="modal-header-button"><svg class="lucide-x"></svg></div><div class="modal-header-button"></div>' +
        '<div class="modal-content"><div class="jp is-compact" data-media-kind="book"><div class="jp-peek"></div></div></div></div>';
    const picker = host.querySelector('.jp')!;
    const peek = host.querySelector('.jp-peek')!;
    const hidden = () => [...host.ownerDocument.querySelectorAll(rule.selectorText)];
    expect(hidden()).toEqual([]);
    peek.setAttribute('role', 'dialog');
    expect(hidden()).toEqual([host.querySelector('.modal-header-button')]);
    for (const attr of ['hidden', 'inert']) {
        picker.setAttribute(attr, '');
        expect(hidden()).toEqual([]);
        picker.removeAttribute(attr);
    }
    peek.removeAttribute('role');
    peek.innerHTML = '<div class="jp-peek-card is-prompt"><button class="modal-close-button"></button></div>';
    expect(hidden()).toEqual([host.querySelector('.modal-header-button')]);
    peek.remove();
    expect(hidden()).toEqual([]);
});

it('constrains only multi-result landscape posters and keeps the shared Book toolbar icon-only', () => {
    const mobile = child(sheet, 'body.is-mobile .modal.library-mobile-sheet.jp-modal.jp-sheet .jp.is-compact[data-media-kind]');
    const wide = child(mobile, '@container add-canvas (width > 430px)');
    expect(child(wide, '.jp-manual-label').style.display).toBe('inline');
    const short = child(sheet, '@container add-canvas (min-width: 640px) and (max-height: 240px)');
    const book = child(child(short, '.modal.library-mobile-sheet.jp-modal.jp-sheet'), '& .jp.is-compact[data-media-kind="book"]');
    expect(child(book, '.jp-manual-label').style.display).toBe('none');
    const posters = child(mobile, '&:not(.has-one-match) .jp-results > .jp-grid[role=');
    const art = (height: number) => child(child(posters,
        `@container add-canvas (min-width: 520px) and (max-height: ${height}px)`), '.jp-card .jp-cover').style;
    expect([art(499).width, art(499).height]).toEqual(['68px', '102px']);
    expect([art(240).width, art(240).height]).toEqual(['32px', '48px']);
});

it('counts landscape poster options independently of groups, wrappers, selection and focus', () => {
    const mobile = child(sheet, 'body.is-mobile .modal.library-mobile-sheet.jp-modal.jp-sheet .jp.is-compact[data-media-kind]');
    const posters = child(mobile, '&:not(.has-one-match) .jp-results > .jp-grid[role=');
    const landscape = child(posters, '@container add-canvas (min-width: 640px) and (min-height: 241px) and (max-height: 499px)');
    const sparse = child(landscape, '&:has([data-index="1"])');
    const three = child(sparse, '&:has([data-index="2"])');
    const selector = sparse.selectorText.replace('&', '.jp-grid');
    const grid = document.createElement('div');
    grid.className = 'jp-grid';
    grid.innerHTML = '<div class="jp-group jp-book-source"></div><button class="jp-card" data-index="0"></button>' +
        '<div class="jp-google-result"><a class="jp-google-volume"></a></div><div class="jp-more"></div>';
    expect(grid.matches(selector)).toBe(false);
    grid.querySelector('.jp-google-result')!.insertAdjacentHTML('afterbegin',
        '<button class="jp-card" data-index="1"><div class="jp-cover"><span class="jp-badge"></span><span class="jp-check"></span></div>' +
        '<div class="jp-name">A long title that can wrap onto more than one line</div><div class="jp-meta">2021 · Susanna Clarke</div></button>');
    expect(grid.matches(selector)).toBe(true);
    grid.querySelector('[data-index="1"]')!.classList.add('is-selected', 'is-active');
    expect(grid.matches(selector)).toBe(true);
    expect(sparse.style.gridTemplateColumns).toBe('repeat(2, minmax(0, 1fr))');
    const cover = child(sparse, '.jp-card .jp-cover');
    expect([cover.style.width, cover.style.height]).toEqual(['56px', '84px']);
    expect(child(sparse, '.jp-card :is(.jp-name').style.textAlign).toBe('left');
    grid.insertAdjacentHTML('beforeend', '<button class="jp-card" data-index="2"></button>');
    expect(grid.matches(three.selectorText.replace('&', selector))).toBe(true);
    expect(three.style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
    grid.insertAdjacentHTML('beforeend', '<button class="jp-card" data-index="3"></button>');
    expect(grid.matches(selector)).toBe(false);
});

it('only reduces vertical result padding in the compact Library search prompt', () => {
    const personal = new CSSStyleSheet();
    personal.replaceSync(readFileSync('src/personal-appearance.css', 'utf8'));
    const scope = child(personal, '.library-ui:is(.prompt.library-search');
    const compact = child(scope, '&.prompt.library-search.library-sheet-compact .library-editor-suggest-row');
    expect(compact.style.paddingBlock).toBe('var(--fv-space-1, 4px)');
    expect(child(scope, '& .library-editor-suggest-row').style.minHeight).toBe('44px');
    expect(child(scope, '& .library-editor-suggest-title').style.overflowWrap).toBe('anywhere');
});
