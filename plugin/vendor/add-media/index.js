// The fixed runtime closure for the four Add Media sheets.
import JackPicker from './JackPicker.js';
import MovieGeneratorClasses from './MovieGeneratorClasses.js';
import MovieLibraryUtils from './MovieLibraryUtils.js';
import MovieReviewUtils from './MovieReviewUtils.js';
import MovieTheaterUtils from './MovieTheaterUtils.js';
import MovieUtils from './MovieUtils.js';
import bookAddLens from './bookAddLens.js';
import bookHelpers from './bookHelpers.js';
import bookIdentity from './bookIdentity.js';
import bookSearchProvider from './bookSearchProvider.js';
import gameAddLens from './gameAddLens.js';
import gameLibraryUtils from './gameLibraryUtils.js';
import libraryNoteShape from './libraryNoteShape.js';
import mediaAddLens from './mediaAddLens.js';
import mediaModalUIV2 from './mediaModalUIV2.js';
import mediaNoteCreationSchema from './mediaNoteCreationSchema.js';
import movieAddLens from './movieAddLens.js';
import tvAddShowByStatus from './tvAddShowByStatus.js';
import tvSeasonFolderNotes from './tvSeasonFolderNotes.js';

// Keep an ordinary mutable registry: bundled-add-media attaches shared APIs.
const scripts = {
    JackPicker,
    MovieGeneratorClasses,
    MovieLibraryUtils,
    MovieReviewUtils,
    MovieTheaterUtils,
    MovieUtils,
    bookAddLens,
    bookHelpers,
    bookIdentity,
    bookSearchProvider,
    gameAddLens,
    gameLibraryUtils,
    libraryNoteShape,
    mediaAddLens,
    mediaModalUIV2,
    mediaNoteCreationSchema,
    movieAddLens,
    tvAddShowByStatus,
    tvSeasonFolderNotes,
};

export default scripts;
