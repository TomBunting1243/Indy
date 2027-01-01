import type {TAbstractFile, TFolder} from 'obsidian';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {mountMediaFolderDialog, type MediaFolderDialogOptions, type MediaFolderSaveResult} from '../src/media-folder-dialog';
import {focusReturnedFolder} from '../src/setup-dialog-viewport';
import type {MediaFolderPreview, MediaFolderPreviewRow} from '../src/media-folder-preview';
import {createMockApp, installObsidianDom, TFile as MockFile, TFolder as MockFolder} from './obsidian-mock';

const saved = {version: 1, paths: {movie: 'Cinema/Films', tv: 'Missing/TV', book: 'Shelves/Books', game: 'Play/Games'}} as const;
let dispose: (() => void) | undefined;

beforeEach(() => {
    installObsidianDom();
    // The real modal and its focus containment are exercised in the rendered host.
    Object.defineProperties(HTMLDialogElement.prototype, {
        showModal: {configurable: true, value(this: HTMLDialogElement) { this.open = true; }},
        close: {configurable: true, value(this: HTMLDialogElement) { this.open = false; }},
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {configurable: true, value: vi.fn()});
});
afterEach(() => {
    dispose?.();
    dispose = undefined;
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    document.body.replaceChildren();
});

function fixture(options: Partial<MediaFolderDialogOptions> = {}) {
    const root = new MockFolder('/') as unknown as TFolder;
    const entries = new Map<string, TAbstractFile>();
    const getFolderByPath = (path: string) => {
        const entry = entries.get(path);
        return entry instanceof MockFolder ? entry as unknown as TFolder : null;
    };
    const addFolder = (path: string) => {
        const slash = path.lastIndexOf('/');
        const parent = slash === -1 ? root : getFolderByPath(path.slice(0, slash));
        const folder = Object.assign(new MockFolder(path), {parent}) as unknown as TFolder;
        entries.set(path, folder);
        return folder;
    };
    for (const path of ['Cinema', 'Cinema/Films', 'Cinema/Films/Archive', 'Cinema/Café', 'Series', 'Series/テレビ', 'Shelves', 'Shelves/Books',
        'Play', 'Play/Games', 'Festival', 'Festival/Films', '.private', 'Vault settings']) addFolder(path);
    entries.set('Cinema/CATALOGUE.md', new MockFile('Cinema/CATALOGUE.md') as unknown as TAbstractFile);
    const vault = {
        configDir: 'Vault settings', getRoot: () => root, getFolderByPath,
        getAllLoadedFiles: () => Array.from(entries.values()),
        createFolder: vi.fn(async (path: string) => addFolder(path)),
    };
    const onSave = vi.fn<MediaFolderDialogOptions['onSave']>().mockResolvedValue({kind: 'saved'});
    const onClose = vi.fn();
    const readFolders = vi.fn(() => [...entries.values()].filter(entry => entry instanceof MockFolder) as unknown as TFolder[]);
    const entry = document.body.createEl('button', {text: 'Change folders'});
    const host = document.body.createDiv();
    const open = (selection: MediaFolderDialogOptions['saved'] = saved) => {
        entry.focus();
        dispose = mountMediaFolderDialog(host, {
            vault, saved: selection, requiredMedia: ['movie', 'tv', 'book', 'game'], readFolders, onSave, onClose, ...options,
        });
    };
    return {entries, vault, onSave, onClose, readFolders, addFolder, entry, open};
}

const query = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const control = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find(el =>
    el.textContent === label || el.getAttribute('aria-label') === label)!;
const click = (label: string) => control(label).click();
const key = (target: EventTarget, value: string) => target.dispatchEvent(new KeyboardEvent('keydown', {key: value, bubbles: true, cancelable: true}));
const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
};
const search = () => query<HTMLInputElement>('[role="combobox"]');
const folderName = () => query<HTMLInputElement>('.setup-create input');
const parentField = () => query<HTMLSelectElement>('.setup-create select');
const optionNames = () => [...document.querySelectorAll('[role="option"]')].map(el => el.textContent);
const afterPickerRead = () => vi.waitFor(() => expect(search()?.disabled).toBe(false));
const submit = () => query<HTMLFormElement>('.setup-create').requestSubmit(control('Create folder'));

async function openCreate() {
    click('Reconnect TV folder');
    await afterPickerRead();
    click('Create custom folder…');
}

it('owns the picker, custom creation and discard layout state across frame replacement', async () => {
    document.body.classList.add('is-mobile');
    const {open, onClose, vault} = fixture();
    const state = (layout: string, creating: boolean, discard = false) => {
        const dialog = query<HTMLDialogElement>('dialog');
        expect(query('.setup-content').dataset.setupLayout).toBe(layout);
        expect(dialog.classList.contains('setup-form-frame')).toBe(creating);
        expect(Boolean(query('form.setup-create-folder'))).toBe(creating);
        expect(query('.setup-head').classList.contains('setup-dismiss-only')).toBe(discard);
        expect(query('.setup-scroll').classList.contains('setup-scroll-discard')).toBe(discard);
        expect(Boolean(query('.setup-folder-results'))).toBe(layout === 'picker');
    };
    try {
        open();
        state('default', false);
        click('Reconnect TV folder');
        state('picker', false);
        expect(search().disabled).toBe(true);
        await afterPickerRead();
        type(search(), 'No matching folder');
        state('picker', false);
        click('Create custom folder…');
        state('create', true);
        expect(query<HTMLElement>('.setup-destination').hidden).toBe(true);
        expect(query('.setup-create').classList.contains('setup-parent-invalid')).toBe(false);
        parentField().value = 'Cinema/Films';
        type(folderName(), 'Deep archive');
        submit();
        await vi.waitFor(() => expect(parentField().getAttribute('aria-invalid')).toBe('true'));
        expect(query('.setup-create').classList.contains('setup-parent-invalid')).toBe(true);
        expect(document.activeElement).toBe(parentField());
        parentField().value = '';
        parentField().dispatchEvent(new Event('change', {bubbles: true}));
        expect(query('.setup-create').classList.contains('setup-parent-invalid')).toBe(false);
        expect(parentField().hasAttribute('aria-invalid')).toBe(false);
        type(folderName(), 'a/b');
        submit();
        await vi.waitFor(() => expect(folderName().getAttribute('aria-invalid')).toBe('true'));
        expect(query('.setup-create').classList.contains('setup-parent-invalid')).toBe(false);
        type(folderName(), '');
        expect(query<HTMLElement>('.setup-destination').hidden).toBe(true);
        expect(folderName().hasAttribute('aria-invalid')).toBe(false);
        key(folderName(), 'Escape');
        state('picker', false);
        await afterPickerRead();
        expect(document.activeElement).toBe(control('Create custom folder…'));
        click('Cancel');
        state('default', false);
        click('Clear folder choice for Movies');
        click('Cancel');
        state('default', false, true);
        click('Keep editing');
        state('default', false);
        click('Cancel');
        state('default', false, true);
        click('Discard choices');
        expect(query('dialog')).toBeNull();
        expect(onClose).toHaveBeenCalledExactlyOnceWith({kind: 'cancelled'});
        expect(vault.createFolder).not.toHaveBeenCalled();
    } finally { document.body.classList.remove('is-mobile'); }
});

