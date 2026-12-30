import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom, TFile, TFolder} from './obsidian-mock';
import type {TFile as ObsidianFile} from 'obsidian';
import {chooseArt, patchArt, saveArt, saveCurrentPoster} from '../src/art-chooser';
import {MobileModal} from '../src/mobile-sheet';
import {ProductionEdits} from '../src/production-edits';
import type {ArtSources} from '../src/art-chooser';
import type {ArtOption} from '../src/art-model';
const toast = vi.hoisted(() => ({undo: undefined as (() => Promise<void>) | undefined}));
vi.mock('../src/undo-toast', () => ({undoToast: (_label: string, undo: () => Promise<void>) => {toast.undo = undo;}}));
const ART_FOLDER = 'Library/Movies/Artwork';
const option: ArtOption = {id: 'one', thumb: 'https://image.tmdb.org/t/p/w342/fixture.jpg', full: 'https://image.tmdb.org/t/p/w342/fixture.jpg', group: ''};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII='), char => char.charCodeAt(0)).buffer;
const sources: ArtSources = {load: async () => [option], fetch: async () => png.slice(0)};
const decode = vi.fn<() => Promise<void>>(), createObjectURL = vi.fn(() => 'blob:art-test'), revokeObjectURL = vi.fn();
const OriginalURL = URL;
beforeEach(() => {
    decode.mockReset().mockResolvedValue(); createObjectURL.mockClear(); revokeObjectURL.mockClear(); toast.undo = undefined;
    vi.stubGlobal('URL', class extends OriginalURL {static createObjectURL = createObjectURL; static revokeObjectURL = revokeObjectURL;});
    vi.stubGlobal('Image', class {src = ''; naturalWidth = 1; naturalHeight = 1; decode = decode;});
});
afterEach(() => vi.unstubAllGlobals());
function fixture() {
    const f = createMockApp(), before = '---\nTitle: "Sample"\nCover: old.jpg\nposter_url: source.jpg\n---\nNotes\n';
    f.files.set('Library/Movies', new TFolder('Library/Movies'));
    const file = f.addFile('Library/Movies/Sample (1995).md', before) as unknown as ObsidianFile;
    const made: TFile[] = [], binary = new Map<TFile, ArrayBuffer>();
    const trashFile = vi.fn(async (image: TFile) => {f.files.delete(image.path); binary.delete(image);});
    const readBinary = vi.fn(async (image: TFile) => {const bytes = binary.get(image); if (!bytes) throw new Error('unreadable'); return bytes.slice(0);});
    const createBinary = vi.fn(async (path: string, bytes: ArrayBuffer) => {const image = f.addFile(path, 'binary'); binary.set(image, bytes.slice(0)); made.push(image); return image;});
    Object.assign(f.app.vault, {getFolderByPath: (path: string) => f.files.get(path) ?? null, createBinary, readBinary});
    Object.assign(f.app.fileManager, {trashFile});
    return {...f, file, before, made, binary, trashFile, readBinary, createBinary, edits: new ProductionEdits(f.app, () => {})};
}

