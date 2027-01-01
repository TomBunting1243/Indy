import {expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';

it.each(['finish', 'finish date', 'review', 'dismiss review', 'replace review', 'TV update', 'book update'])('retains %s command ownership while the shared sheet first loads', async action => {
    vi.resetModules();
    let pending = false, opened = 0, release!: () => void;
    const ready = new Promise<void>(resolve => {release = resolve;});
    vi.doMock('../src/tv-sheets', async () => {
        pending = true;
        await ready;
        class Sheet {open() {opened++;}}
        return {TvFinishModal: Sheet, TvReviewSheet: Sheet, TvUpdateSheet: Sheet};
    });
    try {
        const {createMockApp, installObsidianDom} = await import('./obsidian-mock');
        const {ProductionEdits} = await import('../src/production-edits');
        const {TvProductionBridge} = await import('../src/production-bridge-tv');
        const {BookProductionBridge} = await import('../src/production-bridge-book');
        const {splitMediaFrontmatter} = await import('../src/media-frontmatter');
        const {tvFinishDates} = await import('../src/tv-finish-dates');
        installObsidianDom();
        const h = createMockApp(), aired = '2019-01-01';
        const original = `---\nType: tv\nSeries: true\nTitle: Example\ntmdb_id: 5\nStatus: Watching\nFirst Aired: "${aired}"\n---\n`;
        const show = h.addFile('Library/TV/Example/Example.md', original) as unknown as TFile;
        const season = h.addFile('Library/TV/Example/Example (Season 1)/Example (Season 1).md', '---\nType: tv-season\nSeason: 1\nTitle: Example Season 1\n---\n') as unknown as TFile;
        const book = h.addFile('Library/Books/Story.md', '---\nType: book\nTitle: Story\nOpen Library Key: /works/OL1W\n---\n') as unknown as TFile;
        h.raw.metadataCache.getFileCache = file => ({frontmatter: splitMediaFrontmatter(h.texts.get(file.path)!).fm});
        const edits = new ProductionEdits(h.app);
        const tv = new TvProductionBridge({app: h.app, edits, guidePlan: vi.fn(), showProgress: vi.fn(),
            showOf: () => show, seasonOfEpisode: () => season, seasonsOf: () => [season], seasonNumber: () => 1,
            episodesOf: vi.fn(), isAired: () => true, kindOf: file => file === show ? 'tv-show' : 'tv-season'});
        const books = new BookProductionBridge({app: h.app, edits, kindOf: () => 'book',
            openLibrary: {details: vi.fn(), search: vi.fn(), isbn: vi.fn(), document: vi.fn()}, progressSheet: vi.fn(), finishSheet: vi.fn()});
        const actions = tv.actions({} as never);
        let current = true;
        const episodePath = 'Library/TV/Example/Example (Season 1)/Example - S01E01 - One.md';
        const episode = {n: 1, title: 'One', aired: '2026-01-01', note: action === 'replace review'
            ? h.addFile(episodePath, '---\nType: tv-episode\n---\n') as unknown as TFile : null};
        const request = action === 'TV update' ? actions.tv('update-series', show)
            : action === 'book update' ? books.actions({} as never).updateInfo!(book)
            : action.endsWith('review') ? tv.reviewEpisode(season, episode, undefined, () => current)
            : actions.setStatus(show, 'Completed');
        const result = Promise.resolve(request).then(value => ({value}), error => ({error}));
        await vi.waitFor(() => expect(pending).toBe(true));
        expect(opened).toBe(0);
        if (action === 'finish date') {
            expect(tvFinishDates(h.app, '2026-12-31', 'tv-show', splitMediaFrontmatter(original).fm).releaseDate).toBe(aired);
            h.texts.set(show.path, original.replace(aired, '2019-02-01'));
        } else if (action === 'dismiss review') current = false;
        else if (action === 'replace review') episode.note = h.addFile(episodePath, '---\nType: tv-episode\n---\nReplacement.') as unknown as TFile;
        else ProductionEdits.dispose(h.app);
        release();
        const actual = await result;
        if (action === 'dismiss review') expect(actual).toEqual({value: undefined});
        else expect(actual).toMatchObject({error: expect.objectContaining({message: expect.stringMatching(
            action === 'book update' ? /Book changed/u : action.endsWith('review') ? /TV episode changed/u
                : action === 'finish' ? /TV note moved or was replaced/u : /TV note changed/u)})});
        expect(opened).toBe(0);
        expect(h.writes).toEqual([]);
    } finally {
        release();
        vi.doUnmock('../src/tv-sheets');
    }
});
