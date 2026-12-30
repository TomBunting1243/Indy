import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {MarkdownView, type App, type TFile, type WorkspaceLeaf} from 'obsidian';
import {NEWER_EDITOR, UNSAVED_EDITOR} from '../src/editor-write-guard';
import {captureFolderPersonal, personalNoteActions} from '../src/folder-personal';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import type {HeaderActions} from '../src/page-header';
import {BookProductionBridge} from '../src/production-bridge-book';
import {clearRecentChanges, recentChanges, undoRecent} from '../src/undo-toast';
import {writeQuickNote} from '../src/quick-note-text';
import {QuickNoteModal} from '../src/quick-note-modal';
import {ProductionEditCancelledError, ProductionEdits} from '../src/production-edits';
import {createMockApp, installObsidianDom, TFolder} from './obsidian-mock';

// Simulate the native shell and scope. The modal, controls and recovery handlers are real.
vi.mock('obsidian', async load => {
    const api = await load<typeof import('obsidian')>();
    class Modal {
        containerEl = document.createElement('div');
        modalEl = this.containerEl.createDiv({cls: 'modal'});
        titleEl = this.modalEl.createEl('h2');
        contentEl = this.modalEl.createDiv({cls: 'modal-content'});
        scope = {register: (mods: string[], key: string, run: (event: KeyboardEvent) => void) => {
            this.modalEl.addEventListener('keydown', event => {
                if (event.key === key && event.metaKey === mods.includes('Mod')) run(event);
            });
        }};
        constructor(public app: App) {
            this.modalEl.createEl('button', {cls: 'modal-close-button'}).onclick = () => this.close();
            this.modalEl.addEventListener('keydown', event => {if (event.key === 'Escape') this.close();});
        }
        setTitle(title: string) {this.titleEl.textContent = title;}
        open() {document.body.append(this.containerEl); this.onOpen();}
        close() {this.onClose(); this.containerEl.remove();}
        onOpen() {}
        onClose() {}
    }
    class Notice {
        containerEl = document.body.createDiv();
        messageEl = this.containerEl.createDiv();
        hide() {this.containerEl.remove();}
    }
    return {...api, Modal, Notice};
});

const draft = '  Café ✨\n\n[[Signal]]  \n';
const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const writeText = vi.fn<(text: string) => Promise<void>>();
beforeEach(() => {
    installObsidianDom();
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText}});
});
afterEach(() => {
    clearRecentChanges();
    document.body.replaceChildren();
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
});

type Commit = (text: string, visible: () => boolean) => Promise<unknown>;
function mount(commit = vi.fn<Commit>().mockRejectedValue(Error('Changed')), text = draft) {
    const modal = new QuickNoteModal(createMockApp().app, 'Signal', 'Original', commit);
    modal.open();
    const area = modal.contentEl.querySelector('textarea')!;
    area.value = text;
    area.dispatchEvent(new Event('input', {bubbles: true}));
    const key = (key: string) => area.dispatchEvent(new KeyboardEvent('keydown', {key, metaKey: key === 'Enter', bubbles: true, cancelable: true}));
    const button = (name: string) => [...modal.modalEl.querySelectorAll('button')].find(el => el.textContent === name);
    const status = () => modal.contentEl.querySelector<HTMLElement>('[role="status"]');
    button('Save')!.click();
    return {modal, area, key, commit, button, status};
}

it.each([
    ['The King of Comedy (1982)', 'The King of Comedy\u00a0(1982)'],
    ['The Good Place (Season 1)', 'The Good Place\u00a0(Season\u00a01)'],
    ['Stories about maps and mysterious buildings', 'Stories about maps and mysterious buildings'],
])('keeps the full Quick note title for %s and groups only the mobile suffix', (title, displayed) => {
    for (const mobile of [true, false]) {
        const modal = new QuickNoteModal(createMockApp().app, title, draft, vi.fn());
        modal.modalEl.classList.toggle('library-mobile-sheet', mobile);
        modal.open();
        expect(modal.titleEl.querySelector('.library-modal-context')?.textContent).toBe(mobile ? displayed : title);
        expect(modal.titleEl.getAttribute('aria-label')).toBe(mobile ? 'Quick note, ' + title : null);
        expect(modal.contentEl.querySelector('textarea')?.value).toBe(draft);
        modal.close();
    }
});