describe('art write and rollback', () => {
    it('preserves unrelated YAML and prose exactly, and permits only a single image under the owning folder', () => {
        const before = '---\r\nTitle: "Sample" # keep\r\nCover: old.jpg\r\nposter_url: "https://example.com/source.jpg"\r\ncustom: [one, two]\r\n---\r\nTom’s prose.\r\n';
        const {file} = fixture();
        const after = patchArt(before, {display_cover: `${ART_FOLDER}/Sample - poster 1.jpg`}, file);
        expect(after).toContain('Title: "Sample" # keep\r\nCover: old.jpg\r\nposter_url: "https://example.com/source.jpg"\r\ncustom: [one, two]\r\n');
        expect(after.endsWith('---\r\nTom’s prose.\r\n')).toBe(true);
        for (const patch of [{display_cover: 'Other/Artwork/a.jpg'}, {display_cover: 'remote.jpg'}, {display_cover: `${ART_FOLDER}/a.jpg`, Status: 'Completed'}, {display_cover: `${ART_FOLDER}/a.jpg`, Banner: undefined}, {display_cover: `${ART_FOLDER}/../a.jpg`}]) expect(() => patchArt(before, patch, file)).toThrow();
    });
    it('writes through ProductionEdits, then Undo restores exact bytes and trashes only the new file', async () => {
        const f = fixture();
        await saveArt(f.app, f.file, 'poster', option, sources, f.edits);
        expect(f.made).toHaveLength(1); expect(f.texts.get(f.file.path)).toContain(`display_cover: ${ART_FOLDER}/Sample (1995) - poster 1.jpg`);
        expect(f.texts.get(f.file.path)).toContain('poster_url: source.jpg');
        expect(decode).toHaveBeenCalledOnce(); expect(revokeObjectURL).toHaveBeenCalledWith('blob:art-test');
        await toast.undo!();
        expect(f.texts.get(f.file.path)).toBe(f.before); expect(f.trashFile).toHaveBeenCalledWith(f.made[0]);
    });
    it('returns one complete Undo without publishing a chooser action when the shell owns history', async () => {
        const f = fixture();
        const undo = await saveArt(f.app, f.file, 'poster', option, sources, f.edits, {returnUndo: true});
        expect(toast.undo).toBeUndefined(); expect(undo).toBeTypeOf('function');
        expect(f.texts.get(f.file.path)).toContain('display_cover:');
        await undo();
        expect(f.texts.get(f.file.path)).toBe(f.before); expect(f.trashFile).toHaveBeenCalledExactlyOnceWith(f.made[0]);
    });
    it('the shell-owned Undo also preserves art changed after saving', async () => {
        const f = fixture(), undo = await saveArt(f.app, f.file, 'poster', option, sources, f.edits, {returnUndo: true});
        const changed = png.slice(0); new Uint8Array(changed)[changed.byteLength - 1] ^= 1; f.binary.set(f.made[0], changed);
        await expect(undo()).rejects.toMatchObject({hasPartialWrites: true, uncertainPaths: [f.file.path, f.made[0].path]});
        expect(f.texts.get(f.file.path)).toBe(f.before); expect(f.trashFile).not.toHaveBeenCalled(); expect(toast.undo).toBeUndefined();
    });
    it.each(['edited', 'renamed', 'renamed and original path reused', 'replaced', 'unreadable', 'renamed during read', 'edited during read'])('Undo preserves artwork that is %s and still restores the note exactly', async change => {
        const f = fixture(); await saveArt(f.app, f.file, 'poster', option, sources, f.edits);
        const image = f.made[0], path = image.path;
        const rename = () => {f.files.delete(path); image.path = `${ART_FOLDER}/Kept.jpg`; f.files.set(image.path, image);};
        if (change === 'edited') {const changed = png.slice(0); new Uint8Array(changed)[png.byteLength - 1] ^= 1; f.binary.set(image, changed);}
        if (change === 'renamed') rename();
        if (change === 'renamed and original path reused') {rename(); f.files.set(path, new TFile(path));}
        if (change === 'replaced') f.files.set(path, new TFile(path));
        if (change === 'unreadable') f.readBinary.mockRejectedValueOnce(new Error('read failed'));
        if (change === 'renamed during read') f.readBinary.mockImplementationOnce(async () => {rename(); return png.slice(0);});
        if (change === 'edited during read') f.readBinary.mockImplementationOnce(async () => {image.stat.mtime++; return png.slice(0);});
        await expect(toast.undo!()).rejects.toMatchObject({hasPartialWrites: true, uncertainPaths: [f.file.path, path]});
        expect(f.texts.get(f.file.path)).toBe(f.before); expect(f.trashFile).not.toHaveBeenCalled();
        expect(f.files.has(change.includes('renamed') ? image.path : path)).toBe(true);
    });
    it('rejects an empty download before decoding or writing and removes its new empty folder', async () => {
        const f = fixture();
        await expect(saveArt(f.app, f.file, 'poster', option, {...sources, fetch: async () => new ArrayBuffer(0)}, f.edits)).rejects.toThrow('empty art download');
        expect(decode).not.toHaveBeenCalled(); expect(f.createBinary).not.toHaveBeenCalled();
        expect(f.texts.get(f.file.path)).toBe(f.before); expect(f.files.has(ART_FOLDER)).toBe(false);
    });
    it.each(['<html>error</html>', '{"error":"unavailable"}', '\u00ff\u00d8\u00ff'])('rejects undecodable content without a file or note edit: %s', async body => {
        const f = fixture(); decode.mockRejectedValueOnce(new Error('image decode failed'));
        await expect(saveArt(f.app, f.file, 'poster', option, {...sources, fetch: async () => Uint8Array.from(body, c => c.charCodeAt(0)).buffer}, f.edits)).rejects.toThrow('image decode failed');
        expect(f.createBinary).not.toHaveBeenCalled(); expect(revokeObjectURL).toHaveBeenCalledOnce();
        expect(f.texts.get(f.file.path)).toBe(f.before); expect(f.files.has(ART_FOLDER)).toBe(false);
    });
    it('rejects a decoded response without image dimensions', async () => {
        const f = fixture(); vi.stubGlobal('Image', class {src = ''; naturalWidth = 0; naturalHeight = 0; decode = decode;});
        await expect(saveArt(f.app, f.file, 'poster', option, sources, f.edits)).rejects.toThrow('invalid art download');
        expect(f.createBinary).not.toHaveBeenCalled(); expect(f.texts.get(f.file.path)).toBe(f.before);
    });
    it('a failed download or note edit leaves the original bytes and no new image', async () => {
        const f = fixture();
        vi.spyOn(f.raw.vault, 'process').mockRejectedValueOnce(new Error('disk full'));
        await expect(saveArt(f.app, f.file, 'poster', option, sources, f.edits)).rejects.toThrow('disk full');
        expect(f.texts.get(f.file.path)).toBe(f.before); expect(f.trashFile).toHaveBeenCalledWith(f.made[0]);
        expect([...f.files.keys()].some(p => p.startsWith(ART_FOLDER))).toBe(false);
        await expect(saveArt(f.app, f.file, 'poster', option, {...sources, fetch: async () => {throw new Error('offline');}}, f.edits)).rejects.toThrow('offline');
        expect(f.made).toHaveLength(1); expect(f.texts.get(f.file.path)).toBe(f.before);
    });
});

