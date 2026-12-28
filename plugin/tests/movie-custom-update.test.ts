import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {TFile as Note} from 'obsidian';
import type LibraryPlugin from '../src/main';
import {bindDocumentDefaults} from '../src/document-defaults';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {DEFAULT_SETTINGS} from '../src/settings';
import {
    bindMediaCustomization, defaultCustomizationDraft, refreshMediaCustomization, storedMediaCustomization, type TitleKind,
} from '../src/media-customization';
import {compileMovieCustomization, readMovieWriting, readTitleWriting} from '../src/movie-custom-document';
import {bindMovieCustomization, defaultMovieCustomization} from '../src/movie-customization';
import {previewArrangement} from '../src/document-apply';
import {captureMovieUpdate} from '../src/movie-custom-update-plan';
import {openMovieUpdate, openTitleUpdate} from '../src/movie-custom-update';
import {clearRecentChanges, recentChanges} from '../src/undo-toast';
import {createMockApp, installObsidianDom, MarkdownView, TFile, TFolder} from './obsidian-mock';

vi.mock('../src/mobile-sheet', () => ({
    bindOwnedRoot: vi.fn(),
    MobileTaskModal: class {
        modalEl = document.body.createDiv();
        contentEl = this.modalEl.createDiv({cls: 'modal-content'});
        titleEl = this.modalEl.createEl('h2');
        constructor(readonly app: unknown) {}
        setTitle(title: string) { this.titleEl.textContent = title; }
        onOpen() {}
        onClose() {}
        open() { this.onOpen(); }
        close() { this.modalEl.remove(); this.onClose(); }
        dispose() { this.close(); }
    },
}));
vi.mock('obsidian', async original => ({
    ...await original<typeof import('./obsidian-mock')>(),
    Notice: class {
        containerEl = document.body.createDiv();
        messageEl = this.containerEl.createDiv();
        hide() {this.containerEl.remove();}
    },
}));

const raw = '\uFEFF---\r\nType: movie\r\nTitle: Friday Night\r\nStatus: Queue\r\nWatched with: Sam # keep\r\nSeat number: 0\r\nDouble feature: false\r\nClub date: 2026-12-25\r\nSnacks: ["Sweet, salty", Popcorn]\r\nOther: "Unchanged"\r\n---\r\n## Notes\r\nMy words.  \r\n';
const draft = (value = 'Jo') => new Map([['watched_with', value]]);
const encoder = new TextEncoder();
const control = (id: string) => document.querySelector<HTMLButtonElement>(`[data-fd-control="${id}"]`)!;
const change = (value: string) => {
    const input = control('property-watched_with');
    input.value = value;
    input.dispatchEvent(new Event('input'));
};

beforeEach(() => {
    installObsidianDom();
    document.body.replaceChildren();
});
afterEach(() => {
    clearRecentChanges();
    document.body.replaceChildren();
});

function settings() {
    const config = defaultMovieCustomization();
    config.fields = [
        {id: 'watched_with', key: 'Watched with', type: 'text', ask: true, show: true},
        {id: 'seat', key: 'Seat number', type: 'number', ask: false, show: false},
        {id: 'double', key: 'Double feature', type: 'checkbox', ask: false, show: false},
        {id: 'club', key: 'Club date', type: 'date', ask: false, show: true},
        {id: 'snacks', key: 'Snacks', type: 'list', ask: false, show: false},
    ];
    config.template = 'Seen with {{ field.watched_with }}';
    return config;
}

function fixture(before = raw, kind: TitleKind = 'movie') {
    const m = createMockApp();
    const config = settings();
    const dir = new TFolder('Library/' + (kind === 'movie' ? 'Movies' : kind === 'game' ? 'Video Games' : kind === 'book' ? 'Books' : 'TV'));
    m.files.set(dir.path, dir);
    const file = m.addFile(dir.path + '/Friday Night.md', before);
    file.stat.size = encoder.encode(before).length;
    m.setActive(file);
    const view = Object.assign(new MarkdownView(), {
        file, getMode: () => 'source', getViewData: () => m.texts.get(file.path)!,
        editor: {getValue: () => m.texts.get(file.path)!},
    });
    const leaf = {view};
    Object.assign(m.raw.workspace, {
        iterateAllLeaves: (fn: (entry: typeof leaf) => void) => fn(leaf),
        getActiveViewOfType: () => view,
    });
    Object.assign(m.raw.metadataCache, {resolvedLinks: {}, getFileCache: () => ({frontmatter: {Type: 'movie'}})});
    if (kind !== 'movie') Object.assign(m.raw.metadataCache, {getFileCache: () => ({frontmatter: splitMediaFrontmatter(before).fm})});
    const vault = m.raw.vault, process = vault.process;
    Object.assign(vault, {
        configDir: '.obsidian', getFolderByPath: (path: string) => m.files.get(path),
        readBinary: async (note: TFile) => encoder.encode(m.texts.get(note.path)).buffer,
        process: async (note: TFile, fn: (text: string) => string) => {
            const value = await process(note, fn);
            note.stat.mtime++;
            note.stat.size = encoder.encode(value).length;
            return value;
        },
    });
    Object.assign(vault.adapter, {stat: async (path: string) => ({type: 'file', ...vault.getFileByPath(path)?.stat})});
    bindMovieCustomization(m.app, () => config);
    const state = {live: true, revision: 0};
    const plugin = {app: m.app, runtimeReady: true, disposed: false, register: vi.fn(),
        readMediaFolderRevision: () => ({revision: state.revision})} as unknown as LibraryPlugin;
    const note = file as unknown as Note;
    return {...m, file, view, state, config, plugin, before, capture: () => captureMovieUpdate(plugin, note, () => state.live, kind),
        open: () => kind === 'movie' ? openMovieUpdate(plugin, note) : openTitleUpdate(plugin, note, kind)};
}

