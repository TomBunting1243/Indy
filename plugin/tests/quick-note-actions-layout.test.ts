import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it.each([
    ['library-quick-sheet', '156px', ['Log rewatch…']],
    ['library-seen', '280px', ['Skip', 'Not seen', 'Seen']],
] as const)('shares the free space around Undo with the existing %s actions only while compact', (kind, width, labels) => {
    const style = document.createElement('style');
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/quick-sheet.css', 'utf8'));
    style.textContent = [...sheet.cssRules].filter(rule =>
        /library-note-beside-actions|library-qs-note|modal-content|library-finish-actions/u.test(rule.cssText))
        .map(rule => rule.cssText).join('\n');
    const modal = document.createElement('div');
    modal.className = 'modal library-mobile-sheet library-sheet-short ' + kind;
    modal.innerHTML = '<div class="library-sheet-grabber"></div><div class="modal-header">' +
        '<div class="modal-title">Have you seen these? <span class="library-one-count">1 of 1</span></div></div>' +
        '<button aria-label="Close" class="modal-header-button mod-raised"></button>' +
        '<div class="modal-content"><div class="setting-item library-qs-note"><textarea class="library-quick-note-input"></textarea></div></div>' +
        '<div class="library-finish-actions library-mobile-sheet-footer"></div>';
    const content = modal.querySelector('.modal-content')!;
    const footer = modal.querySelector('.library-mobile-sheet-footer')!;
    for (const label of labels) footer.appendChild(document.createElement('button')).textContent = label;
    const area = modal.querySelector('textarea')!;
    const close = modal.querySelector('.modal-header-button')!;
    const title = modal.querySelector('.modal-title')!;
    const grabber = modal.querySelector('.library-sheet-grabber')!;
    const page = document.createElement('div');
    if (kind === 'library-seen') {
        page.className = 'library-one-page';
        page.append(area.parentElement!);
        content.append(page);
    }
    const before = document.body.className;
    document.body.classList.add('is-mobile', 'is-phone');
    document.head.append(style);
    document.body.append(modal);
    try {
        modal.style.setProperty('--library-note-obstruction', '102px');
        modal.classList.add('library-note-beside-actions');
        expect(getComputedStyle(content).position).not.toBe('absolute');
        modal.classList.add('library-sheet-compact');
        expect(getComputedStyle(modal).getPropertyValue('--library-note-actions-width')).toBe(width);
        for (const el of [content, footer]) {
            const box = getComputedStyle(el);
            expect(box.position).toBe('absolute');
            expect(box.top).toContain('var(--library-note-obstruction) + 4px');
            expect(box.bottom).toBe('var(--library-note-safe-bottom)');
            expect(box.marginTop).toBe('0px');
            expect(box.marginBottom).toBe('0px');
            expect(box.paddingTop).toBe('0px');
        }
        expect(getComputedStyle(content).insetInline).toContain('var(--library-note-actions-width) + 12px');
        expect(getComputedStyle(footer).width).toBe('var(--library-note-actions-width)');
        expect(getComputedStyle(footer).gap).toBe('8px');
        expect(getComputedStyle(footer).flexWrap).toBe('nowrap');
        expect(getComputedStyle(footer.firstElementChild!).minHeight).toBe('44px');
        expect(getComputedStyle(modal.querySelector('textarea')!).height).toBe('56px');
        expect(getComputedStyle(modal.querySelector('.modal-header')!).position).not.toBe('absolute');
        const closeStyle = getComputedStyle(close).cssText;
        // The upper row suppresses only the title's paint, keeping its original layout and accessible title/count.
        const titleLayout = () => {
            const box = getComputedStyle(title);
            return [box.display, box.position, box.width, box.height];
        };
        const normalTitleLayout = titleLayout();
        const accessibleTitle = () => {
            expect(getComputedStyle(title).visibility).toBe('visible');
            expect(getComputedStyle(title).display).not.toBe('none');
            expect(title.closest('[aria-hidden="true"], [hidden], [inert]')).toBeNull();
            expect(title.textContent).toBe('Have you seen these? 1 of 1');
            expect(titleLayout()).toEqual(normalTitleLayout);
        };
        const visibleTitle = () => {
            accessibleTitle();
            expect(getComputedStyle(title).opacity).toBe('1');
            expect(getComputedStyle(title).pointerEvents).not.toBe('none');
        };
        visibleTitle();
        modal.style.setProperty('--library-note-upper-top', '8px');
        modal.style.setProperty('--library-note-close-space', '70px');
        modal.classList.add('library-note-above-notices');
        for (const el of [content, footer]) {
            expect(getComputedStyle(el).top).toBe('var(--library-note-upper-top)');
            expect(getComputedStyle(el).height).toBe('44px');
        }
        expect(getComputedStyle(footer).insetInlineEnd).toBe('var(--library-note-close-space)');
        expect(getComputedStyle(content).insetInlineEnd).toContain('var(--library-note-close-space)');
        expect(getComputedStyle(grabber).visibility).toBe('hidden');
        accessibleTitle();
        expect(getComputedStyle(title).opacity).toBe('0');
        expect(getComputedStyle(title).pointerEvents).toBe('none');
        expect(getComputedStyle(close).cssText).toBe(closeStyle);
        expect(getComputedStyle(area.parentElement!).paddingBlock).toBe('0px');
        if (kind === 'library-seen') expect(getComputedStyle(page).scrollPaddingBlock).toBe('0px');
        for (const el of [area, ...footer.children]) {
            expect(getComputedStyle(el).height).toBe('44px');
            expect(getComputedStyle(el).fontSize).toBe('16px');
        }
        modal.classList.remove('library-sheet-compact');
        visibleTitle();
        modal.classList.add('library-sheet-compact');
        accessibleTitle();
        expect(getComputedStyle(title).opacity).toBe('0');
        expect(getComputedStyle(title).pointerEvents).toBe('none');
        modal.classList.remove('library-note-above-notices');
        expect(getComputedStyle(grabber).visibility).toBe('visible');
        visibleTitle();
        expect(getComputedStyle(area).height).toBe('56px');
        area.focus();
        modal.classList.remove('library-note-beside-actions');
        expect(getComputedStyle(content).position).not.toBe('absolute');
        expect(getComputedStyle(footer).position).not.toBe('absolute');

        const room = '--library-note-room';
        if (kind === 'library-seen') {
            expect(getComputedStyle(content).getPropertyValue(room)).toBe('');
            return;
        }
        const box = getComputedStyle(content);
        const row = getComputedStyle(area.parentElement!);
        expect(row.minHeight).toBe('44px');
        // jsdom evaluates clamp with lengths but cannot resolve the viewport and hardware insets.
        const probe = document.createElement('div');
        for (const [height, bottom, margin, padding] of [[167, 0, 0, 0], [168, 0, 1, 0],
            [189, 21, 1, 0], [187, 0, 12, 4], [208, 0, 12, 8]]) {
            const available = box.getPropertyValue(room)
                .replace('var(--library-sheet-height,100dvh)', height + 'px')
                .replace('env(safe-area-inset-top,0px)', '0px')
                .replace('env(safe-area-inset-bottom,0px)', bottom + 'px');
            probe.style.marginBottom = box.marginBottom.replace('var(--library-note-room)', available);
            probe.style.paddingBlock = row.paddingBlock.replace('var(--library-note-room)', available);
            expect(probe.style.marginBottom).toBe('calc(' + margin + 'px)');
            expect(probe.style.paddingBlock).toBe('calc(' + padding + 'px)');
        }
        modal.classList.add('library-note-beside-actions');
        expect(getComputedStyle(content).getPropertyValue(room)).toBe('');
        expect(getComputedStyle(content).marginBottom).toBe('0px');
    } finally {
        document.body.className = before;
        style.remove();
        modal.remove();
    }
});