it('checks a prepared note again after download before creating an image', async () => {
    const f = fixture();
    let active = true;
    const replace = vi.fn<() => Promise<() => Promise<void>>>();
    await expect(saveArt(f.app, f.file, 'poster', option, {
        ...sources, fetch: async () => {active = false; return png.slice(0);},
    }, f.edits, {prepared: {before: f.before, check: () => {if (!active) throw Error('Book scope changed');}, replace}}))
        .rejects.toThrow('Book scope changed');
    expect(f.createBinary).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(f.files.has(ART_FOLDER)).toBe(false);
    expect(f.texts.get(f.file.path)).toBe(f.before);
});

it('keeps the image for inspection when a prepared note save is unconfirmed', async () => {
    const f = fixture();
    const replace = vi.fn(async () => {throw Object.assign(Error('Check the note'), {hasPartialWrites: true});});
    await expect(saveArt(f.app, f.file, 'poster', option, sources, f.edits, {
        prepared: {before: f.before, check: () => {}, replace},
    })).rejects.toThrow('Reopen the note before saving again');
    expect(replace).toHaveBeenCalledOnce();
    expect(f.trashFile).not.toHaveBeenCalled();
    expect(f.files.has(f.made[0].path)).toBe(true);
    expect(toast.undo).toBeUndefined();
});

it.each(['valid', 'conflict', 'unresolved', 'unsupported'] as const)('uses Poster only as a validated final fallback: %s', async scenario => {
    installObsidianDom();
    const f = fixture(), other = option.full.replace('fixture', 'other');
    const poster = scenario === 'unsupported' ? option.full.replace('.jpg', '.png') : option.full.replace('w342', 'original');
    const higher = scenario === 'conflict' ? 'poster_url: ' + other : scenario === 'unresolved' ? 'Cover: missing.jpg' : '';
    const before = `---\nTitle: Sample\nPoster: ${poster}\n${higher}\n---\nNotes.\n`;
    f.texts.set(f.file.path, before);
    const modal = document.body.createDiv();
    modal.addClasses = names => modal.classList.add(...names);
    const open = vi.spyOn(MobileModal.prototype, 'open').mockImplementation(function (this: MobileModal) {
        Object.assign(this, {modalEl: modal, contentEl: modal.createDiv(), setTitle: () => {}, close: () => this.onClose()});
        this.onOpen();
    });
    try {
        const load = async () => [option, {...option, id: 'other', full: other, thumb: other}];
        const choice = chooseArt(f.app, f.file, 'movie', 'poster', {...sources, load}, f.edits);
        await vi.waitFor(() => expect(modal.querySelector('button[data-id]')).toBeTruthy());
        const preview = modal.querySelector<HTMLImageElement>('.library-art-current img');
        expect(preview?.src).toBe(scenario === 'valid' ? option.thumb : scenario === 'conflict' ? other : undefined);
        expect(modal.querySelector('.library-art-heading[role=status]')?.textContent)
            .toBe(scenario === 'unresolved' ? 'Current poster preview unavailable.' : undefined);
        expect([...modal.querySelectorAll<HTMLButtonElement>('button[data-id]')].map(tile => tile.dataset.id))
            .toEqual(scenario === 'valid' ? ['other'] : scenario === 'conflict' ? ['one'] : ['one', 'other']);
        expect(modal.querySelector<HTMLButtonElement>('.library-art-download')!.hidden).toBe(scenario !== 'valid');
        modal.querySelector<HTMLButtonElement>('.modal-button-container button:not(.mod-cta)')!.click();
        await expect(choice).resolves.toBe(false);
        expect(f.texts.get(f.file.path)).toBe(before);
        expect(f.createBinary).not.toHaveBeenCalled();
    } finally {open.mockRestore(); modal.remove();}
});