it('plans only the changed YAML, preserves all body bytes and offers exact one-use Undo after the sheet closes', async () => {
    const f = fixture();
    const movie = await f.capture();
    expect(movie.values).toEqual({watched_with: 'Sam', seat: 0, double: false, club: '2026-12-25', snacks: ['Sweet, salty', 'Popcorn']});
    const plan = await movie.preview(draft(), false);
    expect(plan.properties).toEqual([{key: 'Watched with', before: 'Sam', after: 'Jo'}]);
    expect(plan.before).toBe(raw);
    expect(plan.after).toBe(raw.replace('Sam', 'Jo'));
    expect(f.writes).toEqual([]);
    const undo = await plan.apply();
    f.state.live = false;
    expect(f.texts.get(f.file.path)).toBe(plan.after);
    await expect(plan.apply()).rejects.toThrow();
    await undo();
    expect(f.texts.get(f.file.path)).toBe(raw);
    await expect(undo()).rejects.toThrow();
    expect(f.writes.map(row => row.path)).toEqual([f.file.path, f.file.path]);
});

it('refreshes only on request, using the newly edited values and protecting any user revision', async () => {
    const original = compileMovieCustomization(settings(), '---\nType: movie\nTitle: Friday Night\n---\n> [!summary]\n> A second chance.\n', undefined, false, {watched_with: 'Sam'});
    const f = fixture(original), movie = await f.capture();
    const ordinary = await movie.preview(draft(), false);
    expect(readMovieWriting(ordinary.after)).toBe('Seen with Sam');
    const explicit = await movie.preview(draft(), true);
    expect(explicit.writing).toEqual({before: 'Seen with Sam', after: 'Seen with Jo'});
    await expect(ordinary.apply()).rejects.toThrow();
    const undo = await explicit.apply();
    expect(f.texts.get(f.file.path)).toBe(explicit.after);
    await undo();
    expect(f.texts.get(f.file.path)).toBe(original);
    const edited = original.replace('Seen with Sam', 'An evening with Sam.');
    const g = fixture(edited), guarded = await g.capture();
    await expect(guarded.preview(draft(), true)).rejects.toThrow(/writing/u);
    const safe = await guarded.preview(draft(), false);
    expect(safe.after).toBe(edited.replace('Watched with: Sam', 'Watched with: Jo'));
    expect(g.writes).toEqual([]);
});

it.each(['view', 'settings', 'folder', 'selection', 'close', 'unload', 'bytes', 'editor', 'path', 'cache'])(
    'refuses a stale %s before publication', async reason => {
        const f = fixture(), movie = await f.capture(), preview = await movie.preview(draft(), false);
        switch (reason) {
            case 'view': Object.assign(f.raw.workspace, {getActiveViewOfType: () => ({...f.view})}); break;
            case 'settings': f.config.labels.Queue = 'Friday'; break;
            case 'folder': f.state.revision++; break;
            case 'selection': f.setActive(null); break;
            case 'close': f.state.live = false; break;
            case 'unload': f.plugin.disposed = true; break;
            case 'bytes': f.texts.set(f.file.path, raw.replace('Queue', 'Later')); break;
            case 'editor': f.view.editor.getValue = () => raw + 'unpublished'; break;
            case 'path': f.file.path = 'Library/Movies/Another.md'; break;
            case 'cache': Object.assign(f.raw.metadataCache, {getFileCache: () => ({frontmatter: {Type: 'book'}})}); break;
        }
        await expect(preview.apply()).rejects.toThrow();
        expect(f.writes).toEqual([]);
    },
);

