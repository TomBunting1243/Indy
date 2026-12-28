import {afterEach, describe, expect, it, vi} from 'vitest';
import {LibraryIndex, type Frontmatter} from '../src/lens-index';
import {resolveMediaFolders} from '../src/media-folders';
import {createMockApp, TFile, TFolder} from './obsidian-mock';

const body = (name: string) => '## Credits\n### Cast\n**Hero**: ' + name;
const show = {Type: 'tv', Series: true};
const indexes: LibraryIndex[] = [];
afterEach(() => { for (const index of indexes.splice(0)) index.dispose(); });

function fixture() {
    const h = createMockApp();
    const metadata = new Map<TFile, {frontmatter: Frontmatter; headings?: {level: number; heading: string}[]}>();
    Object.assign(h.raw.metadataCache, {on: h.raw.vault.on, offref: h.raw.vault.offref,
        getFileCache: (file: TFile) => metadata.get(file)});
    Object.assign(h.raw.vault, {configDir: '.obsidian', getFolderByPath: (path: string) => h.files.get(path) ?? null});
    for (const path of ['Shows', 'Movies', 'Elsewhere']) h.files.set(path, new TFolder(path));
    function add(path: string, text = body('Original'), frontmatter: Frontmatter = show, headings?: string[]) {
        const file = h.addFile(path, text);
        file.parent!.children.push(file);
        metadata.set(file, {frontmatter, headings: headings?.map(heading => ({level: 2, heading}))});
        return file;
    }
    const read = vi.spyOn(h.raw.vault, 'cachedRead');
    const index = new LibraryIndex(h.app, {autoStart: false, selectedOnly: true});
    indexes.push(index);
    const select = (tv: string) => index.setMediaScopes(resolveMediaFolders(h.app.vault, {version: 1, paths: {tv, movie: 'Movies'}}));
    select('Shows');
    const settled = (medium: 'tv' | 'movie' = 'tv') => vi.waitFor(() => expect(index.isSearchCreditsPending(medium)).toBe(false));
    async function block() {
        let finish!: (text: string) => void;
        read.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
        index.ensureSearchCredits('tv');
        await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
        expect(index.isSearchCreditsPending('tv')).toBe(true);
        return () => finish(body('Stale'));
    }
    return {...h, select, add, index, read, settled, block, metadata};
}