it.each(['poster', 'banner', 'missing', 'absent'] as const)('isolates an unavailable current preview: %s', async scenario => {
    installObsidianDom();
    const f = fixture(), role = scenario === 'banner' ? 'banner' : 'poster';
    const saved = scenario === 'absent' ? '' : scenario === 'missing' ? 'Cover: missing.jpg'
        : (role === 'poster' ? 'Cover: ' : 'Banner: ') + option.full.replace('fixture', 'current');
    f.texts.set(f.file.path, `---\nTitle: Sample\n${saved}\n---\nNotes.\n`);
    const modal = document.body.createDiv();
    modal.addClasses = names => modal.classList.add(...names);
    const open = vi.spyOn(MobileModal.prototype, 'open').mockImplementation(function (this: MobileModal) {
        Object.assign(this, {modalEl: modal, contentEl: modal.createDiv(), setTitle: () => {}, close: () => this.onClose()});
        this.onOpen();
    });
    try {
        const choice = chooseArt(f.app, f.file, 'movie', role, {...sources, load: async () => role === 'banner' ? [] : [option]}, f.edits);
        await vi.waitFor(() => expect(modal.querySelector('button[data-id], .library-shots-empty')).toBeTruthy());
        const pick = modal.querySelector<HTMLButtonElement>('button[data-id]');
        if (pick) {
            pick.querySelector('img')!.dispatchEvent(new Event('load'));
            pick.click();
        }
        const current = modal.querySelector('.library-art-current img');
        if (scenario === 'poster' || scenario === 'banner') current!.dispatchEvent(new Event('error'));
        else expect(current).toBeNull();
        const statuses = modal.querySelectorAll('.library-art-heading[role=status][aria-live=polite]');
        expect(statuses).toHaveLength(scenario === 'absent' ? 0 : 1);
        if (scenario !== 'absent') expect(statuses[0].textContent).toBe(`Current ${role} preview unavailable.`);
        expect(modal.querySelector('.library-art-current')).toBeNull();
        expect(modal.querySelectorAll('.library-art-grid')).toHaveLength(pick ? 1 : 0);
        expect(modal.querySelector('.library-art-error')?.textContent).toBe('');
        expect(modal.querySelector<HTMLButtonElement>('.library-art-download')!.hidden).toBe(scenario !== 'poster');
        if (pick) {
            expect(pick.getAttribute('aria-pressed')).toBe('true');
            expect(modal.querySelector<HTMLButtonElement>('.mod-cta')!.disabled).toBe(false);
        } else expect(modal.querySelector('.library-shots-empty')?.textContent).toBe('No other banners found');
        const dismiss = modal.querySelector<HTMLButtonElement>('.modal-button-container button:not(.mod-cta)')!;
        expect(dismiss.textContent).toBe(pick ? 'Cancel' : 'Close');
        dismiss.click();
        await expect(choice).resolves.toBe(false);
        expect(f.createBinary).not.toHaveBeenCalled();
    } finally {open.mockRestore(); modal.remove();}
});