it('reveals a committed folder error and corrected path above the portrait footer', async () => {
    const viewport = Object.assign(new EventTarget(), {height: 510, width: 393, offsetTop: 0, offsetLeft: 0});
    vi.stubGlobal('visualViewport', viewport);
    document.body.classList.add('is-mobile');
    const request = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(19);
    const flush = () => request.mock.calls.at(-1)![0](0);
    try {
        fixture().open();
        await openCreate();
        const body = query('.setup-scroll'), name = folderName();
        vi.spyOn(query('.setup-content'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 59, 393, 451));
        vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 123, 393, 321));
        vi.spyOn(name, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 360, 361, 44));
        const path = vi.spyOn(query('.setup-destination'), 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 420, 361, 350));
        vi.spyOn(query('.setup-warning'), 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 416, 361, 38));
        type(name, 'Invalid/Name');
        flush();
        expect(body.scrollTop).toBe(0);
        request.mockClear();
        submit();
        await vi.waitFor(() => expect(name.getAttribute('aria-invalid')).toBe('true'));
        expect(document.activeElement).toBe(name);
        expect(request).toHaveBeenCalledOnce();
        flush();
        expect(body.scrollTop).toBe(18);
        body.scrollTop = 0;
        path.mockReturnValue(new DOMRect(16, 420, 361, 48));
        request.mockClear();
        type(name, 'Cinema');
        expect(request).toHaveBeenCalledOnce();
        flush();
        expect(body.scrollTop).toBe(32);
        body.scrollTop = 0;
        viewport.dispatchEvent(new Event('resize'));
        flush();
        expect(body.scrollTop).toBe(32);
    } finally {
        request.mockRestore();
        document.body.classList.remove('is-mobile');
        vi.unstubAllGlobals();
    }
});

it('reveals the first folder path with its input in a short landscape scrollport', async () => {
    const viewport = Object.assign(new EventTarget(), {height: 208, width: 852, offsetTop: 0, offsetLeft: 0});
    vi.stubGlobal('visualViewport', viewport);
    document.body.classList.add('is-mobile');
    const request = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(19);
    const flush = () => request.mock.calls.at(-1)![0](0);
    try {
        fixture().open();
        await openCreate();
        const body = query('.setup-scroll');
        const preview = query('.setup-create > .setup-destination');
        vi.spyOn(query('.setup-content'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 852, 208));
        vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 60, 852, 87));
        vi.spyOn(folderName(), 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 90, 577, 44));
        const path = vi.spyOn(preview, 'getBoundingClientRect').mockReturnValue(new DOMRect(75, 140, 702, 20));
        expect(preview.hidden).toBe(true);
        expect(document.activeElement).toBe(folderName());
        flush();
        expect(body.scrollTop).toBe(0);
        request.mockClear();
        type(folderName(), 'Films');
        expect(preview.hidden).toBe(false);
        expect(request).toHaveBeenCalledOnce();
        flush();
        expect(body.scrollTop).toBe(21);
        request.mockClear();
        type(folderName(), 'Films and television');
        expect(request).not.toHaveBeenCalled();
        path.mockReturnValue(new DOMRect(75, 140, 702, 100));
        viewport.dispatchEvent(new Event('resize'));
        flush();
        expect(body.scrollTop).toBe(21);
        const warning = query('.setup-create > .setup-warning');
        warning.textContent = 'This folder already exists.';
        vi.spyOn(warning, 'getBoundingClientRect').mockReturnValue(new DOMRect(75, 140, 702, 18));
        body.scrollTop = 0;
        viewport.dispatchEvent(new Event('resize'));
        flush();
        expect(body.scrollTop).toBe(19);

        // A parent error occupies the row above Folder name when focus moves on.
        parentField().setAttribute('aria-invalid', 'true');
        warning.textContent = 'The parent folder is unavailable. Choose another one.';
        parentField().focus();
        flush();
        vi.mocked(warning.getBoundingClientRect).mockReturnValue(new DOMRect(75, 96, 702, 18));
        vi.mocked(folderName().getBoundingClientRect).mockReturnValue(new DOMRect(200, 120, 577, 44));
        body.scrollTop = 0;
        folderName().focus();
        flush();
        expect(body.scrollTop).toBe(25);

        // After keyboard dismissal the field fits but the footer can still cover its path or warning.
        viewport.height = 393;
        vi.mocked(query('.setup-content').getBoundingClientRect).mockReturnValue(new DOMRect(0, 0, 852, 393));
        vi.mocked(body.getBoundingClientRect).mockReturnValue(new DOMRect(0, 60, 852, 251));
        vi.mocked(folderName().getBoundingClientRect).mockReturnValue(new DOMRect(200, 250, 577, 44));
        path.mockReturnValue(new DOMRect(75, 300, 702, 20));
        type(folderName(), 'Cinema');
        body.scrollTop = 0;
        viewport.dispatchEvent(new Event('resize'));
        flush();
        expect(body.scrollTop).toBe(17);
        warning.textContent = 'This folder already exists.';
        vi.mocked(warning.getBoundingClientRect).mockReturnValue(new DOMRect(75, 300, 702, 36));
        body.scrollTop = 0;
        viewport.dispatchEvent(new Event('resize'));
        flush();
        expect(body.scrollTop).toBe(33);
    } finally {
        request.mockRestore();
        document.body.classList.remove('is-mobile');
        vi.unstubAllGlobals();
    }
});

