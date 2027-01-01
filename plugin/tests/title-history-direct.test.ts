import {afterEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import type LibraryPlugin from '../src/main';
import {openTitleHistory} from '../src/title-history';
import * as history from '../src/title-history-data';
import {createMockApp, installObsidianDom, Notice} from './obsidian-mock';

vi.mock('../src/mobile-sheet', () => ({
    MobileSuggestModal: class {},
    MobileModal: class {
        modalEl = document.createElement('div');
        contentEl = this.modalEl.createDiv();
        constructor(public app: unknown) {}
        setTitle(title: string) {this.modalEl.createEl('h1', {text: title});}
        open() {document.body.append(this.modalEl); this.onOpen();}
        close() {this.onClose(); this.modalEl.remove();}
        dispose() {this.close();}
        onOpen() {}
        onClose() {}
    }
}));

afterEach(() => {
    document.body.replaceChildren();
    document.body.classList.remove('is-mobile');
    Notice.shown.length = 0;
});

function setup(medium: 'book' | 'game' = 'book') {
    installObsidianDom();
    const mock = createMockApp(), file = mock.addFile('Books/Title.md', '');
    mock.setActive(file);
    const target = {medium, file: file as unknown as TFile, path: file.path};
    const rows = [{file, title: 'Title'}];
    let changed: ((paths: string[]) => void) | undefined;
    const plugin = {app: mock.app, index: {
        rows: (kind: string) => kind === medium ? rows : [], on: (_event: string, listener: (paths: string[]) => void) => {
            changed = listener;
            return () => {changed = undefined;};
        }
    }} as unknown as LibraryPlugin;
    const read = vi.fn(async () => [{date: '2026-01-03', label: 'Finished'}]);
    const capture = vi.spyOn(history, 'captureHistory').mockReturnValue({active: () => true, invalidate: vi.fn(), read});
    const open = () => openTitleHistory(plugin, () => true, false, target);
    return {mock, rows, target, open, read, capture, change: () => changed?.([file.path])};
}

it('opens the exact active title with Done and no redundant routes', async () => {
    const {open, read} = setup();
    const dispose = open();
    await vi.waitFor(() => expect(document.querySelector('.history-events')?.textContent).toContain('Finished'));
    expect(read).toHaveBeenCalledTimes(1);
    expect([...document.querySelectorAll('button')].map(button => button.textContent)).toEqual(['Done']);
    dispose();
    expect(document.querySelector('.history-events')).toBeNull();
});

it.each(['replacement', 'rename', 'duplicate', 'expired'])('refuses a direct %s without fallback', reason => {
    const {mock, rows, target, open, read, capture} = setup();
    if (reason === 'replacement') rows[0].file = mock.addFile(target.path, '');
    if (reason === 'rename') rows[0].file.path = 'Books/New.md';
    if (reason === 'duplicate') rows.push(rows[0]);
    if (reason === 'expired') capture.mockReturnValue({active: () => false, invalidate: vi.fn(), read});
    open()();
    expect(read).not.toHaveBeenCalled();
    expect(Notice.shown.at(-1)?.message).toContain('title changed');
    expect(document.body.childElementCount).toBe(0);
});

it.each([
    [['2026-12-18', '2026-12-09', '2026-12-14'], '3 reading entries · 9–18 Dec 2026'],
    [['2026-11-25', '2026-12-01'], '2 reading entries · 25 Nov – 1 Dec 2026'],
    [['2026-01-02', '2025-12-20'], '2 reading entries · 20 Dec 2025 – 2 Jan 2026'],
    [['2026-12', '2026-12-18'], '2 reading entries'],
    [['2026-12-18', '2026-02-30', ''], '1 reading entry']
] as const)('summarizes only verified dates in %j', async (dates, expected) => {
    const {open, read} = setup();
    read.mockResolvedValue(dates.map(date => ({date, label: 'Read'})));
    const dispose = open();
    await vi.waitFor(() => expect(document.querySelector('.history-summary')?.textContent).toBe(expected));
    expect(document.querySelector('.history-path')).toBeNull();
    expect(document.querySelector('.history-nav .history-title')).toBeTruthy();
    dispose();
});

it('keeps one date for a start and a play session on the same day', async () => {
    const {open, read} = setup('game');
    read.mockResolvedValue(['Started playing', 'Played'].map(label => ({date: '2026-12-20', label})));
    const dispose = open();
    await vi.waitFor(() => expect(document.querySelector('.history-summary')?.textContent).toBe('2 entries · 20 Dec 2026'));
    dispose();
});

it('keeps the path for a same-medium namesake and the empty sentence without a zero', async () => {
    const {open, mock, rows, read} = setup();
    rows.push({file: mock.addFile('Other/Title.md', ''), title: 'Title'});
    read.mockResolvedValue([]);
    const dispose = open();
    await vi.waitFor(() => expect(document.querySelector('.history-path')?.textContent).toBe('Books/Title.md'));
    expect(document.querySelector('.history-summary')).toBeNull();
    expect(document.body.textContent).toContain('No dated reading entries yet');
    dispose();
});

it.each([true, false])('replaces Done only when a named native close is visible and focusable (%s)', async accessible => {
    const {open} = setup();
    const dispose = open();
    const sheet = document.querySelector<HTMLElement>('.library-title-history')!;
    const nativeClose = sheet.createEl('button', {cls: 'modal-close-button', attr: {'aria-label': 'Close'}});
    nativeClose.tabIndex = accessible ? 0 : -1;
    Object.defineProperty(nativeClose, 'getClientRects', {value: () => [new DOMRect(0, 0, 44, 44)]});
    const done = sheet.querySelector<HTMLButtonElement>('.history-done')!;
    done.focus();
    await vi.waitFor(() => expect(sheet.querySelector('.history-title')).toBeTruthy());
    expect(done.isConnected).toBe(!accessible);
    expect(document.activeElement).toBe(accessible ? nativeClose : done);
    dispose();
});

function mobileHistory() {
    const {open, read} = setup();
    document.body.classList.add('is-mobile');
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const trigger = document.body.createEl('button');
    trigger.focus();
    let finish!: () => void;
    read.mockImplementation(() => new Promise(resolve => {
        finish = () => resolve([{date: '2026-01-03', label: 'Finished'}]);
    }));
    const dispose = open();
    const nav = document.querySelector<HTMLElement>('.history-nav')!;
    const done = nav.querySelector<HTMLButtonElement>('.history-done')!;
    return {dispose, nav, done, finish, trigger};
}

function tabFrom(el: HTMLElement, shiftKey: boolean, modifiers: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', {key: 'Tab', shiftKey, ...modifiers, bubbles: true, cancelable: true});
    el.dispatchEvent(event);
    return event.defaultPrevented;
}

it.each(['loading', 'ready'])('starts direct mobile keyboard navigation inside History while %s', async phase => {
    const {nav, done, finish, dispose} = mobileHistory();
    const focus = vi.spyOn(nav, 'focus');
    const close = nav.closest('.library-title-history')!.createEl('button', {cls: 'modal-close-button', attr: {'aria-label': 'Close'}});
    Object.defineProperty(close, 'getClientRects', {value: () => [new DOMRect(0, 0, 44, 44)]});
    vi.spyOn(close, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 44, 44));
    await Promise.resolve();
    expect(done.classList.contains('history-keyboard-dismiss')).toBe(true);
    expect(document.activeElement).toBe(nav);
    expect(focus).toHaveBeenCalledWith({preventScroll: true});
    expect(nav.matches('[role="group"][aria-label="Title history"][tabindex="-1"]')).toBe(true);
    expect(done.tabIndex).toBe(0);
    expect(document.querySelector('.history-status')?.textContent).toBe('Reading history…');
    if (phase === 'ready') {
        finish();
        await vi.waitFor(() => expect(nav.querySelector('.history-title')).toBeTruthy());
        expect(document.activeElement).toBe(nav);
    }
    expect(tabFrom(nav, false)).toBe(false); // Forward Tab follows the native order to Done.
    expect(tabFrom(nav, true)).toBe(true);
    expect(document.activeElement).toBe(done);
    expect(tabFrom(done, true)).toBe(false);
    if (phase === 'loading') {
        finish();
        await vi.waitFor(() => expect(nav.querySelector('.history-title')).toBeTruthy());
    }
    expect(document.activeElement).toBe(done);
    expect(close.isConnected).toBe(true);
    expect(done.classList.contains('history-keyboard-dismiss')).toBe(true);
    expect([...nav.querySelectorAll('button')]).toEqual([done]);
    dispose();
    expect(tabFrom(nav, true)).toBe(false);
});