describe('on-demand scoped credit search', () => {
    it('checks scope again after loading the deferred scan', async () => {
        const h = fixture();
        h.add('Shows/First.md');
        const next = h.add('Elsewhere/New.md');
        await h.index.start();
        h.index.ensureSearchCredits('tv');
        expect(h.index.isSearchCreditsPending('tv')).toBe(true);
        h.select('Elsewhere');
        h.index.ensureSearchCredits('tv');
        await h.settled();
        expect(h.read).toHaveBeenCalledExactlyOnceWith(next);
    });

    it('settles a failed deferred import without starting a retry loop', async () => {
        const h = fixture();
        h.add('Shows/First.md');
        await h.index.start();
        const load = vi.fn(() => { throw new Error('Could not load'); });
        vi.doMock('../src/search-credit-body', load);
        try {
            const revision = h.index.searchCreditsRevision;
            h.index.ensureSearchCredits('tv');
            await h.settled();
            expect(h.index.searchCreditsRevision).toBeGreaterThan(revision);
            h.index.ensureSearchCredits('tv');
            expect(h.index.isSearchCreditsPending('tv')).toBe(false);
            expect(load).toHaveBeenCalledTimes(1);
            expect(h.read).not.toHaveBeenCalled();
        } finally { vi.doUnmock('../src/search-credit-body'); }
    });

    it('keeps startup and row reads idle, shares one job, and reuses unaffected entries', async () => {
        const h = fixture();
        const file = h.add('Shows/First.md');
        h.add('Shows/Second.md', body('Second'), show, ['Credits']);
        h.add('Shows/Other.md', '', show, ['Review']);
        h.add('Shows/Huge.md').stat.size = 3 * 1024 * 1024;
        h.add('Shows/Season.md', '', {...show, Season: 1});
        h.add('Elsewhere/Outside.md');
        await h.index.start();
        expect(h.index.rows('tv')).toHaveLength(4);
        const current = h.index.watchRowList('tv');
        h.index.ensureSearchCredits('book');
        expect(h.read).not.toHaveBeenCalled();
        const finish = await h.block();
        h.index.ensureSearchCredits('tv');
        expect(h.read).toHaveBeenCalledTimes(1);
        finish();
        await h.settled();
        expect(current()).toBe(false);
        expect(h.read).toHaveBeenCalledTimes(2);
        const rows = h.index.rows('tv');
        expect(rows[0].frontmatter).toEqual(show);
        rows[0].bodyCredits![0].name = 'Changed copy';
        expect(h.index.rows('tv')[0].bodyCredits![0].name).toBe('Stale');
        const revision = h.index.searchCreditsRevision;
        h.index.ensureSearchCredits('tv');
        expect(h.index.searchCreditsRevision).toBe(revision);
        expect(h.read).toHaveBeenCalledTimes(2);
        h.texts.set(file.path, body('Updated'));
        h.emit('modify', file);
        expect(h.index.isSearchCreditsPending('tv')).toBe(true);
        expect(h.index.rows('tv')[0].bodyCredits).toBeUndefined();
        h.index.ensureSearchCredits('tv');
        await h.settled();
        expect(h.read).toHaveBeenCalledTimes(3);
        expect(h.index.rows('tv').slice(0, 2).map(row => row.bodyCredits?.[0].name)).toEqual(['Updated', 'Second']);
        expect(h.writes).toEqual([]);
    });

    it('only reads schema-one movies with a full ten-name property', async () => {
        const h = fixture();
        const Starring = Array.from({length: 10}, (_, n) => 'Actor ' + n);
        const fm = {Type: 'movie', 'Movie Schema Version': 1, Starring};
        const text = '## Credits\n### Cast\n' + [...Starring, 'Extra'].map(name => '- ' + name).join('\n');
        h.add('Movies/Full.md', text, fm);
        h.add('Movies/Short.md', text, {...fm, Starring: Starring.slice(1)});
        h.add('Movies/Legacy.md', text, {...fm, 'Movie Schema Version': 0});
        h.add('Movies/Other.md', text, fm, ['Review']);
        h.add('Shows/Test.md');
        await h.index.start();
        h.index.ensureSearchCredits('movie');
        await h.settled('movie');
        expect(h.read).toHaveBeenCalledTimes(1);
        expect(h.index.rows('movie')[0].bodyCredits).toEqual([{role: 'Starring', name: 'Extra'}]);
    });

    it.each(['modify', 'replace', 'delete', 'move', 'scope', 'dispose'])('rejects a blocked result after %s', async action => {
        const h = fixture();
        const path = 'Shows/One.md', file = h.add(path);
        h.add('Elsewhere/Two.md', body('New'));
        await h.index.start();
        const finish = await h.block();
        if (action === 'modify') {
            h.texts.set(path, body('New'));
            h.emit('modify', file);
        } else if (action === 'replace') {
            h.emit('create', h.add(path, body('New')));
            h.emit('delete', file);
        } else if (action === 'delete') {
            h.files.delete(path);
            h.emit('delete', file);
        } else if (action === 'move') {
            h.files.delete(path);
            file.path = 'Elsewhere/One.md';
            h.files.set(file.path, file);
            h.emit('rename', file, path);
        } else if (action === 'scope') h.select('Elsewhere');
        else h.index.dispose();
        const before = h.index.searchCreditsRevision;
        h.index.ensureSearchCredits('tv');
        finish();
        await h.settled();
        if (action === 'dispose') {
            expect(h.index.searchCreditsRevision).toBe(before);
            expect(h.read).toHaveBeenCalledTimes(1);
        } else if (action === 'move' || action === 'delete') expect(h.index.rows('tv')).toEqual([]);
        else {
            expect(h.index.rows('tv')[0].bodyCredits).toEqual([{role: 'Starring', name: 'New'}]);
            expect(h.read).toHaveBeenCalledTimes(2);
        }
    });

    it('rejects a note reclassified by the metadata cache before its changed event', async () => {
        const h = fixture();
        const file = h.add('Shows/First.md');
        await h.index.start();
        const finish = await h.block();
        h.metadata.set(file, {frontmatter: {...show, Season: 1}});
        finish();
        await h.settled();
        expect(h.index.rows('tv')[0].bodyCredits).toBeUndefined();
    });

    it('settles failed and excluded reads once without retrying on each query', async () => {
        const h = fixture();
        const file = h.add('Shows/Fail.md');
        h.add('Shows/Excluded.md', '---\nType: article\n---\n' + body('Secret'));
        const startup = new Promise<void>(resolve => h.index.on('changed', () => resolve()));
        await h.index.start();
        await startup;
        const changed = vi.fn();
        h.index.on('changed', changed);
        h.read.mockRejectedValueOnce(new Error('Unreadable'));
        const revision = h.index.searchCreditsRevision;
        h.index.ensureSearchCredits('tv');
        await h.settled();
        await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
        expect(changed).toHaveBeenCalledWith([file.path, 'Shows/Excluded.md']);
        expect(h.index.searchCreditsRevision).toBeGreaterThan(revision);
        expect(h.index.rows('tv').every(row => !row.bodyCredits)).toBe(true);
        h.index.ensureSearchCredits('tv');
        expect(h.read).toHaveBeenCalledTimes(2);
        expect(h.index.isSearchCreditsPending('tv')).toBe(false);
    });
});