it('reveals the mobile warning after a resize while preserving the selected draft', async () => {
    const disconnect = vi.fn();
    let resized!: () => void;
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) { resized = callback; }
        observe() {}
        disconnect = disconnect;
    });
    const modal = new QuickNoteModal(createMockApp().app, 'Signal', draft, vi.fn().mockRejectedValue(Error('Changed')));
    try {
        modal.modalEl.classList.add('library-mobile-sheet');
        modal.open();
        modal.modalEl.querySelector<HTMLButtonElement>('button.mod-cta')!.click();
        const body = modal.contentEl;
        await vi.waitFor(() => expect(body.querySelector('[role=status]')).toBeTruthy());
        const area = body.querySelector('textarea')!;
        area.select();
        const warning = body.querySelector<HTMLElement>('[role=status]')!;
        Object.defineProperty(body, 'clientHeight', {value: 60});
        area.style.lineHeight = '24px';
        area.getBoundingClientRect = () => new DOMRect(0, 4 - body.scrollTop, 360, 44);
        warning.getBoundingClientRect = () => new DOMRect(0, 52 - body.scrollTop, 360, 32);
        resized();
        await vi.waitFor(() => expect(body.scrollTop).toBe(24));
        expect(document.activeElement).toBe(area);
        expect([area.selectionStart, area.selectionEnd]).toEqual([0, draft.length]);
        expect(area.readOnly).toBe(true);
        expect(writeText).not.toHaveBeenCalled();
    } finally {
        modal.dispose();
        vi.unstubAllGlobals();
    }
    expect(disconnect).toHaveBeenCalledOnce();
});

it('keeps the mobile recovery pair visible through selection changes and focuses Close on retry', async () => {
    const mobile = document.body.classList.contains('is-mobile');
    document.body.classList.add('is-mobile');
    writeText.mockRejectedValueOnce(Error('Permission denied'));
    const h = mount();
    const frame = () => new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
    try {
        await vi.waitFor(() => expect(h.button('Copy draft')).toBeDefined());
        const body = h.modal.contentEl, field = h.area;
        body.style.overflowY = 'auto';
        Object.defineProperty(body, 'clientHeight', {value: 76});
        body.getBoundingClientRect = () => new DOMRect(59, 71, 734, 76);
        field.getBoundingClientRect = () => new DOMRect(75, 75 - body.scrollTop, 702, 44);
        h.status()!.getBoundingClientRect = () => new DOMRect(75, 123 - body.scrollTop, 702, 20);
        h.button('Copy draft')!.click();
        await vi.waitFor(() => expect(h.status()?.textContent).toContain('Copy it manually'));
        await frame();
        expect(body.scrollTop).toBe(0);
        for (const offset of [0, 12]) {
            body.scrollTop = offset;
            field.dispatchEvent(new Event('select', {bubbles: true}));
            document.dispatchEvent(new Event('selectionchange'));
            await frame();
            expect(body.scrollTop).toBe(offset);
            expect(field.style.getPropertyValue('--library-sheet-field-max-height')).toBe('');
            expect(document.activeElement).toBe(field);
            expect([field.selectionStart, field.selectionEnd]).toEqual([0, draft.length]);
        }
        h.button('Copy draft')!.click();
        await vi.waitFor(() => expect(h.status()?.textContent).toContain('Draft copied'));
        expect(document.activeElement).toBe(h.button('Close'));
        expect(writeText.mock.calls).toEqual([[draft], [draft]]);
        expect(h.commit).toHaveBeenCalledOnce();
    } finally {
        h.modal.dispose();
        document.body.classList.toggle('is-mobile', mobile);
    }
});