it('compares the open image again before preview, inside Vault.process and before Undo', async () => {
    const f = fixture(), movie = await f.capture();
    f.texts.set(f.file.path, raw.replace('Sam', 'Max'));
    await expect(movie.preview(draft(), false)).rejects.toThrow();
    expect(f.writes).toEqual([]);
    const g = fixture(), proposal = await (await g.capture()).preview(draft(), false);
    const process = g.raw.vault.process;
    vi.spyOn(g.raw.vault, 'process').mockImplementation((file, fn) => {
        g.texts.set(file.path, raw + 'late edit');
        return process(file, fn);
    });
    await expect(proposal.apply()).rejects.toThrow();
    expect(g.writes).toEqual([]);
    const h = fixture(), undo = await (await (await h.capture()).preview(draft(), false)).apply();
    const newer = h.texts.get(h.file.path) + 'later';
    h.texts.set(h.file.path, newer);
    await expect(undo()).rejects.toThrow();
    expect(h.texts.get(h.file.path)).toBe(newer);
    expect(h.writes).toHaveLength(1);
});

it.each(['Type: movie\ntype: book', 'TYPE: movie', 'Type: book', 'Type: movie\njack_preview_of: A', 'Type: movie\nWatched_With: Someone'])(
    'rejects ambiguous or conflicting native properties even with a stale cache · %s', async header => {
        const f = fixture(raw.replace('Type: movie', header));
        await expect(f.capture()).rejects.toThrow();
        expect(f.writes).toEqual([]);
    },
);

it('keeps the draft after a refusal and updates only after interacting with Preview and Update note', async () => {
    const f = fixture();
    f.open();
    await vi.waitFor(() => expect(control('preview')?.disabled).toBe(true));
    expect(control('property-watched_with').value).toBe('Sam');
    expect(control('property-seat').value).toBe('0');
    expect(control('property-double').querySelector('[aria-checked="true"]')?.textContent).toBe('No');
    expect(control('property-club').value).toBe('2026-12-25');
    expect(control('property-snacks').value).toBe('"Sweet, salty", Popcorn');
    change('');
    control('preview').click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Keep a value'));
    change('Jo');
    control('cancel').click();
    control('keep').click();
    expect(control('property-watched_with').value).toBe('Jo');
    control('preview').click();
    await vi.waitFor(() => expect(control('update')).toBeTruthy());
    expect([...document.querySelectorAll('pre')].map(el => el.textContent)).toEqual([raw, raw.replace('Sam', 'Jo')]);
    control('back').click();
    expect(control('property-watched_with').value).toBe('Jo');
    control('preview').click();
    await vi.waitFor(() => expect(control('update')).toBeTruthy());
    expect(f.writes).toEqual([]);
    control('update').click();
    control('update').click();
    await vi.waitFor(() => expect(recentChanges()).toHaveLength(1));
    expect(f.writes).toHaveLength(1);
    expect(f.texts.get(f.file.path)).toBe(raw.replace('Sam', 'Jo'));
    document.querySelector<HTMLButtonElement>('.library-toast-action')!.click();
    await vi.waitFor(() => expect(recentChanges()).toHaveLength(0));
    expect(f.texts.get(f.file.path)).toBe(raw);
});

it('stops after a lost acknowledgment and shows the comparison without leaking the host error or offering a blind Undo', async () => {
    const f = fixture();
    const process = f.raw.vault.process;
    vi.spyOn(f.raw.vault, 'process').mockImplementation(async (file, fn) => {
        await process(file, fn);
        throw Error('PRIVATE diagnostic');
    });
    f.open();
    await vi.waitFor(() => expect(control('preview')).toBeTruthy());
    change('Jo');
    control('preview').click();
    await vi.waitFor(() => expect(control('update')).toBeTruthy());
    control('update').click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('couldn’t confirm the update'));
    expect(document.body.textContent).not.toContain('PRIVATE');
    expect(control('update')).toBeNull();
    expect(document.querySelectorAll('pre')).toHaveLength(2);
    expect(f.writes).toHaveLength(1);
    expect(recentChanges()).toEqual([]);
});

it('supports a writing-only preview without touching the properties or allowing ambiguous YAML', async () => {
    const original = compileMovieCustomization(settings(), '---\nType: movie\nTitle: Friday Night\n---\n> [!summary]\n> A second chance.\n', undefined, false, {watched_with: 'Sam'});
    const f = fixture(original);
    f.config.template = 'Friday with {{ field.watched_with }}';
    const proposal = await (await f.capture()).preview(new Map(), true);
    expect(proposal.properties).toEqual([]);
    expect(proposal.writing).toEqual({before: 'Seen with Sam', after: 'Friday with Sam'});
    expect(proposal.after.split('\n---\n')[0]).toBe(original.split('\n---\n')[0]);
    const bad = fixture(original.replace('Title: Friday Night', 'Title: Friday Night\nTitle: Another'));
    bad.config.template = f.config.template;
    await expect(bad.capture().then(movie => movie.preview(new Map(), true))).rejects.toThrow();
    expect(bad.writes).toEqual([]);
});

