import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import vendor from '../vendor/add-media/mediaModalUIV2.js';
import {installObsidianDom} from './obsidian-mock';

const ui = vendor as unknown as {
    retainLibraryUI(): () => void;
    createSearchInput(root: HTMLElement, options: {autoFocus: boolean}): HTMLInputElement;
    openFormModal(app: unknown, tp: unknown, options: object): Promise<unknown>;
    openChoiceModal(app: unknown, tp: unknown, options: object): Promise<unknown>;
    openRefinementSheet(root: HTMLElement, options: object): {panel: HTMLElement; close(): void};
    createResultsToolbar(root: HTMLElement, options: object): {countEl: HTMLElement};
    adoptLegacyResultsSurface(root: HTMLElement, modal: object, options: object): {viewButton: HTMLButtonElement};
    ResultSurfaceController: new (options: object) => {updateCount(count: number): void; destroy(): void};
};
let release: () => void;
beforeEach(() => {
    installObsidianDom();
    release = ui.retainLibraryUI();
});
afterEach(() => {
    release();
    document.body.replaceChildren();
    document.body.classList.remove('is-mobile');
});

it('uses one native checkbox activation for the mobile label and leaves desktop placement intact', async () => {
    class Modal {
        modalEl = document.body.createDiv('modal');
        contentEl = this.modalEl.createDiv('modal-content');
        open() {this.onOpen();}
        close() {this.onClose(); this.modalEl.remove();}
        onOpen() {}
        onClose() {}
    }
    for (const mobile of [true, false]) {
        document.body.classList.toggle('is-mobile', mobile);
        const result = ui.openFormModal({}, {obsidian: {Modal, Platform: {isMobile: mobile}}},
            {fields: [{key: 'favorite', label: 'Favourite', type: 'checkbox'}]});
        const label = document.querySelector<HTMLLabelElement>('label.jack-ui-field-label')!;
        const input = document.querySelector<HTMLInputElement>('input[type=checkbox]')!;
        expect(label.control).toBe(input);
        expect(label.contains(input)).toBe(mobile);
        expect(!!label.closest('.jack-compact-helper')).toBe(mobile);
        const change = vi.fn();
        input.addEventListener('change', change);
        label.click();
        expect(input.checked).toBe(true);
        expect(change).toHaveBeenCalledTimes(1);
        input.click();
        expect(input.checked).toBe(false);
        expect(change).toHaveBeenCalledTimes(2);
        document.querySelector<HTMLButtonElement>('.jack-ui-footer button.mod-cta')!.click();
        expect(await result).toEqual({favorite:false});
    }
});

it('exposes selected refinement rows before hiding their glyphs, only for compact helpers', () => {
    for (const mobile of [true, false]) {
        const root = document.body.createDiv();
        root.classList.toggle('jack-compact-helper', mobile);
        const {panel, close} = ui.openRefinementSheet(root, {
            sortOptions: ['Relevance', 'Name'], state: {sortValue: 'Relevance'}
        });
        const current = panel.querySelector<HTMLButtonElement>('[data-value="Relevance"]')!;
        const next = panel.querySelector<HTMLButtonElement>('[data-value="Name"]')!;
        const verify = (row: HTMLElement, selected: boolean) => {
            expect(row.classList.contains('is-selected')).toBe(selected);
            expect(row.getAttribute('aria-pressed')).toBe(mobile ? String(selected) : null);
            const check = row.querySelector('.jack-ui-option-check')!;
            expect(check.textContent).toBe(selected ? '✓' : '');
            expect(check.getAttribute('aria-hidden')).toBe(mobile ? 'true' : null);
        };
        verify(current, true);
        verify(next, false);
        next.click();
        verify(current, false);
        verify(next, true);
        expect(next.firstElementChild?.textContent).toBe('Name');
        close();
    }
});

it('uses the singular for a single result on mount and update, preserving custom labels', () => {
    expect(ui.createResultsToolbar(document.body.createDiv(), {count:1}).countEl.textContent).toBe('1 result');
    for (const label of [undefined, 'titles']) {
        const contentEl = document.body.createDiv(), listEl = contentEl.createDiv();
        const controller = new ui.ResultSurfaceController({contentEl, listEl, count:1, label, progressive:false});
        const text = () => contentEl.querySelector('.jack-ui-results-count')!.textContent;
        expect(text()).toBe(label ? '1 titles' : '1 result');
        controller.updateCount(0);
        expect(text()).toBe(label ? '0 titles' : '0 results');
        controller.updateCount(1);
        expect(text()).toBe(label ? '1 titles' : '1 result');
        controller.destroy();
    }
});

it('reserves a full search target in compact choices with and without the landscape keyboard', () => {
    const root = document.body.createDiv('jack-interface');
    const search = ui.createSearchInput(root, {autoFocus: false});
    const sizing = () => [getComputedStyle(search).minHeight, getComputedStyle(search).flexShrink];
    const original = sizing();
    root.classList.add('jack-compact-helper');
    for (const short of [false, true]) {
        root.classList.toggle('is-short-helper', short);
        expect(getComputedStyle(search).minHeight).toBe('44px');
        expect(getComputedStyle(search).flexShrink).toBe('0');
    }
    root.classList.remove('jack-compact-helper', 'is-short-helper');
    expect(sizing()).toEqual(original);
});