it('scrolls a Seen warning with its page while editing a compact Quick note, including on return from split', () => {
    const style = document.createElement('style');
    style.textContent = ['quick-sheet', 'interaction'].map(name => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(readFileSync('src/' + name + '.css', 'utf8'));
        return [...sheet.cssRules].filter(rule => rule.cssText.includes('.modal-content.library-finish'))
            .map(rule => rule.cssText).join('\n');
    }).join('\n');
    const modal = document.createElement('div');
    modal.className = 'modal library-mobile-sheet library-one-at-a-time library-seen library-sheet-short library-sheet-compact';
    modal.innerHTML = '<div class="modal-content library-finish"><div class="library-one-page">' +
        '<div class="setting-item library-qs-note"><textarea class="library-quick-note-input"></textarea></div></div>' +
        '<div class="library-finish-error" role="status">Resolve the existing warning before continuing.</div></div>' +
        '<div class="library-finish-actions library-mobile-sheet-footer"><button>Skip</button><button>Not seen</button><button>Seen</button></div>';
    const content = modal.querySelector('.modal-content')!;
    const page = content.querySelector('.library-one-page')!;
    const area = page.querySelector('textarea')!;
    const status = content.querySelector('[role=status]')!;
    const mobile = document.body.classList.contains('is-mobile');
    document.body.classList.add('is-mobile');
    document.head.append(style);
    document.body.append(modal);
    const scrollingTogether = () => {
        expect(getComputedStyle(content).overflowY).toBe('auto');
        const box = getComputedStyle(page);
        expect(box.flex).toBe('0 0 auto');
        expect(box.maxHeight).toBe('none');
        expect(box.overflowX).toBe('visible');
        expect(box.overflowY).toBe('visible');
    };
    try {
        area.focus();
        scrollingTogether();
        const receipt = document.createElement('div');
        receipt.className = 'notice library-one-receipt';
        content.append(receipt);
        scrollingTogether();
        receipt.remove();
        modal.classList.add('library-note-beside-actions');
        area.blur();
        scrollingTogether();
        area.focus();
        modal.classList.remove('library-note-beside-actions');
        scrollingTogether();
        status.textContent = '';
        expect(getComputedStyle(page).overflowY).toBe('auto');
        status.textContent = 'Still pending';
        modal.classList.remove('library-sheet-compact');
        expect(getComputedStyle(page).overflowY).toBe('auto');
        modal.classList.add('library-sheet-compact');
        area.blur();
        expect(getComputedStyle(page).overflowY).toBe('auto');
    } finally {
        document.body.classList.toggle('is-mobile', mobile);
        style.remove();
        modal.remove();
    }
});