it('keeps recovery instructions visible when an uncertain art choice is followed by a tile click', async () => {
    installObsidianDom();
    const f = fixture(), before = f.before.replace('old.jpg', option.full.replace('fixture', 'current'));
    f.texts.set(f.file.path, before);
    const modal = document.body.createDiv();
    modal.addClasses = names => modal.classList.add(...names);
    const open = vi.spyOn(MobileModal.prototype, 'open').mockImplementation(function (this: MobileModal) {
        Object.assign(this, {modalEl: modal, contentEl: modal.createDiv(), setTitle: () => {}, close: () => this.onClose()});
        this.onOpen();
    });
    try {
        const choice = chooseArt(f.app, f.file, 'movie', 'poster', {
            ...sources, load: async () => [option, {...option, id: 'two'}],
        }, f.edits, {returnUndo: true, prepared: {
            before,
            check: () => {},
            replace: async () => {throw Object.assign(Error('Unknown publication'), {hasPartialWrites: true});},
        }});
        await vi.waitFor(() => expect(modal.querySelectorAll('[data-id]')).toHaveLength(2));
        const buttons = [...modal.querySelectorAll<HTMLButtonElement>('button[data-id]')];
        buttons[0].querySelector('img')!.dispatchEvent(new Event('load'));
        buttons[0].click();
        const save = modal.querySelector<HTMLButtonElement>('button.mod-cta')!;
        const error = modal.querySelector<HTMLElement>('.library-art-error')!;
        const reveal = vi.fn();
        error.scrollIntoView = reveal;
        expect(error.getAttribute('role')).toBe('alert');
        save.click();
        await vi.waitFor(() => expect(error.textContent).toContain(f.file.path));
        expect(reveal).toHaveBeenCalledOnce();
        const current = modal.querySelector('.library-art-current img')!;
        current.dispatchEvent(new Event('error'));
        expect(modal.querySelector('.library-art-current img')).toBe(current);
        expect(modal.querySelector('.library-art-heading')?.textContent).toBe('Current');
        expect(modal.querySelector<HTMLElement>('.library-art-body')!.hidden).toBe(true);
        expect(modal.querySelector('.library-art-close')?.textContent).toBe('Close');
        buttons[1].querySelector('img')!.dispatchEvent(new Event('load'));
        expect(buttons[1].disabled).toBe(true);
        expect(save.hidden).toBe(true);
        buttons[1].dispatchEvent(new MouseEvent('click', {bubbles: true}));
        expect(error.textContent).toContain(f.made[0].path);
        expect(save.disabled).toBe(true);
        modal.querySelector<HTMLButtonElement>('.modal-button-container button:not(.mod-cta)')!.click();
        await expect(choice).resolves.toBeNull();
    } finally {open.mockRestore(); modal.remove();}
});

const tinyJpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AIAAh//Z';
it('keeps the partial-save warning and Close alone when current poster alternatives arrive late', async () => {
    installObsidianDom();
    const f = fixture(), before = '---\nTitle: Sample\ntmdb_id: 123\nCover: ' + option.full + '\n---\nNotes.\n';
    f.texts.set(f.file.path, before);
    Object.assign(f.app.metadataCache, {getFileCache: () => ({frontmatter: {tmdb_id: 123}})});
    const replace = vi.spyOn(f.edits, 'replace').mockRejectedValueOnce(Object.assign(Error('Unconfirmed write'), {hasPartialWrites: true}));
    const modal = document.body.createDiv();
    modal.addClasses = names => modal.classList.add(...names);
    const open = vi.spyOn(MobileModal.prototype, 'open').mockImplementation(function (this: MobileModal) {
        Object.assign(this, {modalEl: modal, contentEl: modal.createDiv(), setTitle: () => {}, close: () => this.onClose()});
        this.onOpen();
    });
    let settle!: (items: ArtOption[]) => void;
    const load = vi.fn(() => new Promise<ArtOption[]>(resolve => {settle = resolve;}));
    const get = vi.fn(async () => new Response(Uint8Array.from(atob(tinyJpeg), c => c.charCodeAt(0))));
    const previous = Object.getOwnPropertyDescriptor(window, 'fetch');
    Object.defineProperty(window, 'fetch', {value: get, configurable: true});
    try {
        const choice = chooseArt(f.app, f.file, 'movie', 'poster', {...sources, load}, f.edits, {returnUndo: true});
        await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
        expect(modal.querySelectorAll('.is-placeholder')).toHaveLength(8);
        const download = modal.querySelector<HTMLButtonElement>('.library-art-download')!;
        expect(download.hidden || download.disabled).toBe(false);
        download.click();
        const alert = modal.querySelector<HTMLElement>('[role=alert]')!;
        await vi.waitFor(() => expect(alert.textContent).toContain(f.file.path));
        expect(replace).toHaveBeenCalledOnce();
        expect(alert.textContent).toContain(f.made[0].path);
        const warning = alert.textContent;
        const checkRecovery = () => {
            expect(modal.querySelector('[role=alert]')?.textContent).toBe(warning);
            expect(modal.querySelector('.library-art-body')?.childElementCount).toBe(0);
            expect(modal.querySelector('.library-document-path:not([hidden])')).toBeNull();
            expect([...modal.querySelectorAll('button:not([hidden])')].map(b => b.textContent)).toEqual(['Close']);
        };
        checkRecovery();
        settle([{...option, id: 'late', full: option.full.replace('fixture', 'late'), thumb: option.thumb.replace('fixture', 'late')}]);
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        checkRecovery();
        modal.querySelector<HTMLButtonElement>('.library-art-close')!.click();
        await expect(choice).resolves.toBeNull();
        expect(get).toHaveBeenCalledOnce();
        expect(f.trashFile).not.toHaveBeenCalled();
        expect(f.texts.get(f.file.path)).toBe(before);
    } finally {
        if (previous) Object.defineProperty(window, 'fetch', previous); else Reflect.deleteProperty(window, 'fetch');
        open.mockRestore(); modal.remove();
    }
});