it('disposes a dirty sheet immediately and revokes its preview even if plugin unload is still in progress', async () => {
    const f = fixture();
    f.open();
    await vi.waitFor(() => expect(control('preview')).toBeTruthy());
    change('Jo');
    control('preview').click();
    await vi.waitFor(() => expect(control('update')).toBeTruthy());
    const update = control('update');
    const [dispose] = vi.mocked(f.plugin.register).mock.calls[0];
    dispose();
    expect(document.querySelector('.library-movie-update')).toBeNull();
    update.click();
    expect(f.writes).toEqual([]);
});

it('shows an edited snapshot conflict, keeps the writing and allows a property-only retry and discard', async () => {
    const original = compileMovieCustomization(settings(), '---\nType: movie\nTitle: Friday Night\n---\n> [!summary]\n> A second chance.\n',
        undefined, false, {watched_with: 'Sam'});
    const edited = original.replace('Seen with Sam', 'An evening with Sam.');
    const f = fixture(edited);
    f.open();
    await vi.waitFor(() => expect(control('preview')).toBeTruthy());
    expect(document.body.textContent).toContain('Your writing has changed');
    expect(control('writing')).toBeNull();
    change('Jo');
    expect(control('property-watched_with').value).toBe('Jo');
    control('preview').click();
    await vi.waitFor(() => expect(control('update')).toBeTruthy());
    expect(document.querySelectorAll('pre')[1].textContent).toBe(edited.replace('Watched with: Sam', 'Watched with: Jo'));
    control('back').click();
    control('cancel').click();
    control('discard').click();
    expect(document.querySelector('.library-movie-update')).toBeNull();
    expect(f.writes).toEqual([]);
});

it('refuses an unexpected folder before opening the note and protects a note after a folder revision', async () => {
    const f = fixture();
    f.file.path = 'Other/Friday Night.md';
    const read = vi.spyOn(f.app.vault, 'readBinary');
    await expect(f.capture()).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
    const g = fixture(), undo = await (await (await g.capture()).preview(draft(), false)).apply();
    g.state.revision++;
    await expect(undo()).rejects.toThrow();
    expect(g.writes).toHaveLength(1);
});

it.each(['both', 'editor', 'view'])('retains Undo while %s still shows the preimage and restores exact bytes once the pane catches up', async lag => {
    const f = fixture();
    const original = raw.slice(1).replace(/\r\n/gu, '\n');
    const disk = () => f.texts.get(f.file.path)!;
    if (lag !== 'view') f.view.editor.getValue = () => original;
    if (lag !== 'editor') f.view.getViewData = () => original;
    const plan = await (await f.capture()).preview(draft(), false);
    const undo = await plan.apply();
    await expect(undo()).rejects.toMatchObject({retryableUndo: true});
    expect(disk()).toBe(plan.after);
    expect(f.writes).toHaveLength(1);
    f.view.getViewData = f.view.editor.getValue = disk;
    await undo();
    expect(disk()).toBe(raw);
    await expect(undo()).rejects.toThrow(/already/u);
    expect(f.writes).toHaveLength(2);
});

it('retains a working Undo control on the notice and in Recent changes while the editor catches up', async () => {
    const f = fixture();
    f.view.getViewData = f.view.editor.getValue = () => raw;
    f.open();
    await vi.waitFor(() => expect(control('preview')).toBeTruthy());
    change('Jo');
    control('preview').click();
    await vi.waitFor(() => expect(control('update')).toBeTruthy());
    control('update').click();
    await vi.waitFor(() => expect(recentChanges()).toHaveLength(1));
    const noticeUndo = () => document.querySelector<HTMLButtonElement>('.library-toast-action')!;
    noticeUndo().click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Try Undo again'));
    expect(recentChanges()[0]).toMatchObject({stale: false, busy: false});
    expect(f.writes).toHaveLength(1);
    f.view.getViewData = f.view.editor.getValue = () => f.texts.get(f.file.path)!;
    noticeUndo().click();
    await vi.waitFor(() => expect(recentChanges()).toHaveLength(0));
    expect(f.texts.get(f.file.path)).toBe(raw);
});

it.each(['disk', 'editor', 'unload', 'changed back', 'unknown result'])('rechecks %s after an Undo retry and never overwrites a newer edit', async kind => {
    const f = fixture();
    f.view.getViewData = f.view.editor.getValue = () => raw;
    const plan = await (await f.capture()).preview(draft(), false);
    const undo = await plan.apply();
    await expect(undo()).rejects.toMatchObject({retryableUndo: true});
    f.view.getViewData = f.view.editor.getValue = () => f.texts.get(f.file.path)!;
    if (kind === 'disk') f.texts.set(f.file.path, plan.after + 'A later change.');
    if (kind === 'editor') f.view.editor.getValue = () => plan.after + 'Unpublished.';
    if (kind === 'unload') f.plugin.disposed = true;
    if (kind === 'changed back') f.file.stat.mtime++;
    if (kind === 'unknown result') {
        const process = f.raw.vault.process;
        vi.spyOn(f.raw.vault, 'process').mockImplementation(async (file, fn) => {
            await process(file, fn);
            throw Error('Lost Undo reply.');
        });
        await expect(undo()).rejects.toMatchObject({hasPartialWrites: true});
        expect(f.writes).toHaveLength(2);
    } else {
        await expect(undo()).rejects.toThrow();
        expect(f.writes).toHaveLength(1);
    }
    await expect(undo()).rejects.toThrow(/already/u);
    expect(f.texts.get(f.file.path)).toBe(kind === 'unknown result' ? raw : kind === 'disk' ? plan.after + 'A later change.' : plan.after);
});