it.each(['inside', 'outside', 'suspended', 'closed'])('skips pending mobile History focus when %s', async reason => {
    const {nav, done, finish, dispose} = mobileHistory();
    const focus = vi.spyOn(nav, 'focus');
    if (reason === 'inside') done.focus();
    if (reason === 'outside') document.body.createEl('button').focus();
    if (reason === 'suspended') nav.parentElement!.setAttribute('inert', '');
    if (reason === 'closed') dispose();
    const active = document.activeElement;
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(active);
    if (reason !== 'closed') dispose();
});

it.each([false, true])('keeps desktop Tab on the sole Done control (shift %s)', async shift => {
    const {open} = setup();
    const dispose = open();
    const sheet = document.querySelector<HTMLElement>('.library-title-history')!;
    const done = sheet.querySelector<HTMLButtonElement>('.history-done')!;
    const close = sheet.createEl('button', {cls: 'modal-close-button', attr: {'aria-label': 'Close'}});
    close.tabIndex = -1;
    Object.defineProperty(close, 'getClientRects', {value: () => [new DOMRect(0, 0, 24, 24)]});
    done.focus();
    expect(tabFrom(done, shift)).toBe(true);
    await vi.waitFor(() => expect(sheet.querySelector('.history-title')).toBeTruthy());
    expect(tabFrom(done, shift)).toBe(true);
    expect(document.activeElement).toBe(done);
    for (const modifier of [{ctrlKey: true}, {altKey: true}, {metaKey: true}]) {
        expect(tabFrom(done, shift, modifier)).toBe(false);
    }
    close.tabIndex = 0;
    expect(tabFrom(done, shift)).toBe(false);
    close.remove();
    const other = sheet.createEl('button');
    Object.defineProperty(other, 'getClientRects', {value: () => [new DOMRect(0, 0, 24, 24)]});
    expect(tabFrom(done, shift)).toBe(false);
    other.disabled = true;
    expect(tabFrom(done, shift)).toBe(true);
    const selection = document.getSelection()!;
    selection.selectAllChildren(sheet.querySelector('.history-title')!);
    expect(tabFrom(done, shift)).toBe(false);
    expect(selection.toString()).toBe('Title');
    selection.removeAllRanges();
    done.click();
    expect(sheet.isConnected).toBe(false);
    dispose();
});