it.each(['success', 'offline', 'stale', 'local'] as const)('uses the current poster action with unavailable alternatives: %s', async outcome => {
    installObsidianDom();
    const f = fixture(), before = '---\nTitle: "Sample" # keep\ntmdb_id: 123\nCover: '+ (outcome === 'local' ? 'Artwork/custom.jpg' : option.full) +'\n---\nAuthored prose.\n';
    f.texts.set(f.file.path, before);
    Object.assign(f.app.metadataCache, {getFileCache: () => ({frontmatter: {tmdb_id: 123}})});
    const modal = document.body.createDiv();
    modal.addClasses = names => modal.classList.add(...names);
    const open = vi.spyOn(MobileModal.prototype, 'open').mockImplementation(function (this: MobileModal) {
        Object.assign(this, {modalEl: modal, contentEl: modal.createDiv(), setTitle: () => {}, close: () => this.onClose()});
        this.onOpen();
    });
    const get = vi.fn<typeof fetch>(async () => {
        if (outcome === 'offline') throw Error('offline');
        if (outcome === 'stale') f.texts.set(f.file.path, before + 'Changed.');
        return new Response(Uint8Array.from(atob(tinyJpeg), char => char.charCodeAt(0)));
    });
    const prev = Object.getOwnPropertyDescriptor(window, 'fetch');
    Object.defineProperty(window, 'fetch', {value: get, configurable: true});
    try {
        const choice = chooseArt(f.app, f.file, 'movie', 'poster', {...sources, load: async () => {throw Error('offline');}}, f.edits, {returnUndo: true});
        await vi.waitFor(() => expect(modal.querySelector('.library-shots-empty')?.textContent).toContain('Couldn’t load posters'));
        const button = modal.querySelector<HTMLButtonElement>('.library-art-download')!;
        expect(f.createBinary).not.toHaveBeenCalled(); expect(get).not.toHaveBeenCalled();
        expect(button.hidden).toBe(outcome === 'local');
        button.click();
        if (outcome === 'success') {
            const undo = await choice; expect(typeof undo).toBe('function');
            expect(get).toHaveBeenCalledOnce(); expect(f.made).toHaveLength(1);
            expect(f.texts.get(f.file.path)).toContain('display_cover: Library/Movies/Artwork/Sample (1995) - poster 1.jpg');
            expect(f.texts.get(f.file.path)).toContain('Cover: ' + option.full);
            expect(f.texts.get(f.file.path)).toContain('Authored prose.');
            expect(f.binary.get(f.made[0])?.byteLength).toBe(atob(tinyJpeg).length);
            await undo!(); expect(f.texts.get(f.file.path)).toBe(before); expect(f.trashFile).toHaveBeenCalledWith(f.made[0]);
        } else {
            if (outcome !== 'local') await vi.waitFor(() => expect(modal.querySelector('.library-art-error')?.textContent).toBeTruthy());
            expect(f.createBinary).not.toHaveBeenCalled(); expect(f.texts.get(f.file.path)).toBe(outcome === 'stale' ? before+'Changed.' : before);
            if (outcome === 'local') expect(get).not.toHaveBeenCalled();
            expect(modal.querySelector<HTMLElement>('.library-art-body')!.hidden).toBe(outcome === 'stale');
            expect(modal.querySelector('.modal-button-container button:not(.mod-cta)')!.textContent).toBe(outcome === 'stale' ? 'Close' : 'Cancel');
            if (outcome === 'offline') expect(button.disabled || button.hidden).toBe(false);
            modal.querySelector<HTMLButtonElement>('.modal-button-container button:not(.mod-cta)')!.click();
            await expect(choice).resolves.toBeNull();
        }
    } finally {
        if (prev) Object.defineProperty(window, 'fetch', prev); else Reflect.deleteProperty(window, 'fetch');
        open.mockRestore(); modal.remove();
    }
});


