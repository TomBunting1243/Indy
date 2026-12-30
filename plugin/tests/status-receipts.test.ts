import {expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {bindMediaCustomization, defaultCustomizationDraft, storedMediaCustomization} from '../src/media-customization';
import {DEFAULT_SETTINGS} from '../src/settings';
import {startReading} from '../src/book-catchup-sheet';
import {BookProductionBridge} from '../src/production-bridge-book';
import {TvProductionBridge} from '../src/production-bridge-tv';
import {TvFinishModal, type TvFinishOptions} from '../src/tv-sheets';
import {ProductionEdits} from '../src/production-edits';
import {openStalledSheet} from '../src/stalled-sheet';
import * as sheets from '../src/one-at-a-time';

installObsidianDom();
function fixture(custom: boolean) {
    const h = createMockApp(), settings = structuredClone(DEFAULT_SETTINGS), draft = defaultCustomizationDraft();
    if (custom) {
        draft.profiles.book.labels.Reading = 'Open now';
        draft.profiles.book.labels.Completed = 'Last page';
        draft.profiles['tv-show'].labels.Completed = 'Final credits';
        draft.profiles.game.labels.Backlog = 'Rainy day';
    }
    settings.mediaCustomization = storedMediaCustomization(draft);
    const dispose = bindMediaCustomization(h.app, () => settings);
    const file = h.addFile('Library/Example.md', '---\nTitle: Example\n---\n') as unknown as TFile;
    const frontmatter = {Title: 'Example', Status: 'Queue'};
    const season = h.addFile('Library/Example (Season 1).md', '') as unknown as TFile;
    h.raw.metadataCache.getFileCache = target => ({frontmatter: target.path === season.path ? {...frontmatter, Rating: 'A'} : frontmatter});
    const row = {file, title: 'Example', frontmatter, year: ''};
    const editWithReview = vi.fn(async (_target: TFile, _patch: unknown, _review: string, _label: string) => undefined);
    return {app: h.app, file, season, row, dispose, edits: {editWithReview}};
}

it.each([false, true])('status receipt for Home and Book completion preserves canonical writes and grade (%s)', async custom => {
    const {app, row, file, dispose, edits} = fixture(custom);
    const edit = vi.spyOn(ProductionEdits.prototype, 'edit').mockResolvedValue(async () => {});
    try {
        await startReading(app, row);
        expect.soft(edit.mock.calls[0][2]).toBe('Example → ' + (custom ? 'Open now' : 'Reading'));
        expect(edit.mock.calls[0][1]).toMatchObject({Status: 'Reading'});
        const bridge = new BookProductionBridge({app, edits, kindOf: () => 'book',
            finishSheet: async () => ({date: '2026-01-02', grade: 'A-', favorite: false})} as never);
        await bridge.actions({} as never, file).setStatus(file, 'Completed');
        expect(edits.editWithReview.mock.calls[0][1]).toMatchObject({Status: 'Completed', Rating: 'A-'});
        expect(edits.editWithReview.mock.calls[0][3]).toBe('Example → ' + (custom ? 'Last page' : 'Finished') + ' · A−');
    } finally {edit.mockRestore(); dispose();}
});

it.each(['tv-show', 'tv-season'])('status receipt for %s keeps grade punctuation and the saved value', async kind => {
    const {app, file, season, dispose, edits} = fixture(true);
    const bridge = new TvProductionBridge({app, edits, kindOf: () => kind, seasonsOf: () => [season]} as never);
    let form!: TvFinishOptions;
    const open = vi.spyOn(TvFinishModal.prototype, 'open').mockImplementation(function(this: TvFinishModal) {
        form = (this as unknown as {options: TvFinishOptions}).options;
    });
    try {
        const result = bridge.actions({} as never, file).setStatus(file, 'Completed');
        await form.save({date: '2026-01-02', grade: 'B-', review: ''});
        form.saved?.();
        await result;
        expect(edits.editWithReview.mock.calls[0][1]).toMatchObject({Status: 'Completed', Rating: 'B-'});
        expect(edits.editWithReview.mock.calls[0][3]).toBe('Example → Final credits · B−' + (kind === 'tv-show' ? ' · 1 season' : ''));
    } finally {open.mockRestore(); dispose();}
});

it('status receipt in Waiting on you keeps Backlog as the action destination', async () => {
    const {app, row, file, dispose} = fixture(true);
    const body = document.createElement('div'), commit = vi.fn(), shelve = vi.fn().mockResolvedValue(undefined);
    const open = vi.spyOn(sheets, 'openOneAtATime').mockImplementation((_app, spec) => {
        spec.render(spec.items[0], body, {commit, footer: vi.fn()} as never);
    });
    try {
        openStalledSheet(app, [{medium: 'game', row}], {shelve} as never);
        body.querySelectorAll('button')[1].click();
        await commit.mock.calls[0][1][0]();
        expect(shelve).toHaveBeenCalledWith(file, 'Backlog', undefined);
        expect(commit.mock.calls[0][0]).toBe('Example → Rainy day');
    } finally {open.mockRestore(); dispose();}
});