const selected = {version: 1, paths: {...saved.paths, tv: 'Series/テレビ'}};
const none = {kind: 'ready', count: 0, episodes: 0, pending: 0, skipped: 0,
    reasons: {season: 0, unrecognized: 0}, samples: []} as const;
const report = (changes: Partial<MediaFolderPreview> = {}): MediaFolderPreview =>
    ({movie: none, tv: none, book: none, game: none, ...changes});
const example = (title: string): MediaFolderPreviewRow => ({...none, count: 1,
    samples: [{title, path: 'Cinema/Films/Example.md'}]});
const previewOf = (name: string) => control('Clear folder choice for ' + name).closest('.setup-item')!.querySelector<HTMLElement>('.setup-preview');

describe('collection preview in the folder review', () => {
    it('warns when replacing an active legacy default but stays quiet for a first assignment', async () => {
        const {addFolder, open} = fixture({saved: undefined, requiredMedia: []});
        addFolder('Library');
        addFolder('Library/Movies');
        open();
        const footer = () => query('.setup-foot').textContent;
        const hint = 'Existing playlists stay linked';
        expect(footer()).not.toContain(hint);
        click('Choose TV folder');
        await afterPickerRead();
        type(search(), 'Series/テレビ');
        key(search(), 'Enter');
        expect(control('Clear folder choice for TV')).toBeDefined();
        expect(footer()).not.toContain(hint);
        click('Change Movies folder');
        await afterPickerRead();
        type(search(), 'Festival/Films');
        key(search(), 'Enter');
        expect(footer()).toContain(hint);
        click('Change Movies folder');
        await afterPickerRead();
        type(search(), 'Library/Movies');
        key(search(), 'Enter');
        expect(footer()).not.toContain(hint);
    });

    it('explains playlist links only while a saved assignment differs, including after preview', async () => {
        const hint = 'Existing playlists stay linked to their original folders. To edit a playlist, choose its original folder again.';
        const footer = () => query('.setup-foot').textContent;
        fixture({preview: () => report(), requiredMedia: []}).open({version: 1, paths: {movie: 'Cinema/Films'}});
        expect(footer()).not.toContain(hint);
        async function choose(label: string, path: string) {
            click(label);
            await afterPickerRead();
            const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
            options.find(option => option.textContent === path)!.click();
        }
        await choose('Choose TV folder', 'Series');
        expect(control('Clear folder choice for TV')).toBeDefined();
        expect(footer()).not.toContain(hint);
        await choose('Change Movies folder', 'Festival/Films');
        expect(footer()).toContain(hint);
        click('Preview collection');
        expect(footer()).toContain(hint);
        click('Clear folder choice for Movies');
        expect(footer()).toContain(hint);
        await choose('Choose Movies folder', 'Cinema/Films');
        expect(footer()).not.toContain(hint);
    });

    it('inspects only on request, keeps the existing actions and renders samples as text', () => {
        const preview = vi.fn(() => report({
            movie: example('<img src=x> [[Film]]'),
            tv: {...none, count: 1, episodes: 2, skipped: 3, reasons: {season: 1, unrecognized: 2}},
            book: {...none, count: 1284, skipped: 1, reasons: {season: 0, unrecognized: 1}},
        }));
        const h = fixture({preview});
        h.open(selected);
        expect(preview).not.toHaveBeenCalled();
        expect(control('Save folders').disabled).toBe(true);
        click('Preview collection');
        expect(preview).toHaveBeenCalledExactlyOnceWith(selected);
        expect(document.activeElement).toBe(control('Refresh preview'));
        expect(query('.setup-intro').textContent).toBe('This preview leaves your notes unchanged.');
        expect(previewOf('Movies')!.textContent).toContain('1 movie');
        expect(previewOf('Movies')!.textContent).toContain('<img src=x> [[Film]]');
        expect(previewOf('Movies')!.textContent).toContain('Cinema/Films/Example.md');
        expect(query('dialog').querySelector('.setup-preview :is(img, a, button, [role=button])')).toBeNull();
        expect(previewOf('TV')!.textContent).toContain('1 show');
        expect(previewOf('TV')!.textContent).toContain('2 episode notes');
        expect(previewOf('TV')!.textContent).toMatch(/3 notes skipped.*2 unrecognized.*1 season/u);
        expect(previewOf('Books')!.textContent).toContain('1,284 books');
        expect(previewOf('Books')!.textContent).toContain('1 unrecognized note skipped');
        expect(previewOf('Games')!.textContent).toContain('0 games');
        const status = query('[role="status"]').textContent;
        expect(status).toMatch(/1 movie.*1 show.*2 episode notes.*1,284 books/u);
        expect(status).not.toMatch(/Cinema|Example\.md|<img/u);
        expect(control('Save folders').disabled).toBe(true);
        expect(h.readFolders).not.toHaveBeenCalled();
        expect(h.vault.createFolder).not.toHaveBeenCalled();
        click('Cancel');
        expect(h.onClose).toHaveBeenCalledExactlyOnceWith({kind: 'cancelled'});
        expect(h.onSave).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(h.entry);
    });

    it('refreshes partial counts in place without inventing a zero, replacing focus or losing the draft', async () => {
        const preview = vi.fn<NonNullable<MediaFolderDialogOptions['preview']>>()
            .mockReturnValueOnce(report({
                movie: {...none, kind: 'partial', pending: 2},
                tv: {...none, kind: 'partial', count: 2, episodes: 1, pending: 1},
                book: {...none, count: 1}, game: {...none, count: 1},
            }))
            .mockReturnValue(report({movie: example('New arrival'), tv: {...none, count: 2, episodes: 3}}));
        const h = fixture({preview});
        h.open();
        click('Reconnect TV folder');
        await afterPickerRead();
        type(search(), 'series');
        type(search(), 'テレビ');
        click('Series/テレビ');
        expect(preview).not.toHaveBeenCalled();
        click('Preview collection');
        expect(query('.setup-intro').textContent).toBe('This preview leaves your notes unchanged. Refresh the preview to check again.');
        expect(previewOf('Movies')!.textContent).toContain('No movies confirmed yet');
        expect(previewOf('Movies')!.textContent).toContain('2 notes couldn’t be checked');
        expect(previewOf('Movies')!.textContent).not.toContain('0 movies');
        expect(previewOf('TV')!.textContent).toMatch(/At least 2 shows.*[Aa]t least 1 episode note/u);
        expect(previewOf('TV')!.textContent).toContain('1 note couldn’t be checked');
        expect(previewOf('Books')!.textContent).toContain('1 book');
        expect(previewOf('Games')!.textContent).toContain('1 game');
        const refresh = control('Refresh preview');
        const group = query('.setup-group');
        refresh.click();
        expect(document.activeElement).toBe(refresh);
        expect(query('.setup-group')).toBe(group);
        expect(query('.setup-group').textContent).not.toMatch(/metadata|couldn’t be checked|at least/iu);
        expect(previewOf('TV')!.textContent).toContain('3 episode notes');
        expect(previewOf('Movies')!.textContent).toContain('New arrival');
        expect(preview.mock.calls).toEqual([[selected], [selected]]);
        expect(h.onSave).not.toHaveBeenCalled();
        click('Save folders');
        await vi.waitFor(() => expect(h.onSave).toHaveBeenCalledExactlyOnceWith(saved, selected));
    });

    it('removes prior results on failed refresh and hides protected, missing and unavailable paths', () => {
        const preview = vi.fn<NonNullable<MediaFolderDialogOptions['preview']>>()
            .mockReturnValueOnce(report({movie: example('First'), game: {kind: 'unavailable', problem: 'unavailable'}}))
            .mockImplementationOnce(() => { throw new Error('Vault settings/hidden detail'); })
            .mockReturnValue(report({movie: example('Recovered')}));
        const h = fixture({preview});
        h.open({version: 1, paths: {...saved.paths, book: 'Vault settings'}});
        click('Preview collection');
        expect(query('dialog').textContent).not.toMatch(/Vault settings|Missing\/TV|Play\/Games/u);
        expect(query('dialog').textContent).toContain('First');
        expect(query('dialog').textContent).toContain('Preview unavailable');
        expect(query('dialog').textContent).not.toMatch(/0 games|0 books|0 shows/u);
        click('Refresh preview');
        expect(query('dialog').textContent).not.toMatch(/First|hidden detail/u);
        expect(document.activeElement).toBe(control('Refresh preview'));
        click('Refresh preview');
        expect(query('dialog').textContent).toContain('Recovered');
        expect(h.onSave).not.toHaveBeenCalled();
        expect(h.vault.createFolder).not.toHaveBeenCalled();
    });

    it('invalidates on picker entry, back, assigning, clearing, conflict and accepting a new snapshot', async () => {
        const preview = vi.fn(() => report({movie: example('Old title')}));
        const h = fixture({preview, requiredMedia: []});
        const current = {version: 1, paths: {game: 'Play/Games'}};
        h.onSave.mockResolvedValueOnce({kind: 'conflict', current});
        h.open(selected);
        click('Preview collection');
        const stale = control('Refresh preview');
        click('Change Movies folder');
        await afterPickerRead();
        expect(query('dialog').textContent).not.toContain('Old title');
        stale.click();
        key(search(), 'Escape');
        expect(document.activeElement).toBe(control('Change Movies folder'));
        expect(query('dialog').textContent).not.toContain('Old title');
        expect(preview).toHaveBeenCalledTimes(1);
        click('Preview collection');
        click('Change TV folder');
        await afterPickerRead();
        click('Series');
        expect(query('dialog').textContent).not.toContain('Old title');
        click('Preview collection');
        click('Clear folder choice for Books');
        expect(query('dialog').textContent).not.toContain('Old title');
        click('Preview collection');
        click('Save folders');
        expect(query('dialog').textContent).not.toContain('Old title');
        await vi.waitFor(() => expect(control('Review current folders')).toBeDefined());
        expect(control('Preview collection')).toBeUndefined();
        click('Review current folders');
        expect(query('dialog').textContent).not.toContain('Old title');
        click('Preview collection');
        expect(preview).toHaveBeenLastCalledWith(current);
        expect(query('dialog').textContent).not.toContain('Old title');
        click('Cancel');
        expect(h.onSave).toHaveBeenCalledExactlyOnceWith(selected,
            {version: 1, paths: {movie: 'Cinema/Films', tv: 'Series', game: 'Play/Games'}});
    });

    it('stops previewing a replaced choice and still checks the live handle again on Save', async () => {
        const preview = vi.fn(() => report({tv: {...none, count: 7}}));
        const h = fixture({preview});
        h.open();
        click('Reconnect TV folder');
        await afterPickerRead();
        click('Series/テレビ');
        click('Preview collection');
        expect(query('dialog').textContent).toContain('7 shows');
        h.addFolder('Series/テレビ');
        click('Refresh preview');
        expect(query('dialog').textContent).not.toMatch(/7 shows|Series\/テレビ/u);
        click('Save folders');
        expect(h.onSave).not.toHaveBeenCalled();
        expect(query('[role="status"]').textContent).toBe('This folder is unavailable. Choose it again.');
        expect(query('dialog').textContent).not.toContain('7 shows');
    });

    it('refreshes a previously unavailable selection and its footer without changing the saved snapshot', () => {
        const preview = vi.fn(() => report({tv: {...none, count: 1}}));
        const h = fixture({preview});
        h.open();
        click('Preview collection');
        expect(query('.setup-feedback').textContent).toBe('Choose a folder for TV.');
        expect(query('dialog').textContent).not.toContain('Missing/TV');
        h.addFolder('Missing/TV');
        click('Refresh preview');
        expect(previewOf('TV')!.textContent).toContain('1 show');
        expect(query('.setup-feedback').textContent).toBe('');
        expect(control('Change TV folder')).toBeDefined();
        expect(h.onSave).not.toHaveBeenCalled();
        click('Cancel');
        expect(h.onClose).toHaveBeenCalledExactlyOnceWith({kind: 'cancelled'});
    });

    it('invalidates affected vault changes without rescanning, while ignoring siblings and removing observers on exit', () => {
        const preview = vi.fn(() => report({movie: example('Original')}));
        const h = fixture({preview}), {raw, emit, listeners} = createMockApp();
        Object.assign(h.vault, {on: raw.vault.on, offref: raw.vault.offref});
        h.open(selected);
        expect(listeners.size).toBe(0);
        click('Preview collection');
        click('Refresh preview');
        emit('modify', new MockFile('Cinema/Films Archive/Other.md'));
        expect(query('dialog').textContent).toContain('Original');
        emit('rename', new MockFile('Elsewhere/Moved.md'), 'Cinema/Films/Example.md');
        expect(query('dialog').textContent).not.toContain('Original');
        expect(document.activeElement).toBe(control('Preview collection'));
        expect(preview).toHaveBeenCalledTimes(2);
        expect([...listeners.values()].every(set => !set.size)).toBe(true);
        for (const [event, file] of [['create', new MockFile('Series/テレビ/New.md')],
            ['modify', new MockFile('Shelves/Books/Archive/Book.md')], ['delete', new MockFolder('Play')]] as const) {
            click('Preview collection');
            expect(query('dialog').textContent).toContain('Original');
            emit(event, file);
            expect(query('dialog').textContent).not.toContain('Original');
        }
        expect(preview).toHaveBeenCalledTimes(5);
        click('Cancel');
        expect([...listeners.values()].every(set => !set.size)).toBe(true);
        expect(h.onSave).not.toHaveBeenCalled();
    });

    it('uses the normal touch activation once and ignores a departed owner', () => {
        let active = true;
        const preview = vi.fn(() => report({movie: example('Original')}));
        const h = fixture({preview, ownerActive: () => active});
        h.open(selected);
        const inspect = control('Preview collection');
        for (const type of ['pointerdown', 'pointerup']) inspect.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerType: 'touch'}));
        expect(preview).not.toHaveBeenCalled();
        inspect.dispatchEvent(new PointerEvent('click', {bubbles: true, pointerType: 'touch'}));
        expect(preview).toHaveBeenCalledOnce();
        active = false;
        click('Refresh preview');
        expect(preview).toHaveBeenCalledOnce();
        expect(h.onSave).not.toHaveBeenCalled();
    });

    it('offers no scan without a capability, a selected folder, or a supported version', () => {
        const preview = vi.fn(() => report());
        for (const options of [{}, {preview, saved: {version: 1, paths: {}}}, {preview, saved: {version: 2, paths: selected.paths}}]) {
            const h = fixture(options);
            h.open();
            expect(control('Preview collection')).toBeUndefined();
            click('Cancel');
            expect(h.onSave).not.toHaveBeenCalled();
        }
        expect(preview).not.toHaveBeenCalled();
    });
});