it.each(['after callback', 'after binary read', 'no frontmatter'])('verifies the saved image through an empty metadata frame %s and keeps exact Undo', async gap => {
    const f = fixture(), plan = await (await f.capture()).preview(draft(), false);
    let empty = false, misses = 0;
    const process = f.raw.vault.process, readBinary = f.app.vault.readBinary;
    Object.assign(f.raw.metadataCache, {getFileCache: () => {
        if (!empty) return {frontmatter: {Type: 'movie'}};
        misses++;
        return gap === 'no frontmatter' ? {} : null;
    }});
    vi.spyOn(f.raw.vault, 'process').mockImplementation(async (file, fn) => {
        const result = await process(file, fn);
        if (gap !== 'after binary read') empty = true;
        return result;
    });
    vi.spyOn(f.app.vault, 'readBinary').mockImplementation(async file => {
        const result = await readBinary(file);
        if (f.writes.length && gap === 'after binary read') empty = true;
        return result;
    });
    const undo = await plan.apply();
    expect(misses).toBeGreaterThan(0);
    expect(f.texts.get(f.file.path)).toBe(plan.after);
    expect(f.writes).toHaveLength(1);
    await expect(undo()).rejects.toMatchObject({retryableUndo: true});
    expect(f.writes).toHaveLength(1);
    empty = false;
    // For the late-read case leave metadata available until the next publication.
    if (gap === 'after binary read') vi.mocked(f.app.vault.readBinary).mockImplementation(readBinary);
    await undo();
    expect(f.texts.get(f.file.path)).toBe(raw);
    expect(f.writes).toHaveLength(2);
    await expect(undo()).rejects.toThrow(/already/u);
});

it.each(['before apply', 'inside callback'])('rejects missing Movie metadata %s before publishing anything', async gap => {
    const f = fixture(), plan = await (await f.capture()).preview(draft(), false);
    const missing = () => Object.assign(f.raw.metadataCache, {getFileCache: () => null});
    if (gap === 'before apply') missing();
    else {
        const process = f.raw.vault.process;
        vi.spyOn(f.raw.vault, 'process').mockImplementation((file, fn) => process(file, text => {
            missing();
            return fn(text);
        }));
    }
    await expect(plan.apply()).rejects.toThrow();
    expect(f.writes).toEqual([]);
    expect(f.texts.get(f.file.path)).toBe(raw);
});

it.each(['role', 'settings', 'active file', 'disk', 'folder'])('an empty metadata frame never hides a conflicting %s after publication', async conflict => {
    const f = fixture(), plan = await (await f.capture()).preview(draft(), false);
    const process = f.raw.vault.process;
    vi.spyOn(f.raw.vault, 'process').mockImplementation(async (file, fn) => {
        const result = await process(file, fn);
        Object.assign(f.raw.metadataCache, {getFileCache: () => conflict === 'role' ? {frontmatter: {Type: 'book'}} : null});
        if (conflict === 'settings') f.config.labels.Queue = 'Soon';
        if (conflict === 'active file') f.setActive(null);
        if (conflict === 'disk') f.texts.set(file.path, result.replace('Queue', 'Later'));
        if (conflict === 'folder') f.state.revision++;
        return result;
    });
    await expect(plan.apply()).rejects.toMatchObject({hasPartialWrites: true});
    await expect(plan.apply()).rejects.toThrow();
    expect(f.writes).toHaveLength(1);
});

it('rechecks a contrary role before Undo even after the sheet closes', async () => {
    const f = fixture(), plan = await (await f.capture()).preview(draft(), false);
    const undo = await plan.apply();
    f.state.live = false;
    Object.assign(f.raw.metadataCache, {getFileCache: () => ({frontmatter: {Type: 'book'}})});
    await expect(undo()).rejects.toThrow();
    expect(f.texts.get(f.file.path)).toBe(plan.after);
    expect(f.writes).toHaveLength(1);
});