it('names the field and offers keyboard-reachable recovery without retrying the stale save', async () => {
    const h = mount();
    await vi.waitFor(() => expect(h.button('Copy draft')).toBeDefined());
    expect(h.area.getAttribute('aria-label')).toBe('Quick note');
    expect(h.area.value).toBe(draft);
    expect(h.area.readOnly).toBe(true);
    expect(h.button('Save')).toBeUndefined();
    expect(h.status()?.textContent).toMatch(/reopen/i);
    expect(h.area.getAttribute('aria-describedby')).toBe(h.status()!.id);
    expect(h.status()!.id).toBeTruthy();
    expect(document.activeElement).toBe(h.area);
    for (const name of ['Copy draft', 'Discard draft']) {
        expect(h.button(name)!.tabIndex).toBe(0);
        expect(h.button(name)!.disabled).toBe(false);
    }
    h.key('Enter');
    h.key('Escape');
    h.modal.modalEl.querySelector<HTMLButtonElement>('.modal-close-button')!.click();
    h.modal.close();
    expect(h.modal.modalEl.hasAttribute('data-sheet-swipe-ignore')).toBe(true);
    expect(h.area.isConnected).toBe(true);
    expect(h.area.value).toBe(draft);
    expect(writeText).not.toHaveBeenCalled();
    h.button('Discard draft')!.click();
    expect(h.area.isConnected).toBe(false);
    expect(h.commit).toHaveBeenCalledExactlyOnceWith(draft, expect.any(Function));
    expect(writeText).not.toHaveBeenCalled();
});

it('keeps the exact draft through a pending Copy and permits dismissal after success', async () => {
    let release!: () => void;
    writeText.mockReturnValueOnce(new Promise<void>(resolve => {release = resolve;}));
    const h = mount();
    await vi.waitFor(() => expect(h.button('Copy draft')).toBeDefined());
    h.button('Copy draft')!.click();
    h.key('Escape');
    expect(h.area.isConnected).toBe(true);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(draft);
    release();
    await vi.waitFor(() => expect(h.status()?.textContent).toMatch(/copied/i));
    expect(h.area.isConnected).toBe(true);
    expect(h.area.value).toBe(draft);
    h.key('Enter');
    h.key('Escape');
    expect(h.area.isConnected).toBe(false);
    expect(h.commit).toHaveBeenCalledOnce();
});

it.each(['denied', 'missing', 'throws'])('selects the draft and explains manual copy and retry when clipboard %s', async fault => {
    if (fault === 'missing') Object.defineProperty(navigator, 'clipboard', {value: undefined, configurable: true});
    if (fault === 'denied') writeText.mockRejectedValueOnce(Error('Permission denied'));
    if (fault === 'throws') writeText.mockImplementationOnce(() => {throw Error('Unavailable');});
    const h = mount();
    await vi.waitFor(() => expect(h.button('Copy draft')).toBeDefined());
    h.button('Copy draft')!.click();
    await vi.waitFor(() => expect(h.status()?.textContent).toMatch(/selected/i));
    expect(h.status()?.textContent).toMatch(/copy/i);
    expect(h.status()?.textContent).toMatch(/reopen/i);
    expect(document.activeElement).toBe(h.area);
    expect([h.area.selectionStart, h.area.selectionEnd]).toEqual([0, draft.length]);
    h.key('Escape');
    expect(h.area.isConnected).toBe(true);
    expect(h.area.value).toBe(draft);
    expect(h.button('Copy draft')!.disabled).toBe(false);
    h.modal.dispose();
    expect(h.area.isConnected).toBe(false);
    expect(h.commit).toHaveBeenCalledOnce();
});

it('blocks pending-save dismissal but permits teardown without resurrecting recovery', async () => {
    let reject!: (error: Error) => void;
    const h = mount(vi.fn<Commit>(() => new Promise<unknown>((_, fail) => {reject = fail;})));
    const visible = h.commit.mock.calls[0][1];
    h.key('Escape');
    expect(visible()).toBe(true);
    expect(document.querySelector('.library-confirm-sheet')).toBeNull();
    h.modal.dispose();
    expect(visible()).toBe(false);
    reject(new ProductionEditCancelledError());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(h.status()).toBeNull();
    expect(h.area.isConnected).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
});

