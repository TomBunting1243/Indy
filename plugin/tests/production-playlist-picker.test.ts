import {afterEach, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom, type TFile} from './obsidian-mock';
import {MobileFuzzySuggestModal} from '../src/mobile-sheet';
import {pickPlaylist, pickPlaylists} from '../src/production-playlists';

// Supply the host's suggestion hook. Only exact substrings are needed for these queries.
vi.mock('obsidian', async original => {
    const host = await original<typeof import('./obsidian-mock')>();
    class FuzzySuggestModal extends host.FuzzySuggestModal<TFile> {
        getSuggestions(query: string) {
            return this.getItems().filter(item => item.basename.includes(query)).map(item => ({item}));
        }
    }
    return {...host, FuzzySuggestModal};
});

installObsidianDom();
afterEach(() => vi.restoreAllMocks());

function fixture() {
    const {app, raw, addFile, writes} = createMockApp();
    const metadata = new Map<string, object>();
    const note = (path: string, fm: object = {}) => {
        addFile(path, '');
        metadata.set(path, fm);
        return app.vault.getFileByPath(path)!;
    };
    raw.metadataCache.getFileCache = file => ({frontmatter: metadata.get(file.path) ?? {}});
    const root = 'Library/Movies/Playlists/';
    const playlist = () => note(root + 'Weekend.md', {Type: 'Playlist'});
    const member = (name: string) => note('Library/Movies/' + name + '.md', {Playlists: ['[[' + root + 'Weekend]]']});
    const list = vi.spyOn(app.vault, 'getMarkdownFiles');
    const pick = vi.fn();
    const opened = vi.spyOn(MobileFuzzySuggestModal.prototype, 'open').mockImplementation(() => {});
    const modal = () => opened.mock.contexts[0] as MobileFuzzySuggestModal<unknown>;
    const show = (query: string) => {
        const matches = modal().getSuggestions(query);
        return matches.length ? matches.map(match => match.item) : modal().emptyStateText;
    };
    return {app, note, playlist, member, list, pick, opened, show, writes};
}

it.each(['none', 'one', 'many'] as const)('keeps the real playlist empty state through typing and clearing for %s', kind => {
    const h = fixture();
    if (kind !== 'none') h.playlist();
    const first = h.member('First');
    if (kind === 'many') pickPlaylists(h.app, [first, h.member('Second')], 'movie', '2 movies', h.pick);
    else pickPlaylist(h.app, first, 'movie', h.pick);
    const message = kind === 'none' ? 'No playlists available for this collection.'
        : kind === 'one' ? 'Every available playlist already includes this title.'
        : 'Every available playlist already includes these titles.';
    for (const query of ['', 'Missing', '']) expect(h.show(query)).toBe(message);
    expect(h.list).toHaveBeenCalledOnce();
    expect(h.pick).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it.each([false, true])('restores an eligible playlist after a search miss (partially filled batch %s)', batch => {
    const h = fixture(), weekend = h.playlist(), title = h.note('Library/Movies/Other.md');
    if (batch) pickPlaylists(h.app, [h.member('First'), title], 'movie', '2 movies', h.pick);
    else pickPlaylist(h.app, title, 'movie', h.pick);
    expect(h.show('')).toEqual([weekend]);
    expect(h.show('Missing')).toBe('No matching playlists.');
    expect(h.show('')).toEqual([weekend]);
    expect(h.list).toHaveBeenCalledOnce();
    expect(h.pick).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it('retains New playlist on a miss and goes straight to creation when all playlists already include the title', async () => {
    const h = fixture(), create = vi.fn();
    h.playlist();
    pickPlaylist(h.app, h.note('Library/Movies/Other.md'), 'movie', h.pick, undefined, undefined, create);
    expect(h.show('Friday')).toEqual([{newPlaylist: true, suggestedName: 'Friday'}]);
    expect(create).not.toHaveBeenCalled();
    pickPlaylist(h.app, h.member('First'), 'movie', h.pick, undefined, undefined, create);
    await Promise.resolve();
    expect(create).toHaveBeenCalledOnce();
    expect(h.opened).toHaveBeenCalledOnce();
    expect(h.writes).toEqual([]);
});