describe('media folder dialog', () => {
    it('opens a fresh vault with unassigned media and can cancel the untouched draft', () => {
        const {entries, open, onSave, onClose} = fixture({saved: undefined});
        entries.clear();
        open();
        expect(control('Choose Movies folder')).toBeDefined();
        expect(control('Choose TV folder')).toBeDefined();
        expect(control('Choose Books folder')).toBeDefined();
        expect(control('Choose Games folder')).toBeDefined();
        click('Cancel');
        expect(onClose).toHaveBeenCalledExactlyOnceWith({kind: 'cancelled'});
        expect(onSave).not.toHaveBeenCalled();
    });

    it('refuses a same-path replacement between choosing a folder and saving the draft', async () => {
        const {addFolder, open, onSave} = fixture();
        open();
        click('Reconnect TV folder');
        await afterPickerRead();
        click('Series/テレビ');
        addFolder('Series/テレビ');
        click('Save folders');
        expect(onSave).not.toHaveBeenCalled();
        expect(query('[role="status"]').textContent).toBe('This folder is unavailable. Choose it again.');
    });

    it.each(['Movies', 'Games'])('keeps the returned %s folder with Change as the keyboard closes', async medium => {
        const h = fixture();
        h.open();
        click('Change ' + medium + ' folder');
        await afterPickerRead();
        type(search(), 'Festival/Films');
        let height = 87, resize!: () => void;
        const disconnect = vi.fn();
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback: () => void) { resize = callback; }
            observe() {}
            disconnect = disconnect;
        });
        document.body.classList.add('is-mobile');
        const top = medium === 'Movies' ? 155 : 380;
        const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
            const y = top - (this.closest('.setup-scroll')?.scrollTop ?? 0);
            if (this.matches('.setup-scroll')) return new DOMRect(75, 60, 702, height);
            if (this.matches('.setup-item')) return new DOMRect(75, y, 345, 125);
            if (this.matches('.setup-name')) return new DOMRect(75, y, 345, 32);
            if (this.matches('.setup-path')) return new DOMRect(75, y + 44, 345, 25);
            return new DOMRect(75, y + 81, 80, 44);
        });
        try {
            if (medium === 'Movies') key(search(), 'Enter');
            else click('Festival/Films');
            const change = control('Change ' + medium + ' folder'), body = query('.setup-scroll');
            const item = change.closest('.setup-item')!;
            expect(document.activeElement).toBe(change);
            expect(document.getElementById(change.getAttribute('aria-describedby')!)?.textContent).toBe('Festival/Films');
            expect(change.getBoundingClientRect().bottom).toBeLessThanOrEqual(147);
            expect(item.querySelector('.setup-path')!.getBoundingClientRect().top).toBeGreaterThanOrEqual(60);
            height = 251;
            resize();
            expect(item.getBoundingClientRect().top).toBe(68);
            expect(item.getBoundingClientRect().bottom).toBeLessThanOrEqual(303);
            expect(body.scrollTop).toBe(top - 68);
            expect(disconnect).toHaveBeenCalled();
            const save = control('Save folders');
            expect(save.disabled).toBe(false);
            expect(document.getElementById(save.getAttribute('aria-describedby')!)?.textContent).toContain('Existing playlists stay linked');
            expect(h.onSave).not.toHaveBeenCalled();
        } finally {
            rect.mockRestore();
            document.body.classList.remove('is-mobile');
            vi.unstubAllGlobals();
        }
    });

    it.each(['scroll', 'focus', 'abort', 'settle'])('stops following an oversized portrait path on %s', reason => {
        const h = fixture();
        h.open();
        const change = control('Change Games folder'), body = query('.setup-scroll');
        const item = change.closest('.setup-item')!, path = item.querySelector('.setup-path')!;
        const frame = new AbortController();
        let resize!: () => void;
        const disconnect = vi.fn();
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback: () => void) { resize = callback; }
            observe() {}
            disconnect = disconnect;
        });
        document.body.classList.add('is-mobile');
        vi.useFakeTimers();
        try {
            vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 120, 393, 250));
            vi.spyOn(item, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 400, 361, 380));
            vi.spyOn(path, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 452, 361, 328));
            vi.spyOn(change, 'getBoundingClientRect').mockReturnValue(new DOMRect(225, 400, 80, 44));
            focusReturnedFolder(body, change, frame.signal);
            expect(body.scrollTop).toBe(278);
            body.dispatchEvent(new Event('scroll'));
            expect(disconnect).not.toHaveBeenCalled();
            if (reason === 'scroll') {
                body.scrollTop += 50;
                body.dispatchEvent(new Event('scroll'));
            } else if (reason === 'focus') control('Cancel').focus();
            else if (reason === 'abort') frame.abort();
            else vi.advanceTimersByTime(1000);
            expect(disconnect).toHaveBeenCalledOnce();
            const previous = body.scrollTop;
            resize();
            expect(body.scrollTop).toBe(previous);
        } finally {
            frame.abort();
            document.body.classList.remove('is-mobile');
            vi.useRealTimers();
            vi.unstubAllGlobals();
        }
    });

    it('reveals the safe Enter target and arrow-selected conflicts inside the compact results only', async () => {
        let resize!: () => void;
        const disconnect = vi.fn();
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback: () => void) { resize = callback; }
            observe() {}
            disconnect = disconnect;
        });
        document.body.classList.add('is-mobile');
        try {
            const h = fixture();
            h.open();
            click('Reconnect TV folder');
            await afterPickerRead();
            const input = search(), results = query('.setup-folder-results'), body = query('.setup-scroll');
            const active = () => document.getElementById(input.getAttribute('aria-activedescendant')!);
            let height = 87;
            // Only the two-column layout gives results their own scrolling port.
            results.style.overflowY = 'auto';
            const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
                if (this === results) return new DOMRect(360, 60, 417, height);
                const index = [...results.querySelectorAll('[role=option]')].indexOf(this);
                return new DOMRect(360, 60 + index * 60 - results.scrollTop, 417, 60);
            });
            try {
                type(input, 'films');
                expect(active()?.textContent).toBe('Festival/Films');
                expect(results.scrollTop).toBe(93);
                results.scrollTop = 0;
                results.dispatchEvent(new Event('scroll'));
                expect(results.scrollTop).toBe(0);
                height = 80;
                resize();
                expect(results.scrollTop).toBe(100);
                key(input, 'ArrowUp');
                expect(active()?.querySelector('.fd-row__meta')?.textContent).toBe('Movies and TV need separate folders.');
                expect(results.scrollTop).toBe(60);
                expect(body.scrollTop).toBe(0);
                expect(document.activeElement).toBe(input);
                type(input, 'Cinema/Films');
                expect(input.hasAttribute('aria-activedescendant')).toBe(false);
                expect(results.scrollTop).toBe(0);
                key(input, 'Enter');
                expect(document.activeElement).toBe(input);
                type(input, 'films');
                expect(results.scrollTop).toBe(100);
                key(input, 'Enter');
                expect(query('.setup-group').textContent).toContain('Festival/Films');
                expect(disconnect).toHaveBeenCalled();
                expect(h.onSave).not.toHaveBeenCalled();
            } finally { rect.mockRestore(); }
        } finally {
            document.body.classList.remove('is-mobile');
            vi.unstubAllGlobals();
        }
    });

    it('searches and picks with the keyboard, then confirms a dirty close and restores entry focus', async () => {
        const {entry, onClose, onSave, open, vault} = fixture();
        open();
        click('Save folders');
        expect(document.activeElement).toBe(control('Reconnect TV folder'));
        click('Reconnect TV folder');
        await afterPickerRead();
        expect(document.activeElement).toBe(search());
        const results = query('.setup-scroll > .setup-folder-results');
        expect(results.contains(search())).toBe(false);
        expect(results.contains(query('[role=listbox]'))).toBe(true);
        results.scrollTop = 120;
        type(search(), 'films');
        expect(results.scrollTop).toBe(0);
        const overlap = 'Movies and TV need separate folders.';
        expect(optionNames()).toEqual(['Cinema/Films' + overlap, 'Cinema/Films/Archive' + overlap, 'Festival/Films']);
        expect(document.getElementById(search().getAttribute('aria-activedescendant')!)?.textContent).toBe('Festival/Films');
        key(search(), 'ArrowUp');
        expect(document.getElementById(search().getAttribute('aria-activedescendant')!)?.textContent).toBe('Cinema/Films/Archive' + overlap);
        key(search(), 'Enter');
        expect(document.querySelectorAll('.setup-warning')).toHaveLength(2);
        expect(control('Change TV folder')).toBe(document.activeElement);
        key(document.activeElement!, 'Escape');
        expect(document.activeElement).toBe(control('Keep editing'));
        click('Keep editing');
        expect(document.querySelectorAll('.setup-warning')).toHaveLength(2);
        click('Close');
        click('Discard choices');
        expect(document.activeElement).toBe(entry);
        expect(onClose).toHaveBeenCalledExactlyOnceWith({kind: 'cancelled'});
        expect(onSave).not.toHaveBeenCalled();
        expect(vault.createFolder).not.toHaveBeenCalled();
    });

    it('keeps a single labelled mobile discard question and returns to the same draft on Escape or Close', () => {
        const {entry, open, onSave, onClose} = fixture();
        document.body.classList.add('is-mobile');
        try {
            open();
            const dialog = query<HTMLDialogElement>('dialog');
            click('Clear folder choice for Movies');
            for (const exit of ['Escape', 'Close', 'Keep editing']) {
                click('Cancel');
                expect(document.activeElement).toBe(control('Keep editing'));
                const title = query('.setup-scroll .setup-discard h2');
                expect(title.textContent).toBe('Discard unsaved folder choices?');
                expect(dialog.getAttribute('aria-labelledby')).toBe(title.id);
                expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent)
                    .toBe('Folders you created will stay in your vault.');
                if (exit === 'Escape') key(document.activeElement!, exit);
                else click(exit);
                expect(dialog.hasAttribute('aria-describedby')).toBe(false);
                expect(control('Choose Movies folder')).toBeDefined();
                expect(onClose).not.toHaveBeenCalled();
            }
            click('Cancel');
            click('Discard choices');
            expect(document.activeElement).toBe(entry);
            expect(onClose).toHaveBeenCalledExactlyOnceWith({kind: 'cancelled'});
            expect(onSave).not.toHaveBeenCalled();
        } finally { document.body.classList.remove('is-mobile'); }
    });

    it('creates only on submit and keeps the folder after discarding the settings draft', async () => {
        const {entries, onSave, open, vault} = fixture();
        open();
        await openCreate();
        expect(parentField().value).toBe('');
        expect([...parentField().options].map(option => option.value)).not.toContain('Vault settings');
        expect([...parentField().options].map(option => option.value)).not.toContain('.private');
        expect(document.activeElement).toBe(folderName());
        type(folderName(), 'Abandoned');
        key(folderName(), 'Escape');
        await afterPickerRead();
        expect(document.activeElement).toBe(control('Create custom folder…'));
        expect(vault.createFolder).not.toHaveBeenCalled();
        click('Create custom folder…');
        parentField().value = 'Cinema';
        type(folderName(), 'Television 📺');
        expect(query('output').textContent).toBe('Cinema/Television 📺');
        submit();
        await vi.waitFor(() => expect(document.activeElement).toBe(control('Change TV folder')));
        expect(query('[role="status"]').textContent).toBe('Folder created. It will stay in your vault even if you cancel.');
        expect(vault.createFolder).toHaveBeenCalledExactlyOnceWith('Cinema/Television 📺');
        expect(onSave).not.toHaveBeenCalled();
        click('Cancel');
        click('Discard choices');
        expect(entries.has('Cinema/Television 📺')).toBe(true);
        open();
        click('Reconnect TV folder');
        await afterPickerRead();
        expect(optionNames()).toContain('Cinema/Television 📺');
    });

    it.each([
        ['', 'a/b', 'Try a short folder name without slashes, periods or special characters.', 'input'],
        ['', 'Vault settings', 'Choose a location outside the vault’s configuration folder.', 'input'],
        ['', '.obsidian', 'Try a short folder name without slashes, periods or special characters.', 'input'],
        ['', 'Library', 'Choose a folder inside Library, such as Library/TV.', 'input'],
        ['', 'resume_session.md', 'This location is reserved. Choose another folder.', 'input'],
        ['Cinema', 'films', 'This folder already exists. Select it from the folder list or use another name.', 'input'],
        ['Cinema', 'Cafe\u0301', 'This folder already exists. Select it from the folder list or use another name.', 'input'],
        ['Cinema', 'catalogue.md', 'A file already uses this name. Choose another name.', 'input'],
        ['Cinema/Films', 'Deep archive', 'Movies and TV need separate folders.', 'select'],
    ])('keeps the form after refusing %s → %s', async (parent, name, message, field) => {
        const {open, vault} = fixture();
        open();
        await openCreate();
        parentField().value = parent;
        type(folderName(), name);
        submit();
        await vi.waitFor(() => expect(query('[role="alert"]').textContent).toBe(message));
        expect(document.activeElement).toBe(query('.setup-create ' + field));
        expect(document.activeElement?.getAttribute('aria-invalid')).toBe('true');
        expect(parentField().value).toBe(parent);
        expect(folderName().value).toBe(name);
        expect(vault.createFolder).not.toHaveBeenCalled();
    });

    it('keeps the parent-warning row state aligned with the existing aria-invalid lifecycle on retry', async () => {
        const {entries, addFolder, open, vault} = fixture();
        open();
        await openCreate();
        parentField().value = 'Cinema';
        const original = entries.get('Cinema')!;
        addFolder('Cinema');
        type(folderName(), 'New series');
        submit();
        await vi.waitFor(() => expect(parentField().getAttribute('aria-invalid')).toBe('true'));
        expect(query('.setup-create').classList.contains('setup-parent-invalid')).toBe(true);
        // Without an edit, the previous parent aria-invalid stays present even if the vault's problem changes.
        entries.set('Cinema', original);
        addFolder('Cinema/New series');
        submit();
        await vi.waitFor(() => expect(folderName().getAttribute('aria-invalid')).toBe('true'));
        expect(parentField().getAttribute('aria-invalid')).toBe('true');
        expect(query('.setup-create').classList.contains('setup-parent-invalid')).toBe(true);
        type(folderName(), 'New');
        expect(parentField().hasAttribute('aria-invalid')).toBe(false);
        expect(query('.setup-create').classList.contains('setup-parent-invalid')).toBe(false);
        expect(vault.createFolder).not.toHaveBeenCalled();
    });

    it('rechecks parent identity on submission, even for a replacement with the same path', async () => {
        const {addFolder, open, vault} = fixture();
        open();
        await openCreate();
        parentField().value = 'Cinema';
        addFolder('Cinema');
        type(folderName(), 'New series');
        submit();
        await vi.waitFor(() => expect(query('[role="alert"]').textContent).toBe('The parent folder is unavailable. Choose another one.'));
        expect(document.activeElement).toBe(parentField());
        expect(vault.createFolder).not.toHaveBeenCalled();
    });

    it('preserves the draft through a save conflict, refreshes from the caller, and saves against the refreshed snapshot', async () => {
        const current = {version: 1, paths: {...saved.paths, movie: 'Festival/Films', tv: 'Series/テレビ'}};
        const {open, onSave, onClose, vault} = fixture();
        onSave.mockResolvedValueOnce({kind: 'conflict', current});
        open();
        await openCreate();
        type(folderName(), 'New TV');
        submit();
        await vi.waitFor(() => expect(control('Change TV folder')).toBeDefined());
        click('Save folders');
        await vi.waitFor(() => expect(document.activeElement).toBe(control('Review current folders')));
        expect(onSave).toHaveBeenCalledExactlyOnceWith(saved, {version: 1, paths: {...saved.paths, tv: 'New TV'}});
        expect(control('Save folders').disabled).toBe(true);
        expect(query('dialog').textContent).toContain('Your folder choices changed. Review them before saving.');
        expect(query('.setup-group').textContent).toContain('New TV');
        click('Review current folders');
        expect(query('.setup-group').textContent).toContain('Festival/Films');
        expect(document.activeElement).toBe(control('Change Movies folder'));
        click('Change TV folder');
        await afterPickerRead();
        expect(optionNames()).toContain('New TV');
        click('New TV');
        click('Save folders');
        await vi.waitFor(() => expect(onClose).toHaveBeenCalledExactlyOnceWith({kind: 'saved', message: 'Media folders saved.'}));
        expect(onSave).toHaveBeenLastCalledWith(current, {version: 1, paths: {...current.paths, tv: 'New TV'}});
        expect(vault.createFolder).toHaveBeenCalledTimes(1);
    });

    it('shows a retry after vault discovery fails and ignores a result from a departed picker', async () => {
        let resolveRead!: (folders: readonly TFolder[]) => void;
        const readFolders = vi.fn<MediaFolderDialogOptions['readFolders']>()
            .mockRejectedValueOnce(new Error('Unavailable'))
            .mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }));
        const {open} = fixture({readFolders});
        open();
        click('Reconnect TV folder');
        await vi.waitFor(() => expect(control('Reload folders')).toBeDefined());
        expect(control('Create custom folder…').disabled).toBe(true);
        click('Reload folders');
        expect(query('[role="listbox"]').getAttribute('aria-busy')).toBe('true');
        click('Cancel');
        resolveRead([]);
        await Promise.resolve();
        expect(document.activeElement).toBe(control('Reconnect TV folder'));
    });

    it('can keep only Books from the available legacy folders without moving anything', async () => {
        const {entries, addFolder, open, onSave, vault} = fixture({requiredMedia: [], saved: undefined});
        for (const path of ['Library/Movies', 'Library/TV', 'Library/Books', 'Library/Video Games']) addFolder(path);
        const before = [...entries];
        open();
        click('Clear folder choice for Movies');
        click('Clear folder choice for TV');
        click('Clear folder choice for Games');
        expect(control('Choose Games folder')).toBeDefined();
        click('Save folders');
        await vi.waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith(undefined, {version: 1, paths: {book: 'Library/Books'}}));
        expect([...entries]).toEqual(before);
        expect(vault.createFolder).not.toHaveBeenCalled();
    });

    it('blocks changing or creating folders for an unsupported settings format', () => {
        const {open, onSave, vault} = fixture({saved: {version: 5, paths: {movie: 'Cinema'}}});
        open();
        expect(control('Change Movies folder').disabled).toBe(true);
        expect(control('Choose Books folder').disabled).toBe(true);
        expect(control('Save folders').disabled).toBe(true);
        expect(onSave).not.toHaveBeenCalled();
        expect(vault.createFolder).not.toHaveBeenCalled();
    });

    it('lets the caller permit unassigned media and suppresses duplicate saves while pending', async () => {
        let finish!: (result: MediaFolderSaveResult) => void;
        const {onSave, onClose, open} = fixture({requiredMedia: []});
        onSave.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        open({version: 1, paths: {}});
        click('Choose Movies folder');
        await afterPickerRead();
        click('Cinema/Films');
        click('Save folders');
        click('Save folders');
        expect(onSave).toHaveBeenCalledExactlyOnceWith({version: 1, paths: {}}, {version: 1, paths: {movie: 'Cinema/Films'}});
        finish({kind: 'failed'});
        await vi.waitFor(() => expect(query('[role="status"]').textContent).toBe('Couldn’t confirm the save. Reopen Media folders to check your choices.'));
        expect(onClose).not.toHaveBeenCalled();
        expect(control('Save folders').disabled).toBe(false);
    });
});