it.each(['Copy draft', 'Discard draft'])('recovers a synchronous Book heading refusal via %s', async action => {
    const before = '---\nType: book\n---\n## Review\nKeep this.\n';
    const heading = '## Section';
    // Planning runs immediately and can throw before the scoped commit returns its promise.
    const h = mount(vi.fn<Commit>(value => Promise.resolve(writeQuickNote(before, value))), heading);
    expect(h.commit.mock.results[0].type).toBe('throw');
    await vi.waitFor(() => expect(h.button(action)).toBeDefined());
    h.key('Escape');
    h.key('Enter');
    expect(h.area.isConnected).toBe(true);
    expect(h.area.value).toBe(heading);
    expect(h.status()?.textContent).toMatch(/reopen/i);
    h.button(action)!.click();
    if (action === 'Copy draft') {
        expect(writeText).toHaveBeenCalledExactlyOnceWith(heading);
        await vi.waitFor(() => expect(h.button('Close')).toBeDefined());
        h.button('Close')!.click();
    } else expect(writeText).not.toHaveBeenCalled();
    expect(h.area.isConnected).toBe(false);
    expect(h.commit).toHaveBeenCalledOnce();
});

it.each([false,true])('keeps one prompt and restores the exact draft and selection (mobile %s)', async mobile => {
    document.body.classList.toggle('is-mobile', mobile);
    const commit = vi.fn<Commit>().mockResolvedValue(undefined);
    const modal = new QuickNoteModal(createMockApp().app, 'Signal', 'Original', commit);
    try {
        modal.open();
        const area = modal.contentEl.querySelector('textarea')!;
        area.value = draft;
        area.dispatchEvent(new Event('input', {bubbles:true}));
        area.focus();
        area.setSelectionRange(2, 7, 'backward');
        area.scrollTop = 19;
        modal.contentEl.scrollTop = 33;
        const close = modal.modalEl.querySelector<HTMLButtonElement>('.modal-close-button')!;
        const prompt = () => document.querySelector<HTMLElement>('.library-confirm-sheet')!;
        close.click();
        modal.close();
        await Promise.resolve();
        expect(document.querySelectorAll('.library-confirm-sheet')).toHaveLength(1);
        expect(prompt().querySelector('p')?.textContent).toBe('This Quick note has unsaved changes.');
        expect(document.activeElement?.textContent).toBe('Keep editing');
        area.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', metaKey:true, bubbles:true}));
        expect(commit).not.toHaveBeenCalled();
        prompt().dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
        await vi.waitFor(() => expect(document.activeElement).toBe(area));
        expect([area.value, area.selectionStart, area.selectionEnd, area.selectionDirection, area.scrollTop, modal.contentEl.scrollTop])
            .toEqual([draft, 2, 7, 'backward', 19, 33]);
        close.click();
        prompt().querySelector<HTMLButtonElement>('.modal-button-container button')!.click();
        await Promise.resolve();
        expect(area.isConnected).toBe(true);
        modal.modalEl.querySelector<HTMLButtonElement>('.mod-cta')!.click();
        await vi.waitFor(() => expect(area.isConnected).toBe(false));
        expect(commit).toHaveBeenCalledExactlyOnceWith(draft, expect.any(Function));
        expect(prompt()).toBeNull();
    } finally {modal.dispose(); document.body.classList.remove('is-mobile');}
});

it.each(['', 'Original'])('guards a cleared field but allows a reverted field to close (%j)', async text => {
    const commit = vi.fn<Commit>();
    const modal = new QuickNoteModal(createMockApp().app, 'Signal', 'Original', commit);
    modal.open();
    const area = modal.contentEl.querySelector('textarea')!;
    for (const value of [draft, text]) {
        area.value = value;
        area.dispatchEvent(new Event('input', {bubbles:true}));
    }
    modal.close();
    expect(area.isConnected).toBe(text !== 'Original');
    if (!text) {
        document.querySelector<HTMLButtonElement>('.library-confirm-sheet button.mod-warning')!.click();
        await Promise.resolve();
    }
    expect(area.isConnected).toBe(false);
    expect(commit).not.toHaveBeenCalled();
});

