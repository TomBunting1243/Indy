import {readFileSync} from 'node:fs';
import type {TFile} from 'obsidian';
import {describe, expect, it} from 'vitest';
import {parseLibraryProtocol} from '../src/library-protocol';
import {withItemsOrder} from '../src/playlist-model';
import movieClasses from '../vendor/add-media/MovieGeneratorClasses.js';
import scripts from '../vendor/add-media/index.js';
import {bundledAddScripts, scopedTvAddLens as bundledScopedTv} from '../src/bundled-add-media';
import {load} from './playlist-add-script-fixture';
import movieAddLens from '../vendor/add-media/movieAddLens.js';
import gameAddLens from '../vendor/add-media/gameAddLens.js';
import bookAddLens from '../vendor/add-media/bookAddLens.js';
import scopedTvAddLens from '../vendor/add-media/scopedTvAddLens.js';
import mediaModalUIV2 from '../vendor/add-media/mediaModalUIV2.js';
import bookSearchProvider from '../vendor/add-media/bookSearchProvider.js';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {attachQuickDates} from '../src/quick-dates';
import {finishIdentity} from '../src/finish-identity';
import {scrollLibraryElement} from '../src/motion-runtime';

describe('standalone playlist links', () => {
    it('still opens quick links in previously generated playlist rows', () => {
        const path = 'My Movies/東京 Café ++ #1 & 80% = %23 #2.md';
        const encoded = 'My%20Movies/東京%20Café%20%2B%2B%20%231%20%26%2080%25%20%3D%20%2523%20%232.md';
        expect(parseLibraryProtocol('obsidian://jack-library?do=quick&file=' + encoded, 'Alternate'))
            .toEqual({action: 'quick', path, prepareOnly: true});
    });
    it.each(['movie', 'series', 'game'])('refreshes %s links without altering personal writing or adding commands', mediaKind => {
        const title = 'Café + 東京 #2';
        const file = {path: 'Custom/' + mediaKind + '/' + title + '.md', basename: title} as TFile;
        const original = withItemsOrder('## Personal\nKeep me\n', [{path: 'Old.md', basename: 'Old'} as TFile]);
        const body = withItemsOrder(original, [file]);
        expect(body).not.toMatch(/templater-obsidian|note-toolbar|quickadd|vault=|\[\[Old/u);
        expect(body).toContain('## Personal\nKeep me\n');
        expect(body).toContain('[[Custom/' + mediaKind + '/' + title + '|' + title + ']]');
        const url = mediaKind === 'game' ? 'obsidian://jack-library?do=search&q=' + encodeURIComponent(title)
            : 'obsidian://jack-library?do=add&url=https://www.themoviedb.org/' + (mediaKind === 'series' ? 'tv' : 'movie') + '/321';
        expect(parseLibraryProtocol(url)).toMatchObject(mediaKind === 'game'
            ? {action: 'search', query: title}
            : {action: 'add', link: {medium: mediaKind === 'series' ? 'tv' : 'movie', id: '321'}});
    });
    it('keeps the selected viewing source and literal place without guessing from its name', async () => {
        const file = {path: 'Movies/Film.md'};
        const tp = {user: {MovieReviewUtils: () => ({}), MovieLibraryUtils: () => ({
            replaceExistingMovie: (_file: unknown, payload: unknown) => payload,
        })}, obsidian: {Modal: class {}}};
        const {writeExisting} = movieClasses({}, tp);
        for (const [viewingMode, place] of [
            ['Plex', 'Plex'], ['Plex', 'Example Streaming Service'], ['Plex', '[[Example Streaming Service]]'],
            ['Plex', '[[Private/Example Streaming Service|Plex]]'], ['Theater', 'Cinema Streaming Service'],
            ['Theater', '[[Cinema|Cinema]]'], ['Streaming', 'Netflix'],
        ]) {
            const finish = {viewingMode, theater: [place]};
            expect(await writeExisting({file}, 'Completed', finish, {playlistLinks: []}, {scopedExisting: {file}}, false))
                .toMatchObject(finish);
        }
    });
    it('preserves the original mutable script registry and direct default identity through the bundle and test loaders', () => {
        expect(scripts).toBe(bundledAddScripts);
        expect(Object.keys(scripts).sort()).toEqual([
            'JackPicker', 'MovieGeneratorClasses', 'MovieLibraryUtils', 'MovieReviewUtils', 'MovieTheaterUtils',
            'MovieUtils', 'bookAddLens', 'bookHelpers', 'bookIdentity', 'bookSearchProvider', 'gameAddLens',
            'gameLibraryUtils', 'libraryNoteShape', 'mediaAddLens', 'mediaModalUIV2', 'mediaNoteCreationSchema',
            'movieAddLens', 'tvAddShowByStatus', 'tvSeasonFolderNotes', 'JackLens', 'MediaLensSchemas',
        ].sort());
        expect(Object.isExtensible(scripts)).toBe(true);
        for (const [name, value] of Object.entries({movieAddLens, gameAddLens, bookAddLens, JackPicker, mediaModalUIV2, bookSearchProvider})) {
            expect(scripts[name]).toBe(value);
            expect(load(name)).toBe(value);
        }
        expect(bundledScopedTv).toBe(scopedTvAddLens);
        expect(load('scopedTvAddLens')).toBe(scopedTvAddLens);
        // The production bundle still augments the callable and helper objects.
        expect(scripts.movieAddLens).toHaveProperty('attachQuickDates', attachQuickDates);
        expect(scripts.movieAddLens).toHaveProperty('finishIdentity', finishIdentity);
        expect(scripts.mediaModalUIV2).toHaveProperty('scrollLibraryElement', scrollLibraryElement);
        expect(typeof bookSearchProvider).toBe('function');
        expect(bookSearchProvider).toHaveProperty('editionRow', expect.any(Function));
        expect(bookSearchProvider).toHaveProperty('enrichEdition', expect.any(Function));
    });

    it('keeps retired playlist writers and remote snapshot helpers out of the runtime registry', () => {
        const registry = readFileSync('vendor/add-media/index.js', 'utf8');
        expect(registry).not.toMatch(/MediaSyncUtils|EditorialGroupUtils/);
        expect(bundledAddScripts).not.toHaveProperty('MediaSyncUtils');
        expect(bundledAddScripts).not.toHaveProperty('EditorialGroupUtils');
        expect(readFileSync('vendor/add-media/MovieGeneratorClasses.js', 'utf8'))
            .not.toMatch(/movie_actions|obsidian:\/\/|createNewMoviePlaylistNote/);
    });
});
