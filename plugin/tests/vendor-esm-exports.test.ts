import {expect, it} from 'vitest';
import books, {namedAuthors, readableSubjects, enrichEdition, editionRow, googleVolumeRow, sameGoogleEdition} from '../vendor/add-media/bookSearchProvider.js';
import services, {searchProblem, addProblem} from '../vendor/add-media/JackMediaServices.js';
import details, {previewIndex, matchedBookLinks, previewLinks, identity, describe, showFacts, calendarDate, tmdbScore, score100} from '../vendor/add-media/add-details.js';
import playlist, {playlistSession, existingTitle} from '../vendor/add-media/playlist-session.js';
import ownedBooks, {matchScopedBook, nextScopedQueuePosition} from '../vendor/add-media/bookAddOwned.js';
import mediaModalUIV2 from '../vendor/add-media/mediaModalUIV2.js';
import movieLibraryUtils from '../vendor/add-media/MovieLibraryUtils.js';
import bookIdentity from '../vendor/add-media/bookIdentity.js';
import wishlistChoices from '../vendor/add-media/wishlist-choices.js';
import creditSearch from '../vendor/add-media/credit-search.js';
import tmdbCreditSource from '../vendor/add-media/tmdb-credit-source.js';
import registry from '../vendor/add-media/index.js';

it('retains callable defaults and their exact previously attached helpers', () => {
    expect(typeof books).toBe('function');
    expect(typeof services).toBe('function');
    expect(typeof ownedBooks).toBe('function');
    for (const [name, value] of Object.entries({namedAuthors, readableSubjects, enrichEdition, editionRow, googleVolumeRow, sameGoogleEdition}))
        expect(books).toHaveProperty(name, value);
    for (const [name, value] of Object.entries({searchProblem, addProblem}))
        expect(services).toHaveProperty(name, value);
    for (const [name, value] of Object.entries({matchScopedBook, nextScopedQueuePosition}))
        expect(ownedBooks).toHaveProperty(name, value);
    expect(registry.bookSearchProvider).toBe(books);
});

it('retains default object and named helper identities for detail and playlist consumers', () => {
    const detailHelpers = {previewIndex, matchedBookLinks, previewLinks, identity, describe, showFacts, calendarDate, tmdbScore, score100};
    expect(Object.keys(details).sort()).toEqual(Object.keys(detailHelpers).sort());
    for (const [name, value] of Object.entries(detailHelpers)) expect(details).toHaveProperty(name, value);
    expect(playlist.playlistSession).toBe(playlistSession);
    expect(playlist.existingTitle).toBe(existingTitle);
});

it('keeps the callable registry entries and pure helper factories intact', () => {
    expect(registry.mediaModalUIV2).toBe(mediaModalUIV2);
    expect(registry.MovieLibraryUtils).toBe(movieLibraryUtils);
    expect(registry.bookIdentity).toBe(bookIdentity);
    expect(mediaModalUIV2().createHeader).toBe(Reflect.get(mediaModalUIV2, 'createHeader'));
    expect(typeof Reflect.get(movieLibraryUtils, 'buildMovieLibraryIndex')).toBe('function');
    expect(bookIdentity()).toBe(bookIdentity());
    for (const factory of [wishlistChoices, creditSearch, tmdbCreditSource]) expect(typeof factory).toBe('function');
});