it('explains an editor conflict while preserving the draft for copying', async () => {
    const message = 'This note has unsaved changes in another editor. Save or discard them there, then try again.';
    const h = mount(vi.fn<Commit>().mockRejectedValue(Error(message)));
    await vi.waitFor(() => expect(h.button('Copy draft')).toBeDefined());
    expect(h.status()?.textContent).toBe(message);
    expect(h.area.value).toBe(draft);
    h.button('Copy draft')!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(draft));
});

function selectedTitle(kind: 'book' | 'movie') {
    const h = createMockApp(), {app} = h;
    const root = kind === 'book' ? 'Reading' : 'Cinema';
    const folder = new TFolder(root);
    h.files.set(root, folder);
    const original = '\uFEFF---\r\nType: ' + kind + '\r\nTitle: Glass Lake\r\nStatus: Queue\r\n---\r\n## Notes\r\n\r\nBlue heron.  \r\n';
    const file = h.addFile(root + '/Glass Lake.md', original) as unknown as TFile;
    const disk = () => h.texts.get(file.path)!;
    Object.assign(h.raw.vault, {
        configDir: '.obsidian',
        getFolderByPath: (path: string) => path === root ? folder : null,
        readBinary: async () => new TextEncoder().encode(disk()).buffer,
    });
    h.raw.metadataCache.getFileCache = () => ({frontmatter: splitMediaFrontmatter(disk()).fm});
    const readSelection = () => ({revision: 1, selection: {version: 1 as const, paths: {[kind]: root}}});
    let active = true;
    const alive = () => active;
    const actions = kind === 'movie'
        ? personalNoteActions(file, captureFolderPersonal(app, file, readSelection, alive)!)
        : new BookProductionBridge({
            app, edits: new ProductionEdits(app), kindOf: () => kind, bookFolder: {readSelection, alive},
            progressSheet: vi.fn(), finishSheet: vi.fn(),
            openLibrary: {details: vi.fn(), search: vi.fn(), document: vi.fn(), isbn: vi.fn()},
        }).actions({} as HeaderActions, file);

    // Reading view can lag behind disk. Only the second source pane has a private edit.
    const saved = () => disk().replace(/^\uFEFF/u, '').replaceAll('\r\n', '\n');
    let pending: string | undefined;
    const editor = () => pending ?? saved();
    const pane = (mode: string, getValue: () => string) => ({
        view: Object.assign(new MarkdownView({} as WorkspaceLeaf), {file, getMode: () => mode, editor: {getValue}}),
    });
    const panes = [pane('preview', () => original), pane('source', saved), pane('source', editor)];
    Object.assign(h.raw.workspace, {getLeavesOfType: () => panes});
    const process = h.raw.vault.process;
    const publish = vi.spyOn(h.raw.vault, 'process');
    const conflict = (when: 'before' | 'during') => {
        const next = saved() + 'The bird returns at dusk.\n';
        const type = () => {pending = next;};
        if (when === 'before') type();
        else publish.mockImplementationOnce((target, change) => process(target, current => {
            type();
            return change(current);
        }));
        return next;
    };
    return {
        original, disk, editor, conflict, publish, writes: h.writes,
        save: () => actions.quickNote!(file, 'Watch the reflection.', original),
        open: () => actions.noteControls(file, 'note'),
        cancelAfterWrite: () => publish.mockImplementationOnce(async (target, change) => {
            const saved = await process(target, change);
            active = false;
            conflict('during');
            return saved;
        }),
        reconcile: () => {
            h.texts.set(file.path, '\uFEFF' + editor().replaceAll('\n', '\r\n'));
            pending = undefined;
        },
    };
}