it.each(['unchanged', 'later edit'])('keeps Undo during an unrelated pending write and rechecks the movie on retry · %s', async kind => {
    const f = fixture();
    f.open();
    await vi.waitFor(() => expect(control('preview')).toBeTruthy());
    change('Jo');
    control('preview').click();
    await vi.waitFor(() => expect(control('update')).toBeTruthy());
    control('update').click();
    await vi.waitFor(() => expect(recentChanges()).toHaveLength(1));

    const other = f.addFile('Library/Movies/Other.md', 'A');
    other.stat.size = 1;
    const plan = await previewArrangement(f.app, other as unknown as Note, () => 'B', () => true);
    let release!: () => void;
    const hold = new Promise<void>(resolve => {release = resolve;});
    const read = f.app.vault.readBinary;
    vi.spyOn(f.app.vault, 'readBinary').mockImplementationOnce(async file => {
        await hold;
        return read(file);
    });
    const pending = plan.apply();
    const noticeUndo = () => document.querySelector<HTMLButtonElement>('.library-toast-action')!;
    try {
        noticeUndo().click();
        await vi.waitFor(() => expect(recentChanges()[0]?.busy).toBe(false));
        expect(recentChanges()[0]?.stale).toBe(false);
        expect(document.body.textContent).toContain('Try Undo again');
        expect(f.writes).toHaveLength(1);
    } finally {
        release();
        await pending;
    }
    const newer = raw.replace('Sam', 'Bo');
    if (kind === 'later edit') f.texts.set(f.file.path, newer);
    noticeUndo().click();
    if (kind === 'later edit') {
        await vi.waitFor(() => expect(recentChanges()[0]?.stale).toBe(true));
        expect(f.texts.get(f.file.path)).toBe(newer);
        expect(f.writes).toHaveLength(2);
    } else {
        await vi.waitFor(() => expect(recentChanges()).toHaveLength(0));
        expect(f.texts.get(f.file.path)).toBe(raw);
        expect(f.writes).toHaveLength(3);
    }
    expect(f.texts.get(other.path)).toBe('B');
});

it('reads a large movie once per preview and verifies both sides of each write', async () => {
    const before = raw + 'A movie. 🎞️\r\n'.repeat(65536);
    const f = fixture(before);
    const read = vi.spyOn(f.app.vault, 'readBinary');
    const movie = await f.capture();
    expect(read).toHaveBeenCalledTimes(1);
    const first = await movie.preview(draft(), false);
    const latest = await movie.preview(draft('Al'), false);
    expect(read).toHaveBeenCalledTimes(3);
    await expect(first.apply()).rejects.toThrow();
    expect(f.writes).toEqual([]);
    const undo = await latest.apply();
    expect(read).toHaveBeenCalledTimes(5);
    expect(f.texts.get(f.file.path)).toBe(before.replace('Sam', 'Al'));
    await undo();
    expect(read).toHaveBeenCalledTimes(7);
    expect(read.mock.calls.every(([file]) => file === f.app.vault.getFileByPath(f.file.path))).toBe(true);
    expect(f.texts.get(f.file.path)).toBe(before);
});

const titleHeaders = {
    movie: 'Type: movie\nWatched with: Sam # preserve',
    book: 'Type: book',
    game: 'Type: game',
    'tv-show': 'Type: tv\nSeries: true',
    'tv-season': 'Type: tv-season\nShow: "[[Crossing]]"\nSeason: 1',
    'tv-episode': 'Type: tv-episode\nShow: "[[Crossing]]"\nSeason: 1\nEpisode Number: 2',
};
const personal = '## Notes\n\nMy own [text](somewhere.md).  \n';
function titleNote(kind: TitleKind) {
    return '---\n' + titleHeaders[kind] + '\nStatus: Queue\nTitle: Friday Night # keep\n---\n> [!summary]\n> A crossing.\n\n' + personal;
}

function titleFixture(kind: TitleKind, before = titleNote(kind)) {
    const f = fixture(before, kind), model = structuredClone(DEFAULT_SETTINGS), draft = defaultCustomizationDraft();
    const template = (text: string) => {
        if (kind === 'movie') f.config.template = text;
        else {
            draft.profiles[kind].template = text;
            model.mediaCustomization = storedMediaCustomization(draft);
            refreshMediaCustomization(f.app);
        }
    };
    if (kind !== 'movie') bindMediaCustomization(f.app, () => model);
    bindDocumentDefaults(f.app, () => model.documentTemplates, () => model.markdownOnlyNewNotes, () => model.writeMarkdownGrade);
    template('Notebook entry');
    return {...f, model, template};
}

function tvParentFixture(kind: 'tv-season' | 'tv-episode', parents: string) {
    const header = kind === 'tv-episode' ? 'Code: S01E02\n' : '';
    const f = titleFixture(kind, titleNote(kind).replace('Show: "[[Crossing]]"\n', header + parents));
    f.template(kind === 'tv-episode' ? '{{ code }}' : '{{ season }}');
    return f;
}

it.each(['tv-season', 'tv-episode'] as const)('refuses contradictory %s parents in the note even when cached links agree', async kind => {
    for (const parents of [
        'Show: "[[Crossing]]"\nSeries: "[[Different show|Crossing]]"\n',
        'Show: "[[One/Crossing]]"\nSeries: "[[Two/Crossing]]"\n',
        'Show: "[[Crossing]]"\nSeries: ["[[Crossing]]", "[[Different show]]"]\n',
    ]) {
        const f = tvParentFixture(kind, parents);
        Object.assign(f.raw.metadataCache, {getFileCache: () => ({frontmatter: splitMediaFrontmatter(titleNote(kind)).fm})});
        await expect(f.capture()).rejects.toThrow(/note type and folder/u);
        expect(f.writes).toEqual([]);
        expect(f.texts.get(f.file.path)).toBe(f.before);
    }
});

