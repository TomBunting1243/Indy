import {afterEach, expect, it, vi} from 'vitest';
import type {TFile as VaultFile} from 'obsidian';
import {mountConnections, PINNED} from '../src/connections-core';
import * as connections from '../src/chunks/connections';
import * as modules from '../src/module-loader';
import {LibraryIndex, type Frontmatter} from '../src/lens-index';
import {resolveMediaFolders} from '../src/media-folders';
import {createMockApp, installObsidianDom, TFile, TFolder} from './obsidian-mock';

installObsidianDom();
const cleanup: Array<() => void> = [];
afterEach(() => {
    cleanup.splice(0).reverse().forEach(dispose => dispose());
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

function fixture() {
    const h = createMockApp(), fields = new Map<TFile, Frontmatter>();
    for (const path of ['Library', 'Library/Movies', 'Library/Books', 'Other']) {
        const folder = new TFolder(path);
        h.files.set(path, folder);
        (path.includes('/') ? h.files.get('Library') as TFolder : h.root).children.push(folder);
    }
    Object.assign(h.raw.vault, {configDir: '.obsidian', getFolderByPath: (path: string) => h.files.get(path) ?? null});
    Object.assign(h.raw.metadataCache, {on: h.raw.vault.on, offref: h.raw.vault.offref,
        getFileCache: (file: TFile) => ({frontmatter: fields.get(file) ?? {}})});
    function note(path: string, fm: Frontmatter) {
        const file = h.addFile(path, '');
        file.parent?.children.push(file);
        fields.set(file, fm);
        return file as unknown as VaultFile;
    }
    const movie = note('Library/Movies/One.md', {Type: 'movie', Year: 1998, [PINNED]: ['[[Library/Books/Two]]']});
    const peer = note('Library/Movies/Three.md', {Type: 'movie', Year: 1998});
    const book = note('Library/Books/Two.md', {Type: 'book'});
    note('Other/Four.md', {Type: 'book'});
    const idle: Array<() => void> = [];
    vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run));
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('IntersectionObserver', class {
        constructor(private notify: (entries: {isIntersecting: boolean}[]) => void) {}
        observe() {this.notify([{isIntersecting: true}]);}
        disconnect() {}
    });
    vi.spyOn(modules, 'loadChunk').mockResolvedValue(connections);
    const index = new LibraryIndex(h.app, {selectedOnly: true, autoStart: false});
    cleanup.push(() => index.dispose());
    index.setMediaScopes(resolveMediaFolders(h.app.vault, undefined));
    const host = document.body.createDiv(), disposers: Array<() => void> = [];
    const close = () => disposers.splice(0).forEach(dispose => dispose());
    cleanup.push(close);
    const mount = () => mountConnections(host, movie, {app: h.app, index, kindOf: () => 'movie',
        cover: () => '', isMobile: () => false, edits: {} as never, search: () => null, productionActions: () => null},
    {register: dispose => disposers.push(dispose)});
    const paths = () => [...host.querySelectorAll<HTMLElement>('.library-company-cover')].map(tile => tile.dataset.path);
    return {h, index, idle, mount, close, paths, peer, book};
}

it('shows scoped matches and pins before the idle book search and retires revoked pins', async () => {
    const f = fixture();
    const rows = vi.spyOn(f.index, 'rows');
    f.mount();
    await Promise.resolve();
    expect(rows).not.toHaveBeenCalled();
    await f.index.start();
    expect(f.idle).toHaveLength(1);
    await vi.waitFor(() => expect(f.paths()).toEqual([f.book.path, f.peer.path]));
    f.index.setMediaScopes(resolveMediaFolders(f.h.app.vault, {version: 1, paths: {movie: 'Library/Movies', book: 'Other'}}));
    await vi.waitFor(() => expect(f.paths()).toEqual([f.peer.path]));
    f.idle.shift()!();
    await f.index.whenSearchReady();
    expect(f.paths()).toEqual([f.peer.path]);
    f.index.setMediaScopes(resolveMediaFolders(f.h.app.vault, {version: 1, paths: {book: 'Other'}}));
    await vi.waitFor(() => expect(f.paths()).toEqual([]));
    expect(f.h.writes).toEqual([]);
});

it('does not paint a closed shelf when the media index becomes ready', async () => {
    const f = fixture();
    f.mount();
    await Promise.resolve();
    f.close();
    await f.index.start();
    f.idle.shift()!();
    await f.index.whenSearchReady();
    expect(f.paths()).toEqual([]);
});