describe.each(['book', 'movie'] as const)('Quick note in a selected %s folder', kind => {
    it.each(['before', 'during'] as const)('refuses Save when a second pane changes %s publication', async when => {
        const f = selectedTitle(kind);
        const pending = f.conflict(when);
        await expect(f.save()).rejects.toThrow(UNSAVED_EDITOR);
        expect(f.publish).toHaveBeenCalledTimes(when === 'before' ? 0 : 1);
        expect(f.writes).toEqual([]);
        expect(f.disk()).toBe(f.original);
        expect(f.editor()).toBe(pending);
        expect(recentChanges()).toEqual([]);
        expect(document.querySelector('.library-toast')).toBeNull();
    });

    it.each(['before', 'during'] as const)('refuses Undo when a second pane changes %s restoration', async when => {
        const f = selectedTitle(kind);
        await f.save();
        const saved = f.disk(), [entry] = recentChanges();
        const pending = f.conflict(when);
        const report = vi.fn(() => true);
        await undoRecent(entry.id, report);
        expect(report).toHaveBeenCalledWith(entry, NEWER_EDITOR);
        expect(f.publish).toHaveBeenCalledTimes(when === 'before' ? 1 : 2);
        expect(f.writes).toHaveLength(1);
        expect(f.disk()).toBe(saved);
        expect(f.editor()).toBe(pending);
        expect(recentChanges()).toEqual([expect.objectContaining({id: entry.id, stale: true})]);
    });

    it('reports uncertainty if a new draft blocks rollback of an acknowledged save', async () => {
        const f = selectedTitle(kind);
        f.cancelAfterWrite();
        await expect(f.save()).rejects.toMatchObject({hasPartialWrites: true, cause: Error(NEWER_EDITOR)});
        expect(f.writes).toHaveLength(1);
        expect(f.disk()).toContain('> Watch the reflection.');
        expect(f.editor()).toContain('The bird returns at dusk.');
        expect(recentChanges()).toEqual([]);
    });

    it('accepts normalized editor text and restores the original BOM, CRLF and prose', async () => {
        const f = selectedTitle(kind);
        await f.save();
        expect(f.disk()).toContain('> Watch the reflection.\r\n');
        expect(f.disk()).toContain('Blue heron.  \r\n');
        await undoRecent(recentChanges()[0].id);
        expect(f.writes).toHaveLength(2);
        expect(f.disk()).toBe(f.original);
        expect(recentChanges()).toEqual([]);
    });

    it('keeps both drafts and saves from a fresh snapshot after reconciling the other pane', async () => {
        const f = selectedTitle(kind);
        const button = (name: string) => [...document.querySelectorAll('button')].find(el => el.textContent === name)!;
        const submit = async () => {
            await f.open();
            const input = document.querySelector('textarea')!;
            input.value = 'Follow the reeds.';
            input.dispatchEvent(new Event('input', {bubbles: true}));
            button('Save').click();
            return input;
        };
        const pending = f.conflict('during');
        const input = await submit();
        await vi.waitFor(() => expect(document.querySelector('.library-quick-note-modal [role=status]')?.textContent).toBe(UNSAVED_EDITOR));
        expect(input.value).toBe('Follow the reeds.');
        expect(input.readOnly).toBe(true);
        expect(f.editor()).toBe(pending);
        expect(f.writes).toEqual([]);
        expect(recentChanges()).toEqual([]);
        button('Copy draft').click();
        await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(input.value));
        button('Close').click();
        f.reconcile();
        const reconciled = f.disk();
        await expect(f.save()).rejects.toThrow(/changed/u);
        await submit();
        await vi.waitFor(() => expect(recentChanges()).toHaveLength(1));
        expect(f.disk()).toContain('> Follow the reeds.');
        expect(f.disk()).toContain('The bird returns at dusk.');
        await undoRecent(recentChanges()[0].id);
        expect(f.writes).toHaveLength(2);
        expect(f.disk()).toBe(reconciled);
    });
});