it.each(['tv-season', 'tv-episode'] as const)('checks the resolved %s basename again before applying approved writing', async kind => {
    const f = tvParentFixture(kind, 'Show: "[[Library/TV/Crossing.md|Series]]"\nSeries: "[[Crossing]]"\n');
    f.addFile('Library/TV/Crossing.md', '');
    const plan = await (await f.capture()).preview(new Map(), 'insert');
    expect(plan.writing?.after).toBe(kind === 'tv-episode' ? 'S01E02' : '1');
    const other = f.addFile('Other/Crossing.md', '');
    Object.assign(f.raw.metadataCache, {getFirstLinkpathDest: () => other});
    await expect(plan.apply()).rejects.toThrow();
    expect(f.writes).toEqual([]);
    expect(f.texts.get(f.file.path)).toBe(f.before);
});

for (const kind of ['tv-season', 'tv-episode'] as const) {
    it.each(['before Save', 'inside Save', 'before Undo', 'inside Undo'])('checks actual ' + kind + ' links with incomplete cached parents %s', async phase => {
        const f = tvParentFixture(kind, 'Show: "[[Library/TV/Crossing]]"\nSeries: "[[Crossing]]"\n');
        f.addFile('Library/TV/Crossing.md', '');
        const cached = splitMediaFrontmatter(titleNote(kind)).fm;
        Object.assign(f.raw.metadataCache, {getFileCache: () => ({frontmatter: cached})});
        const plan = await (await f.capture()).preview(new Map(), 'insert');
        const undo = phase.endsWith('Undo') ? await plan.apply() : undefined;
        const other = f.addFile('Other/Crossing.md', '');
        const redirect = () => Object.assign(f.raw.metadataCache, {getFirstLinkpathDest: () => other});
        if (phase.startsWith('before')) redirect();
        else {
            const process = f.raw.vault.process;
            vi.spyOn(f.raw.vault, 'process').mockImplementation((file, fn) => process(file, text => {
                redirect();
                return fn(text);
            }));
        }
        await expect(undo ? undo() : plan.apply()).rejects.toThrow();
        expect(f.writes).toHaveLength(undo ? 1 : 0);
        expect(f.texts.get(f.file.path)).toBe(undo ? plan.after : f.before);
    });
}

it.each(['', 'Series: "[[Crossing]]"\n', 'Show: "[[Crossing]]"\nSeries: false\n',
    'Show: "[[Crossing|Label]]"\nSeries: ["[[Crossing.md]]"]\n'])('keeps valid episode parents %j editable without a guide', async parents => {
    const f = tvParentFixture('tv-episode', parents);
    const plan = await (await f.capture()).preview(new Map(), 'insert');
    expect(plan.writing?.after).toBe('S01E02');
    const undo = await plan.apply();
    await undo();
    expect(f.texts.get(f.file.path)).toBe(f.before);
});

it.each(Object.keys(titleHeaders) as TitleKind[])('adds and refreshes %s writing separately with exact guarded Undo', async kind => {
    const f = titleFixture(kind), movie = await f.capture();
    expect(movie.choice).toBe('insert');
    await expect(movie.preview(new Map(), true)).rejects.toThrow(/writing/u);
    const insert = await movie.preview(new Map(), 'insert');
    expect(insert.writing).toEqual({before: '', after: 'Notebook entry'});
    expect(insert.after).toContain(personal);
    expect(insert.after.slice(0, insert.after.indexOf('> [!summary]'))).toBe(f.before.slice(0, f.before.indexOf('> [!summary]')));
    expect(f.writes).toEqual([]);
    const undoInsert = await insert.apply();
    expect(f.texts.get(f.file.path)).toBe(insert.after);
    await undoInsert();
    expect(f.texts.get(f.file.path)).toBe(f.before);
    const g = titleFixture(kind, insert.after);
    g.template('Updated entry');
    const next = await g.capture();
    expect(next.choice).toBe('refresh');
    await expect(next.preview(new Map(), 'insert')).rejects.toThrow();
    const refresh = await next.preview(new Map(), true);
    expect(refresh.writing).toEqual({before: 'Notebook entry', after: 'Updated entry'});
    const undoRefresh = await refresh.apply();
    expect(readTitleWriting(kind, g.texts.get(g.file.path)!, g.file.path)).toBe('Updated entry');
    expect(g.texts.get(g.file.path)).toContain(personal);
    await undoRefresh();
    expect(g.texts.get(g.file.path)).toBe(insert.after);
});

