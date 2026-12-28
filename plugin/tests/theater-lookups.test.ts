import {afterEach, expect, it, vi} from 'vitest';
import type {Component, TFile} from 'obsidian';
import {createMockApp, installObsidianDom, TFolder} from './obsidian-mock';
import {ProductionEdits} from '../src/production-edits';
import {mountTheaterHeader} from '../src/theater';
import {rememberVerifiedTheater} from '../src/theater-model';

afterEach(() => document.body.replaceChildren());

function fixture(links: string[]) {
    installObsidianDom();
    const h = createMockApp(), folder = 'Cinema/Features';
    h.files.set(folder, new TFolder(folder));
    const theater = h.addFile('Places/Vista.md', '') as unknown as TFile;
    const movies = links.map((_, i) => h.addFile(folder + '/Film ' + i + '.md', '---\nType: Movie\n---\n'));
    const readMediaFolders = () => ({revision: 1, selection: {version: 1 as const, paths: {movie: folder}}});
    Object.assign(h.app.vault, {configDir: '.obsidian', getFolderByPath: (path: string) => h.files.get(path)});
    const resolve = vi.fn((_target: string, _source: string): TFile | null => theater);
    Object.assign(h.app.metadataCache, {
        getFirstLinkpathDest: resolve,
        getFileCache(file: TFile) {
            if (file === theater) return {frontmatter: {Type: 'Movie Theater'}};
            const index = movies.findIndex(movie => movie.path === file.path);
            return index < 0 ? null : {frontmatter: {Type: 'Movie', 'Date Completed': '2020-10-22', Theater: [links[index]]}};
        },
    });
    ProductionEdits.beginSession(h.app, {scopedBooks: true, readMediaFolders});
    const root = document.body.createDiv();
    const mount = () => mountTheaterHeader(root, theater, {} as Component, {app: h.app, readMediaFolders, logWatch: vi.fn()});
    return {...h, root, mount, movies, resolve, scans: vi.spyOn(h.app.vault, 'getMarkdownFiles')};
}

it('shares bare candidates but resolves each original target from its own movie', async () => {
    const h = fixture(['[[Vista|West]]', '[[Vista.md]]', '[[Vista]]', 'Vista']);
    h.resolve.mockImplementationOnce(() => null);
    await h.mount();
    expect(h.resolve.mock.calls).toEqual(['Vista', 'Vista.md', 'Vista'].map((target, i) => [target, h.movies[i].path]));
    expect(h.root.textContent).toContain('2 visits · 2 films');
    expect(h.scans).toHaveBeenCalledTimes(2); // Movie inventory and one bare name.
});

it('checks all matching pending venues on every occurrence, even after ambiguity', async () => {
    const h = fixture(['[[Vista]]', '[[Vista]]', '[[Places/Vista]]']);
    const duplicate = h.addFile('Other/Vista.md', '') as unknown as TFile;
    rememberVerifiedTheater(duplicate);
    const cache = h.app.metadataCache.getFileCache;
    const other = h.addFile('Unrelated/Vista.md', '') as unknown as TFile;
    const checks: string[] = [];
    vi.spyOn(h.app.metadataCache, 'getFileCache').mockImplementation(file => {
        if (file === duplicate || file === other) checks.push(file.path);
        if (file === duplicate && checks.length === 3) duplicate.stat.mtime++;
        return cache(file);
    });
    await h.mount();
    expect(checks).toEqual([duplicate.path, other.path, duplicate.path, other.path]);
    expect(h.resolve.mock.calls.map(([, source]) => source)).toEqual([h.movies[1].path, h.movies[2].path]);
    expect(h.root.textContent).toContain('2 visits · 2 films');
});

it('takes candidates after movie reads and forgets them before a warm remount', async () => {
    const h = fixture(['[[Vista]]', '[[Vista]]']);
    const read = vi.spyOn(h.app.vault, 'cachedRead');
    const pending = h.mount();
    const duplicate = h.addFile('Other/Vista.md', '') as unknown as TFile;
    rememberVerifiedTheater(duplicate);
    await pending;
    expect(h.root.textContent).toContain('No watches logged here');
    h.files.delete(duplicate.path);
    await h.mount();
    expect(h.root.textContent).toContain('2 visits · 2 films');
    expect(read).toHaveBeenCalledTimes(2);
});

it('retries a failed movie read and shares misses without treating them as valid links', async () => {
    const h = fixture(['[[Missing]]', '[[Missing]]', '[[Places/Vista]]']);
    vi.spyOn(h.app.vault, 'cachedRead').mockRejectedValueOnce(Error('Offline'));
    await h.mount();
    expect(h.root.textContent).toContain('Watches could not be read');
    h.scans.mockClear();
    await h.mount();
    expect(h.scans).toHaveBeenCalledTimes(2);
    expect(h.resolve).toHaveBeenCalledExactlyOnceWith('Places/Vista', h.movies[2].path);
    expect(h.root.textContent).toContain('1 visit · 1 film');
});
