import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import vendor from '../vendor/add-media/mediaModalUIV2.js';
import {installObsidianDom} from './obsidian-mock';

const ui = vendor as unknown as {
    retainLibraryUI(): () => void;
    createSearchInput(root: HTMLElement, options: {autoFocus: boolean}): HTMLInputElement;
    openFormModal(app: unknown, tp: unknown, options: object): Promise<unknown>;
    openRefinementSheet(root: HTMLElement, options: object): {panel: HTMLElement; close(): void};
    createResultsToolbar(root: HTMLElement, options: object): {countEl: HTMLElement};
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