it('keeps a single focused Done as the mobile host replaces, repurposes and removes its close', async () => {
    const {nav, done, finish, dispose} = mobileHistory();
    const sheet = nav.closest<HTMLElement>('.library-title-history')!;
    const close = sheet.createDiv('modal-close-button');
    vi.spyOn(close, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 44, 44));
    finish();
    await vi.waitFor(() => expect(nav.querySelector('.history-title')).toBeTruthy());
    expect(tabFrom(nav, true)).toBe(true);
    const check = async (keyboardOnly: boolean) => {
        await Promise.resolve();
        expect(done.classList.contains('history-keyboard-dismiss')).toBe(keyboardOnly);
        expect([...sheet.querySelectorAll('.history-done')]).toEqual([done]);
        expect(done.tabIndex).toBe(0);
        expect(document.activeElement).toBe(done);
    };
    await check(true);
    const replacement = document.createElement('div');
    replacement.innerHTML = '<svg class="lucide-x"></svg>';
    const icon = replacement.querySelector('svg')!;
    vi.spyOn(icon, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 18, 18));
    vi.spyOn(replacement, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 44, 44));
    close.replaceWith(replacement);
    await check(false);
    replacement.classList.add('modal-header-button');
    await check(true);
    icon.classList.remove('lucide-x');
    await check(false);
    icon.classList.add('lucide-x');
    await check(true);
    replacement.remove();
    await check(false);
    done.click();
    expect(sheet.isConnected).toBe(false);
    dispose();
});