it.each(['Library', 'Indy'])('shows the current brand for credential feedback from %s', async brand => {
    installObsidianDom();
    const f = fixture(), before = '---\nTitle: Sample\ntmdb_id: 123\n---\nAuthored prose.\n';
    f.texts.set(f.file.path, before);
    Object.assign(f.app.metadataCache, {getFileCache: () => ({frontmatter: {tmdb_id: 123}})});
    const modal = document.body.createDiv();
    modal.addClasses = names => modal.classList.add(...names);
    const open = vi.spyOn(MobileModal.prototype, 'open').mockImplementation(function (this: MobileModal) {
        Object.assign(this, {modalEl: modal, contentEl: modal.createDiv(), setTitle: () => {}, close: () => this.onClose()});
        this.onOpen();
    });
    try {
        const choice = chooseArt(f.app, f.file, 'movie', 'poster', {...sources, load: async () => {throw Error(`TMDB isn’t set up in ${brand}’s settings`);}}, f.edits, {returnUndo: true});
        await vi.waitFor(() => expect(modal.querySelector('.library-shots-empty')?.textContent).toBe('TMDB isn’t set up in Indy’s settings'));
        expect(f.createBinary).not.toHaveBeenCalled();
        expect(f.texts.get(f.file.path)).toBe(before);
        modal.querySelector<HTMLButtonElement>('.modal-button-container button:not(.mod-cta)')!.click();
        await expect(choice).resolves.toBeNull();
    } finally {open.mockRestore(); modal.remove();}
});

it('binds an explicit poster action to the originally offered URL before requesting bytes', async () => {
    const f = fixture(), before = '---\nTitle: Sample\nCover: ' + option.full + '\n---\nA note.\n';
    f.texts.set(f.file.path, before);
    const get = vi.fn<typeof fetch>(), replace = vi.fn<() => Promise<() => Promise<void>>>();
    const offer = {expectedUrl: option.full.replace('fixture', 'previous'), prepared: {before, check: () => {}, replace}, returnUndo: true};
    await expect(saveCurrentPoster(f.app, f.file, 'movie', sources, f.edits, offer, get)).rejects.toThrow(f.file.path);
    expect(get).not.toHaveBeenCalled(); expect(replace).not.toHaveBeenCalled(); expect(f.createBinary).not.toHaveBeenCalled();
    expect(f.texts.get(f.file.path)).toBe(before);
});

it('refuses a scoped action if its original folder is deselected during the download', async () => {
    const f = fixture(), before = '---\nTitle: Sample\nCover: ' + option.full + '\n---\nA note.\n';
    f.texts.set(f.file.path, before);
    let current = true;
    const get = vi.fn<typeof fetch>(async () => {
        current = false;
        return new Response(Uint8Array.from(atob(tinyJpeg), c => c.charCodeAt(0)));
    }), replace = vi.fn<() => Promise<() => Promise<void>>>();
    const offer = {expectedUrl: option.full, prepared: {before, check: () => {if (!current) throw Error('Folder changed');}, replace}, returnUndo: true};
    await expect(saveCurrentPoster(f.app, f.file, 'movie', sources, f.edits, offer, get)).rejects.toThrow();
    expect(get).toHaveBeenCalledOnce(); expect(replace).not.toHaveBeenCalled(); expect(f.createBinary).not.toHaveBeenCalled();
    expect(f.texts.get(f.file.path)).toBe(before);
});