it.each(['template', 'layout', 'grade', 'plain', 'role', 'folder', 'buffer'])('rejects stale %s before adding writing to a Book', async conflict => {
    const f = titleFixture('book'), plan = await (await f.capture()).preview(new Map(), 'insert');
    if (conflict === 'template') f.template('Replacement');
    if (conflict === 'layout') f.model.documentTemplates = {book: {version: 1, revision: 1, body: 'Other'}};
    if (conflict === 'grade') f.model.writeMarkdownGrade = !f.model.writeMarkdownGrade;
    if (conflict === 'plain') f.model.markdownOnlyNewNotes = !f.model.markdownOnlyNewNotes;
    if (conflict === 'role') Object.assign(f.raw.metadataCache, {getFileCache: () => ({frontmatter: {Type: 'movie'}})});
    if (conflict === 'folder') f.state.revision++;
    if (conflict === 'buffer') f.view.editor.getValue = () => f.before + 'My new draft';
    await expect(plan.apply()).rejects.toThrow();
    expect(f.writes).toEqual([]);
    expect(f.texts.get(f.file.path)).toBe(f.before);
});

it('requires an explicit Add writing selection, then shows full Markdown and restores the Book from the notice', async () => {
    const f = titleFixture('book');
    f.open();
    await vi.waitFor(() => expect(control('preview')?.disabled).toBe(true));
    expect(document.body.textContent).toContain(f.file.path);
    expect(control('writing').querySelector('[aria-checked="true"]')?.textContent).toBe('Keep as is');
    expect(control('writing').querySelector('[data-fd-value="refresh"]')).toBeNull();
    control('writing').querySelector<HTMLButtonElement>('[data-fd-value="insert"]')!.click();
    control('preview').click();
    await vi.waitFor(() => expect(control('update')).toBeTruthy());
    expect(f.writes).toEqual([]);
    expect(document.querySelector('.library-movie-update-path')?.textContent).toBe('Book · ' + f.file.path);
    const comparison = document.querySelectorAll('pre');
    expect(comparison[0].textContent).toBe(f.before);
    expect(comparison[1].textContent).toContain('Notebook entry');
    control('update').click();
    await vi.waitFor(() => expect(recentChanges()).toHaveLength(1));
    expect(f.texts.get(f.file.path)).toBe(comparison[1].textContent);
    document.querySelector<HTMLButtonElement>('.library-toast-action')!.click();
    await vi.waitFor(() => expect(recentChanges()).toHaveLength(0));
    expect(f.texts.get(f.file.path)).toBe(f.before);
});

it.each(['damaged marker', 'ambiguous position'])('keeps a Book read-only in the dialog for %s', async problem => {
    const before = titleNote('book').replace('> [!summary]\n> A crossing.', problem === 'damaged marker'
        ? '<!-- library-movie-writing:damaged -->' : 'My introduction without a heading.');
    const f = titleFixture('book', before);
    f.open();
    await vi.waitFor(() => expect(control('close')).toBeTruthy());
    expect(document.activeElement).toBe(control('close'));
    expect(document.body.textContent).toContain('Keep as is');
    expect(control('writing')).toBeNull();
    expect(control('preview')).toBeNull();
    expect(control('update')).toBeNull();
    control('close').click();
    expect(f.writes).toEqual([]);
    expect(f.texts.get(f.file.path)).toBe(before);
});

it('adds Movie writing using the reviewed personal field edit without changing the source until Update note', async () => {
    const f = fixture(titleNote('movie'));
    f.open();
    await vi.waitFor(() => expect(control('preview')?.disabled).toBe(true));
    change('Jo');
    control('writing').querySelector<HTMLButtonElement>('[data-fd-value="insert"]')!.click();
    control('preview').click();
    await vi.waitFor(() => expect(control('update')).toBeTruthy());
    const after = document.querySelectorAll('pre')[1].textContent!;
    expect(after).toContain('Watched with: Jo # preserve');
    expect(readMovieWriting(after)).toBe('Seen with Jo');
    expect(f.writes).toEqual([]);
    control('back').click();
    expect(control('writing').querySelector('[aria-checked="true"]')?.textContent).toBe('Add writing');
    expect(control('property-watched_with').value).toBe('Jo');
    control('cancel').click();
    control('discard').click();
    expect(f.texts.get(f.file.path)).toBe(f.before);
});

it.each(['\n', '\r\n'])('adds only the missing delimiter newline before writing on a YAML-only Book · %j', async nl => {
    const before = ['---', 'Type: book', 'Title: Reading # keep', '---'].join(nl);
    const f = titleFixture('book', before);
    const plan = await (await f.capture()).preview(new Map(), 'insert');
    expect(plan.after.startsWith(before + nl)).toBe(true);
    expect(readTitleWriting('book', plan.after, f.file.path)).toBe('Notebook entry');
    const undo = await plan.apply();
    await undo();
    expect(f.texts.get(f.file.path)).toBe(before);
});