it('marks only an attached active-title identity and clears it on invalidation and close', async () => {
    const {open, capture, read, change} = setup();
    let active = true;
    capture.mockReturnValue({active: () => active, invalidate: vi.fn(), read});
    const dispose = open();
    const root = document.querySelector<HTMLElement>('.history-body')!;
    expect(root.classList.contains('has-history-identity')).toBe(false);
    expect(root.querySelector('.history-identity')).toBeNull();
    await vi.waitFor(() => expect(root.querySelector('.history-events')).toBeTruthy());
    expect(root.classList.contains('has-history-identity')).toBe(true);
    expect(root.querySelector('.history-identity')).toBeTruthy();
    active = false;
    change();
    expect(root.classList.contains('has-history-identity')).toBe(false);
    expect(root.querySelector('.history-identity')).toBeNull();
    expect(root.querySelector('.history-events')).toBeNull();
    dispose();
    expect(document.querySelector('.history-body')).toBeNull();
    expect(document.querySelector('.has-history-identity')).toBeNull();
});

it('does not mark an identity when the active file changes during a pending read', async () => {
    const {open, read, mock} = setup();
    let finish!: () => void;
    read.mockImplementation(() => new Promise(resolve => {
        finish = () => resolve([{date:'2026-01-03', label:'Finished'}]);
    }));
    const dispose = open();
    const root = document.querySelector<HTMLElement>('.history-body')!;
    mock.setActive(null);
    finish();
    await vi.waitFor(() => expect(root.querySelector('.history-events')).toBeTruthy());
    expect(root.classList.contains('has-history-identity')).toBe(false);
    expect(root.querySelector('.history-identity')).toBeNull();
    expect(root.querySelector('.history-content .history-title')).toBeTruthy();
    dispose();
});

it('owns the split grid in the actual Timeline sheet and detaches it on Done', async () => {
    installObsidianDom();
    const mock = createMockApp(), {raw} = mock;
    Object.assign(raw.vault, {getFolderByPath: () => mock.root});
    Object.assign(raw.metadataCache, {on: raw.vault.on, offref: raw.vault.offref});
    const file = mock.addFile('Games/A.md', '');
    const rows = [{file,title:'A', year:2024,frontmatter:{Status:'In Progress'}}];
    vi.spyOn(history, 'captureHistory').mockReturnValue({
        active: () => true, invalidate: vi.fn(), read: async () => [{date:'2026-01-03', label:'Played'}]
    });
    const plugin = {app:raw, index:{isReady:true, scopedFolderPath: () => undefined,
        rows: (medium:string) => medium === 'game' ? rows : [], on: () => () => undefined},
        readMediaFolderRevision:() => ({revision:1}), watchMediaFolderRevision:()=>()=>undefined
    } as unknown as LibraryPlugin;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    const dispose = openTitleHistory(plugin, () => true, true);
    const root = document.querySelector<HTMLElement>('.history-body')!;
    expect(root.classList.contains('history-timeline-body')).toBe(true);
    expect(root.classList.contains('has-split-history')).toBe(false);
    await vi.waitFor(() => expect(root.querySelector('.activity-entry')).toBeTruthy());
    expect(root.classList.contains('has-split-history')).toBe(true);
    expect(root.querySelector('.history-content.is-split')).toBeTruthy();
    [...root.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Done')!.click();
    expect(root.isConnected).toBe(false);
    expect(document.querySelector('.has-split-history')).toBeNull();
    dispose();
});
