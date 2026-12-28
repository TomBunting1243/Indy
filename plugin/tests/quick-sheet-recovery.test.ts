import './quick-sheet-dom-mock';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {openQuickSheet, retainedQuickNoteDraft, type QuickSheetDeps} from '../src/quick-sheet-modal';
import {bindWidgetSettings} from '../src/widget-settings';

beforeEach(() => installObsidianDom());
afterEach(() => {document.body.empty(); vi.restoreAllMocks();});

const draft = 'First line\nSecond line';
function fixture(folded = true) {
    const h = createMockApp();
    const source = '---\nType: movie\nStatus: Queue\n---\n## Notes\nOriginal prose';
    const file = h.addFile('Library/Movies/Example.md', source) as unknown as TFile;
    Object.assign(h.raw.metadataCache, {getFileCache: () => ({frontmatter: {Type: 'movie', Status: 'Queue'}}),
        on: h.raw.vault.on, offref: h.raw.vault.offref});
    if (folded) bindWidgetSettings(h.app, {read: () => ({library: {'quick-actions.fields': false}}), revision: () => 'test'});
    const save = vi.fn(async () => {throw new Error('Rejected edit');});
    const remove = vi.fn(async () => {});
    const actions = {quickNote: save, deleteNote: remove, supports: (key: string) => key === 'note:note'} as unknown as QuickSheetDeps['actions'];
    const open = async () => {
        const sheet = openQuickSheet({app: h.app, file, kind: 'movie', actions, primary: null, images: {display: () => null}})!;
        const root = sheet.modalEl;
        const field = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Quick note"]')!;
        await vi.waitFor(() => expect(field.disabled).toBe(false));
        const fold = field.closest('details');
        const toggle = () => fold!.querySelector('summary')!.click();
        const hint = () => document.getElementById(field.getAttribute('aria-describedby') ?? '');
        const close = () => root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        const edit = () => {
            if (fold && !fold.open) toggle();
            field.focus();
            field.value = draft;
            field.dispatchEvent(new Event('input', {bubbles: true}));
            field.blur();
        };
        return {root, field, fold, toggle, hint, close, edit};
    };
    const unchanged = () => {
        expect(save).toHaveBeenCalledTimes(1);
        expect(remove).not.toHaveBeenCalled();
        expect(h.writes).toHaveLength(0);
        expect(retainedQuickNoteDraft(h.app, file)).toEqual({path: file.path, before: source, value: draft});
    };
    return {open, unchanged, save};
}

it('reveals a failed blur save after collapse without stealing focus or retrying', async () => {
    const {open, unchanged} = fixture();
    const s = await open();
    expect(s.fold?.open).toBe(false);
    s.edit();
    s.toggle();
    const other = s.root.querySelector<HTMLElement>('.library-qs-delete')!;
    other.focus();
    await vi.waitFor(() => expect(s.hint()?.textContent).toContain('Your draft is still here'));
    expect(s.fold?.open).toBe(true);
    expect(document.activeElement).toBe(other);
    expect(s.field.value).toBe(draft);
    unchanged();
});

it.each(['Close', 'Delete'])('reveals the copy warning before blocking %s and restores the failed draft on reopen', async action => {
    const {open, unchanged} = fixture();
    const s = await open();
    s.edit();
    await vi.waitFor(() => expect(s.hint()?.textContent).toContain('Your draft is still here'));
    s.toggle();
    expect(s.fold?.open).toBe(false);
    if (action === 'Close') s.close();
    else s.root.querySelector<HTMLElement>('.library-qs-delete')!.click();
    await vi.waitFor(() => expect(s.hint()?.textContent).toContain('Copy your draft before closing'));
    expect(s.fold?.open).toBe(true);
    expect(s.hint()?.closest('details')).toBe(s.fold);
    expect(document.activeElement).toBe(s.field);
    expect(s.root.isConnected).toBe(true);
    unchanged();
    s.close();
    expect(s.root.isConnected).toBe(false);
    const again = await open();
    expect(again.field.value).toBe(draft);
    expect(again.hint()?.textContent).toContain('Your draft is still here');
    expect(again.fold?.open).toBe(true);
    expect(document.activeElement).not.toBe(again.field);
    again.close();
    expect(again.root.isConnected).toBe(true);
    again.close();
    expect(again.root.isConnected).toBe(false);
    unchanged();
});

it('leaves a pristine disclosure collapsed and stock sheets unfolded', async () => {
    for (const folded of [true, false]) {
        const {open, save} = fixture(folded);
        const s = await open();
        expect(s.fold?.open).toBe(folded ? false : undefined);
        expect(s.hint()).toBeNull();
        s.close();
        expect(s.root.isConnected).toBe(false);
        expect(save).not.toHaveBeenCalled();
    }
});
