import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {MarkdownView, type App, type TFile, type WorkspaceLeaf} from 'obsidian';
import {captureBookFolderScope} from '../src/book-folder-scope';
import {openQuickSheet, retainedQuickNoteDraft} from '../src/quick-sheet-modal';
import {NEWER_EDITOR, UNSAVED_EDITOR} from '../src/editor-write-guard';
import {captureFolderPersonal, personalNoteActions} from '../src/folder-personal';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import type {HeaderActions} from '../src/page-header';
import {BookProductionBridge} from '../src/production-bridge-book';
import {clearRecentChanges, recentChanges, undoRecent} from '../src/undo-toast';
import {writeQuickNote} from '../src/quick-note-text';
import {quickNoteActions} from '../src/quick-note-actions';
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
        constructor(message: string) {this.messageEl.textContent = message;}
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

function selectedTitle(route: 'book' | 'movie' | 'game' | 'tv-show' | 'default-book' | 'generic-movie') {
    const kind = route === 'default-book' ? 'book' : route === 'generic-movie' ? 'movie' : route;
    const h = createMockApp(), {app} = h;
    const medium = kind === 'tv-show' ? 'tv' : kind;
    const root = {book: 'Reading', movie: 'Cinema', game: 'Games', 'tv-show': 'Shows',
        'default-book': 'Library/Books', 'generic-movie': 'Library/Movies'}[route];
    const folder = new TFolder(root);
    h.files.set(root, folder);
    const original = '\uFEFF---\r\nType: ' + medium + '\r\nTitle: Glass Lake\r\nStatus: Queue\r\n---\r\n## Notes\r\n\r\nBlue heron.  \r\n';
    const title = h.addFile(root + '/Glass Lake.md', original);
    folder.children.push(title);
    const file = title as unknown as TFile;
    const disk = () => h.texts.get(file.path)!;
    const readBinary = vi.fn(async () => new TextEncoder().encode(disk()).buffer);
    Object.assign(h.raw.vault, {
        configDir: '.obsidian',
        getFolderByPath: (path: string) => path === root ? folder : null,
        readBinary,
    });
    h.raw.metadataCache.getFileCache = () => ({frontmatter: splitMediaFrontmatter(disk()).fm});
    let revision = 1;
    const readSelection = () => ({revision, selection: route === 'default-book' ? undefined
        : {version: 1 as const, paths: {[medium]: root}}});
    let active = true;
    const alive = () => active;
    const actions = route === 'generic-movie' ? quickNoteActions(app, {} as HeaderActions, () => kind, file)
        : kind !== 'book'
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
    Object.assign(h.raw.metadataCache, {on: h.raw.vault.on, offref: h.raw.vault.offref});
    const quickNote = vi.spyOn(actions, 'quickNote');
    const inline = async (inferKind = false, actionsForSheet = actions) => {
        const live = () => alive() && (actionsForSheet.folderPersonal?.active() ?? true);
        const sheet = openQuickSheet({app, file, kind: inferKind ? undefined : kind, actions: {...actionsForSheet, supports: name => name === 'note:note'}, live, runtimeActive: alive,
            bookScope: kind === 'book' ? captureBookFolderScope(app.vault, readSelection) : undefined,
            primary: null, images: {display: () => null}})!;
        const root = sheet.contentEl, input = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Quick note"]')!;
        await vi.waitFor(() => expect(input.disabled).toBe(false));
        const button = (name: string) => [...root.querySelectorAll('button')].find(b => b.textContent === name);
        const type = (value: string) => {
            input.focus();
            input.value = value;
            input.dispatchEvent(new Event('input', {bubbles: true}));
        };
        const review = async (choice = 'Save draft') => {
            button('Review draft')!.click();
            await vi.waitFor(() => expect(button(choice)).toBeDefined());
            return button(choice)!;
        };
        return {root, input, type, button, review, close: () => sheet.close()};
    };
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
        reopenMovie: () => inline(false, personalNoteActions(file, captureFolderPersonal(app, file, readSelection, alive)!)),
        cache: app.metadataCache, refresh: () => h.emit('changed', file, disk(), app.metadataCache.getFileCache(file)), changeFolder: () => {revision++;}, stop: () => {active = false;},
        original, disk, editor, conflict, publish, writes: h.writes, inline, quickNote, file, process,
        readBinary, retained: () => retainedQuickNoteDraft(app, file),
        refusedDraft: async (value = draft) => {
            const view = await inline();
            conflict('before');
            view.type(value);
            view.input.blur();
            await vi.waitFor(() => expect(view.button('Review draft')).toBeDefined());
            return view;
        },
        peerSave: (text: string) => {h.texts.set(file.path, text); pending = undefined;},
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

it.each(['blocked', 'restored', 'refused'])('keeps Movie Undo only for a known original after a %s second save', async outcome => {
    const f = selectedTitle('movie');
    await f.save();
    const first = f.disk(), [entry] = recentChanges();
    let current = true;
    if (outcome === 'refused') f.conflict('before');
    else {
        const {process} = f;
        f.publish.mockImplementationOnce(async (target, change) => {
            const result = await process(target, change);
            current = false; // Only this second request expires. The session and the first Undo stay live.
            if (outcome === 'blocked') f.conflict('before');
            return result;
        });
    }
    const second = f.quickNote(f.file, 'Follow the reeds.', first, () => current);
    if (outcome === 'blocked') {
        await expect(second).rejects.toMatchObject({hasPartialWrites: true, cause: Error(NEWER_EDITOR)});
        expect(f.disk()).toContain('> Follow the reeds.');
    } else {
        if (outcome === 'restored') await expect(second).rejects.toBeInstanceOf(ProductionEditCancelledError);
        else await expect(second).rejects.toThrow(UNSAVED_EDITOR);
        expect(f.disk()).toBe(first);
    }
    f.peerSave(first);
    const count = f.writes.length;
    await undoRecent(entry.id);
    if (outcome === 'blocked') {
        expect(f.writes).toHaveLength(count);
        expect(f.disk()).toBe(first);
        expect(recentChanges()).toMatchObject([{id: entry.id, stale: true}]);
    } else expect(f.disk()).toBe(f.original);
});

it.each(['refresh', 'folder', 'role', 'runtime', 'close', 'dirty'])('rechecks a reviewed Movie write after a metadata gap (%s)', async outcome => {
    const f = selectedTitle('movie'), value = 'The heron returns. '.repeat(50).trim();
    const first = await f.refusedDraft(value);
    f.peerSave(writeQuickNote(f.original, 'Peer note') + 'Peer prose.\r\n');
    const reviewed = f.disk();
    await first.review('Replace saved Quick note');
    first.close();
    first.close();
    const view = await f.inline(), save = await view.review('Replace saved Quick note');
    const cached = f.cache.getFileCache.bind(f.cache);
    f.publish.mockImplementationOnce(async (target, change) => {
        const result = await f.process(target, change);
        f.cache.getFileCache = () => null;
        f.refresh();
        window.setTimeout(() => {
            if (outcome === 'folder') f.changeFolder();
            if (outcome === 'runtime') f.stop();
            if (outcome === 'close') view.close();
            f.cache.getFileCache = outcome === 'role' ? () => ({frontmatter: {Type: 'game'}}) : cached;
            f.refresh();
            if (outcome === 'dirty') {
                view.type('New draft');
                f.conflict('before');
            }
        }, 30);
        return result;
    });
    save.click();
    await vi.waitFor(() => expect(f.quickNote).toHaveBeenCalledTimes(2));
    const attempt = f.quickNote.mock.results[1].value;
    if (outcome === 'refresh') {
        await expect(attempt).resolves.toBeTypeOf('function');
        await vi.waitFor(() => expect(f.retained()).toBeUndefined());
        expect(f.disk()).toBe(writeQuickNote(reviewed, value));
        await undoRecent(recentChanges()[0].id);
        expect(f.disk()).toBe(reviewed);
    } else {
        if (outcome === 'dirty') {
            await expect(attempt).rejects.toMatchObject({hasPartialWrites: true});
            expect(f.disk()).toBe(writeQuickNote(reviewed, value));
            expect(view.button('Review draft')).toBeDefined();
            view.input.blur();
        } else {
            await expect(attempt).rejects.toBeInstanceOf(Error);
            expect(f.disk()).toBe(reviewed);
        }
        expect(f.retained()?.value).toBe(outcome === 'dirty' ? 'New draft' : value);
        expect(recentChanges()).toEqual([]);
    }
    view.close();
    expect(f.quickNote).toHaveBeenCalledTimes(2);
});

it.each(['current', 'superseded', 'owner', 'beforeinput', 'direct close'])('guards %s Movie input while reviewed write metadata is absent', async state => {
    const f = selectedTitle('movie'), view = await f.refusedDraft('Reviewed draft');
    f.reconcile();
    const other = state !== 'current' ? await f.inline() : undefined;
    const reviewed = f.disk(), cached = f.cache.getFileCache.bind(f.cache);
    const owner = state === 'owner';
    const expected = owner ? 'During gap' : other ? 'Other draft' : 'New draft';
    const direct = state === 'direct close', cancel = state === 'beforeinput';
    const beforeInput = () => view.input.dispatchEvent(new Event('beforeinput', {bubbles: true, cancelable: true}));
    let editable = false, retained: string | undefined, allowed = false, warned = false;
    f.publish.mockImplementationOnce(async (target, change) => {
        const result = await f.process(target, change);
        other?.type('Other draft');
        f.cache.getFileCache = () => null;
        if (!cancel && !direct) f.refresh();
        window.setTimeout(() => {
            if (owner) {
                other!.type('During gap');
                other!.input.blur();
                other!.button('Review draft')?.click();
            }
            editable = !view.input.disabled && !view.input.readOnly;
            if (cancel || !other) allowed = beforeInput();
            // A non-cancellable edit can already be visible when input fires.
            if (!cancel || allowed) view.type('New draft');
            if (direct) {
                view.close();
                warned = view.root.isConnected && !!view.root.textContent?.includes('Copy this text');
            }
            retained = f.retained()?.value;
            view.input.blur();
            view.button('Review draft')?.click();
            f.cache.getFileCache = cached;
            f.refresh();
        }, 30);
        return result;
    });
    (await view.review()).click();
    await vi.waitFor(() => expect(f.quickNote).toHaveBeenCalledTimes(2));
    await expect(f.quickNote.mock.results[1].value).rejects.toBeInstanceOf(ProductionEditCancelledError);
    expect(editable).toBe(state !== 'superseded' && !owner);
    if (cancel || !other) expect(allowed).toBe(!other);
    if (direct) expect(warned).toBe(true);
    expect(retained).toBe(expected);
    expect(f.disk()).toBe(reviewed);
    expect(view.input.value).toBe(cancel ? 'Reviewed draft' : 'New draft');
    expect(f.retained()).toMatchObject({value: expected, before: f.original});
    if (!other) {
        expect(view.button('Save draft')).toBeUndefined();
        await view.review();
    }
    const latest = owner ? 'After refresh' : expected;
    if (owner) {
        expect(other!.input.disabled || other!.input.readOnly).toBe(false);
        other!.type(latest);
        expect(f.retained()?.value).toBe(latest);
        expect(other!.button('Review draft')).toBeDefined();
    }
    if (!direct) view.close();
    if (other) {
        expect(view.root.isConnected).toBe(true);
        expect(view.input.readOnly).toBe(true);
        expect(view.input.disabled).toBe(false);
        expect(view.root.textContent).toContain('Closing again discards it');
        expect(view.button('Review draft')).toBeUndefined();
        expect(beforeInput()).toBe(false);
        if (state === 'superseded') {
            view.type('Late composition');
            view.close();
            expect(view.root.isConnected).toBe(true);
            expect(view.input.value).toBe('Late composition');
        }
        view.input.select();
        expect(view.input.selectionEnd).toBe(view.input.value.length);
        view.input.blur();
        expect(f.retained()?.value).toBe(latest);
    }
    view.close();
    expect(view.root.isConnected).toBe(false);
    other?.close();
    other?.close();
    const reopened = await f.reopenMovie();
    expect(reopened.input.value).toBe(latest);
    const save = await reopened.review();
    expect(f.quickNote).toHaveBeenCalledTimes(2);
    expect(f.disk()).toBe(reviewed);
    save.click();
    await vi.waitFor(() => expect(f.retained()).toBeUndefined());
    expect(f.disk()).toBe(writeQuickNote(reviewed, latest));
    reopened.close();
});

it('warns once when a newer Movie draft and a dirty pane prevent reviewed save rollback', async () => {
    const f = selectedTitle('movie'), view = await f.refusedDraft('Reviewed draft');
    f.reconcile();
    const reviewed = f.disk();
    f.publish.mockImplementationOnce(async (target, change) => {
        const result = await f.process(target, change);
        view.type('New draft');
        f.conflict('before');
        return result;
    });
    (await view.review()).click();
    await vi.waitFor(() => expect(document.body.textContent?.match(/Couldn’t confirm the save/gu)).toHaveLength(1));
    expect(f.disk()).toBe(writeQuickNote(reviewed, 'Reviewed draft'));
    expect(f.retained()).toMatchObject({value: 'New draft', before: f.original});
    expect(view.input.value).toBe('New draft');
    expect(view.button('Review draft')).toBeDefined();
    expect(recentChanges()).toEqual([]);
    view.close();
    view.close();
});

it.each([false, true])('keeps generic Movie actions outside scoped draft review (inferred kind %s)', async inferKind => {
    const f = selectedTitle('generic-movie'), view = await f.inline(inferKind);
    f.conflict('before');
    view.type(draft);
    view.input.blur();
    await vi.waitFor(() => expect(view.root.textContent).toContain('Couldn’t save'));
    expect(view.button('Review draft')).toBeUndefined();
    expect(f.writes).toEqual([]);
    view.close();
    view.close();
});

describe.each(['book', 'movie', 'default-book', 'game', 'tv-show'] as const)('Quick note for %s', kind => {
    it('reviews a retained inline draft after a prose edit and restores the reviewed file on Undo', async () => {
        const f = selectedTitle(kind), first = await f.refusedDraft();
        expect(first.input.value).toBe(draft);
        first.close();
        expect(first.root.textContent).toContain('Copy your draft');
        first.close();
        expect(first.root.isConnected).toBe(false);
        f.reconcile();
        const reviewed = f.disk(), next = await f.inline();
        expect(next.input.value).toBe(draft);
        expect(next.root.textContent).toContain('unsaved changes in another editor');
        next.input.focus();
        next.input.blur();
        const save = await next.review();
        expect(next.root.textContent).toContain('Saved Quick note');
        expect(next.root.textContent).toContain('Empty');
        expect(f.quickNote).toHaveBeenCalledTimes(1);
        expect(f.writes).toEqual([]);
        save.click();
        save.click();
        await vi.waitFor(() => expect(f.retained()).toBeUndefined());
        expect(f.quickNote).toHaveBeenCalledTimes(2);
        expect(f.quickNote).toHaveBeenLastCalledWith(f.file, draft, reviewed, expect.any(Function));
        expect(f.disk()).toBe(writeQuickNote(reviewed, draft));
        expect(f.disk()).toContain('The bird returns at dusk.');
        next.close();
        await undoRecent(recentChanges()[0].id);
        expect(f.disk()).toBe(reviewed);
        expect(f.writes).toHaveLength(2);
    });
});

describe.each(['book', 'movie'] as const)('Quick note in a selected %s folder', kind => {
    it('requires explicit replacement of a changed Quick note, even for an empty draft', async () => {
        const f = selectedTitle(kind), original = writeQuickNote(f.original, 'First thought');
        f.peerSave(original);
        const first = await f.refusedDraft('');
        first.close();
        first.close();
        const peer = '<strong>Different</strong> & [[Lake]]', reviewed = writeQuickNote(original, peer);
        f.peerSave(reviewed);
        const next = await f.inline();
        expect(next.input.value).toBe('');
        const replace = await next.review('Replace saved Quick note');
        expect(next.button('Save draft')).toBeUndefined();
        expect(next.root.textContent).toContain(peer);
        expect(next.root.textContent).toContain('Compare');
        expect(next.root.querySelector('strong')).toBeNull();
        next.input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', metaKey: true, bubbles: true}));
        next.close();
        expect(next.root.isConnected).toBe(true);
        expect(f.retained()).toMatchObject({before: original, value: ''});
        expect(f.quickNote).toHaveBeenCalledTimes(1);
        replace.click();
        await vi.waitFor(() => expect(f.retained()).toBeUndefined());
        next.close();
        expect(f.disk()).toBe(writeQuickNote(reviewed, ''));
        await undoRecent(recentChanges()[0].id);
        expect(f.disk()).toBe(reviewed);
    });

    it('invalidates a late read, an older sheet’s choice and its close after new input', async () => {
        const f = selectedTitle(kind), first = await f.refusedDraft();
        f.peerSave(f.original);
        const save = await first.review(), next = await f.inline();
        let release!: () => void;
        const delay = new Promise<void>(resolve => {release = resolve;});
        f.readBinary.mockImplementationOnce(async () => {await delay; return new TextEncoder().encode(f.original).buffer;});
        next.button('Review draft')!.click();
        next.type('Newer thought');
        release();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(next.button('Save draft')).toBeUndefined();
        save.click();
        first.close();
        next.input.blur();
        expect(f.retained()).toMatchObject({value: 'Newer thought', before: f.original});
        expect(f.quickNote).toHaveBeenCalledTimes(1);
        (await next.review()).click();
        await vi.waitFor(() => expect(f.retained()).toBeUndefined());
        expect(f.disk()).toBe(writeQuickNote(f.original, 'Newer thought'));
        expect(f.writes).toHaveLength(1);
        next.close();
    });

    it('does not drain an earlier sheet that loaded the draft just before the conflict', async () => {
        const f = selectedTitle(kind), first = await f.inline();
        first.type('Old draft');
        f.conflict('before');
        const second = await f.inline();
        first.input.blur();
        await vi.waitFor(() => expect(first.button('Review draft')).toBeDefined());
        f.peerSave(f.original);
        first.type('Latest draft');
        second.close();
        const reopened = await f.inline();
        expect(reopened.input.value).toBe('Latest draft');
        expect(f.writes).toEqual([]);
        expect(f.quickNote).toHaveBeenCalledTimes(1);
        first.close();
        first.close();
        reopened.close();
        reopened.close();
    });

    it.each(['saved', 'discarded', 'pending'])('keeps review on takeover with a %s peer edit', async state => {
        const f = selectedTitle(kind), first = await f.inline();
        first.type('Old draft');
        f.conflict('before');
        let refuse!: (error: Error) => void;
        if (state === 'pending') f.quickNote.mockImplementationOnce(() => new Promise((_, reject) => {refuse = reject;}));
        const second = await f.inline();
        first.input.blur();
        if (state === 'pending') await vi.waitFor(() => expect(refuse).toBeDefined());
        else await vi.waitFor(() => expect(first.button('Review draft')).toBeDefined());
        if (state === 'discarded') f.peerSave(f.original);
        else f.reconcile();
        const reviewed = f.disk();
        second.type('New draft');
        second.input.blur();
        if (state === 'pending') refuse(Error(UNSAVED_EDITOR));
        await vi.waitFor(() => expect(second.button('Review draft')).toBeDefined());
        const reopened = await f.inline();
        expect(reopened.input.value).toBe('New draft');
        expect(f.quickNote).toHaveBeenCalledTimes(1);
        expect(f.writes).toEqual([]);
        (await reopened.review()).click();
        await vi.waitFor(() => expect(f.retained()).toBeUndefined());
        expect(f.disk()).toBe(writeQuickNote(reviewed, 'New draft'));
        reopened.close();
        second.close();
        first.close();
    });

    it('guards a pending retry against new input and waits for it before reading again', async () => {
        const f = selectedTitle(kind), view = await f.refusedDraft();
        f.reconcile();
        let release!: () => void;
        const delay = new Promise<void>(resolve => {release = resolve;});
        f.publish.mockImplementationOnce(async (target, change) => {await delay; return f.process(target, change);});
        (await view.review()).click();
        await vi.waitFor(() => expect(f.publish).toHaveBeenCalledTimes(1));
        view.type('New thought');
        const reads = f.readBinary.mock.calls.length;
        view.button('Review draft')!.click();
        expect(f.readBinary).toHaveBeenCalledTimes(reads);
        release();
        await vi.waitFor(() => expect(view.button('Save draft')).toBeDefined());
        expect(f.writes).toEqual([]);
        expect(f.retained()).toMatchObject({value: 'New thought', before: f.original});
        view.button('Save draft')!.click();
        await vi.waitFor(() => expect(f.retained()).toBeUndefined());
        expect(f.disk()).toContain('> New thought');
        view.close();
    });

    it('requires a fresh review after even a BOM-only change and refuses ambiguous text', async () => {
        const f = selectedTitle(kind), view = await f.refusedDraft();
        f.peerSave(f.original.slice(1));
        const stale = await view.review();
        f.file.stat.mtime++;
        stale.click();
        expect(f.quickNote).toHaveBeenCalledTimes(1);
        const save = await view.review();
        f.peerSave(f.original);
        save.click();
        await vi.waitFor(() => expect(view.button('Review draft')).toBeDefined());
        expect(f.retained()).toMatchObject({value: draft, before: f.original});
        f.peerSave(writeQuickNote(f.original, 'Saved') + '## Quick note\r\n\r\nConflicting text\r\n');
        view.button('Review draft')!.click();
        await vi.waitFor(() => expect(view.button('Review draft')?.disabled).toBe(false));
        expect(view.button('Replace saved Quick note')).toBeUndefined();
        expect(view.button('Save draft')).toBeUndefined();
        expect(f.writes).toEqual([]);
        expect(view.input.value).toBe(draft);
        view.close();
        view.close();
    });

    it('keeps review protection while retrying and consumes a matching no-op without Undo', async () => {
        const f = selectedTitle(kind), view = await f.refusedDraft('Already here');
        const reviewed = writeQuickNote(f.original, 'Already here');
        f.peerSave(reviewed);
        const replace = await view.review('Replace saved Quick note');
        f.conflict('before');
        replace.click();
        view.close();
        await vi.waitFor(() => expect(view.root.textContent).toContain('Copy your draft'));
        expect(f.retained()?.value).toBe('Already here');
        view.close();
        f.peerSave(reviewed);
        const next = await f.inline();
        (await next.review('Replace saved Quick note')).click();
        await vi.waitFor(() => expect(f.retained()).toBeUndefined());
        next.close();
        expect(f.writes).toEqual([]);
        expect(recentChanges()).toEqual([]);
    });

    it('still autosaves ordinary input and never offers review for a formatting refusal', async () => {
        const f = selectedTitle(kind), view = await f.inline();
        view.type('Ordinary edit');
        view.input.blur();
        await vi.waitFor(() => expect(f.retained()).toBeUndefined());
        view.type('## Heading');
        view.input.blur();
        await vi.waitFor(() => expect(view.root.textContent).toContain('Couldn’t save'));
        expect(view.button('Review draft')).toBeUndefined();
        expect(f.disk()).toBe(writeQuickNote(f.original, 'Ordinary edit'));
        view.close();
        view.close();
    });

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