it('uses the popout window for search and refinement focus, and does not focus a retired target', () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const popup = frame.contentWindow as Window & typeof globalThis;
    installObsidianDom(popup);
    const callbacks: Array<{run: () => void; delay?: number; id: number}> = [];
    const schedule = vi.spyOn(popup as Window, 'setTimeout').mockImplementation((run, delay) => {
        const id = callbacks.length + 1001;
        callbacks.push({run: run as () => void, delay, id});
        return id;
    });
    const cancel = vi.spyOn(popup, 'clearTimeout').mockImplementation(() => {});
    try {
        const root = popup.document.body.createDiv('jack-interface');
        const input = ui.createSearchInput(root, {autoFocus: true});
        const focus = vi.spyOn(input, 'focus');
        const search = callbacks.at(-1)!;
        expect(search.delay).toBe(20);
        input.remove();
        search.run();
        expect(focus).not.toHaveBeenCalled();
        const current = ui.createSearchInput(root, {autoFocus: true});
        const currentFocus = vi.spyOn(current, 'focus');
        callbacks.at(-1)!.run();
        expect(currentFocus).toHaveBeenCalledOnce();
        const {panel, close} = ui.openRefinementSheet(root, {});
        const button = panel.querySelector<HTMLButtonElement>('button')!;
        const closeFocus = vi.spyOn(button, 'focus');
        const opening = callbacks.at(-1)!;
        expect(opening.delay).toBe(20);
        close();
        expect(cancel).toHaveBeenCalledWith(opening.id);
        opening.run(); // A frame/timer already delivered must still be harmless.
        expect(closeFocus).not.toHaveBeenCalled();
    } finally {
        schedule.mockRestore(); cancel.mockRestore(); frame.remove();
    }
});

it('restores the exact choice search generation on its popout frame, not a newer query from an old callback', async () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const popup = frame.contentWindow as Window & typeof globalThis;
    installObsidianDom(popup);
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(popup, 'requestAnimationFrame').mockImplementation(run => {frames.push(run); return frames.length;});
    const schedule = vi.spyOn(popup as Window, 'setTimeout').mockReturnValue(11);
    class Modal {
        modalEl = popup.document.body.createDiv('modal');
        contentEl = this.modalEl.createDiv('modal-content');
        open() {this.onOpen();}
        close() {this.onClose(); this.modalEl.remove();}
        onOpen() {}
        onClose() {}
    }
    try {
        const result = ui.openChoiceModal({}, {obsidian: {Modal, Platform: {isMobile: false}}},
            {items: Array.from({length: 10}, (_, n) => 'Example ' + n), refine: false, includeView: false});
        const search = () => popup.document.querySelector<HTMLInputElement>('.jack-ui-search')!;
        const change = (value: string) => {const field = search(); field.value = value; field.dispatchEvent(new popup.Event('input'));};
        change('Ex');
        const stale = frames.at(-1)!;
        change('Example');
        const current = frames.at(-1)!, input = search();
        const focus = vi.spyOn(input, 'focus'), range = vi.spyOn(input, 'setSelectionRange');
        stale(0);
        expect(focus).not.toHaveBeenCalled();
        current(0);
        expect(focus).toHaveBeenCalledOnce();
        expect(range).toHaveBeenCalledWith(7, 7);
        [...popup.document.querySelectorAll('button')].find(button => button.textContent === 'Cancel')!.click();
        expect(await result).toBeNull();
    } finally {
        raf.mockRestore(); schedule.mockRestore(); frame.remove();
    }
});

it('queues legacy layout on its list owner and ignores a removed list at frame delivery', () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const popup = frame.contentWindow as Window & typeof globalThis;
    installObsidianDom(popup);
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(popup, 'requestAnimationFrame').mockImplementation(run => {frames.push(run); return frames.length;});
    const schedule = vi.spyOn(popup as Window, 'setTimeout').mockReturnValue(11);
    try {
        const root = popup.document.body.createDiv('modal').createDiv('modal-content');
        const listEl = root.createDiv('jack-ui-list');
        listEl.createDiv('jack-ui-result');
        const modal = {viewMode: 'list', filtered: [{}], listEl, updateResults: vi.fn()};
        const {viewButton} = ui.adoptLegacyResultsSurface(root, modal, {listEl, surfaceId: 'qa-frame-owner'});
        const prior = frames.length;
        viewButton.click();
        expect(frames.length).toBeGreaterThan(prior);
        expect(listEl.dataset.jackResultsView).toBe('grid');
        const retired = frames.at(-1)!;
        listEl.remove();
        listEl.dataset.jackResultsView = 'retired';
        retired(0);
        expect(listEl.dataset.jackResultsView).toBe('retired');
        root.append(listEl);
        viewButton.click();
        listEl.dataset.jackResultsView = 'pending';
        frames.at(-1)!(0);
        expect(listEl.dataset.jackResultsView).toBe('list');
    } finally {
        raf.mockRestore(); schedule.mockRestore(); frame.remove();
    }
});
