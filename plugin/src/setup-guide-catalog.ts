import type {GuideMedium} from './setup-guide-model';

// Offline examples. The records describe the work or edition, separate from practice activity.
// https://www.wikidata.org/wiki/Q202548 (P2047 is the film runtime, not the home release)
// https://www.universalpicturesathome.com/movies/vertigo
const movie = {
    title: 'Vertigo', year: 1958, creator: 'Alfred Hitchcock', source: 'Wikidata · Universal',
    ids: {wikidata: 'Q202548', tmdb: 426, imdb: 'tt0052357'},
    runtime: 128,
    cast: ['James Stewart', 'Kim Novak', 'Barbara Bel Geddes'],
    screenplay: ['Alec Coppel', 'Samuel Taylor'],
    genres: ['Mystery', 'Thriller'],
};

// https://www.tvmaze.com/shows/787/the-twilight-zone/episodes
// https://www.themoviedb.org/tv/6357
// TVmaze broadcast order. The first entry is S1 E1. Air dates are local calendar dates.
const tv = {
    title: 'The Twilight Zone', year: 1959, creator: 'Rod Serling', source: 'TVmaze',
    ids: {tvmaze: 787, tmdb: 6357, imdb: 'tt0052520', tvdb: 73587},
    network: 'CBS', premiered: '1959-10-02', ended: '1964-06-19', seasons: 5, episodes: 156,
    seasonOne: [
        {id: 69445, title: 'Where is Everybody?', airDate: '1959-10-02'},
        {id: 69446, title: 'One for the Angels', airDate: '1959-10-09'},
        {id: 69447, title: 'Mr. Denton on Doomsday', airDate: '1959-10-16'},
        {id: 69448, title: 'The Sixteen-Millimeter Shrine', airDate: '1959-10-23'},
        {id: 69449, title: 'Walking Distance', airDate: '1959-10-30'},
        {id: 69451, title: 'Escape Clause', airDate: '1959-11-06'},
        {id: 69453, title: 'The Lonely', airDate: '1959-11-13'},
        {id: 69455, title: 'Time Enough at Last', airDate: '1959-11-20'},
        {id: 69457, title: 'Perchance to Dream', airDate: '1959-11-27'},
        {id: 69459, title: 'Judgment Night', airDate: '1959-12-04'},
        {id: 69461, title: 'And When the Sky Was Opened', airDate: '1959-12-11'},
        {id: 69463, title: 'What You Need', airDate: '1959-12-25'},
        {id: 69465, title: 'The Four of Us Are Dying', airDate: '1960-01-01'},
        {id: 69467, title: 'Third From the Sun', airDate: '1960-01-08'},
        {id: 69469, title: 'I Shot an Arrow Into the Air', airDate: '1960-01-15'},
        {id: 69471, title: 'The Hitch-Hiker', airDate: '1960-01-22'},
        {id: 69474, title: 'The Fever', airDate: '1960-01-29'},
        {id: 69476, title: 'The Last Flight', airDate: '1960-02-05'},
        {id: 69478, title: 'The Purple Testament', airDate: '1960-02-12'},
        {id: 69480, title: 'Elegy', airDate: '1960-02-19'},
        {id: 69482, title: 'Mirror Image', airDate: '1960-02-26'},
        {id: 69484, title: 'The Monsters Are Due on Maple Street', airDate: '1960-03-04'},
        {id: 69486, title: 'A World of Difference', airDate: '1960-03-11'},
        {id: 69488, title: 'Long Live Walter Jameson', airDate: '1960-03-18'},
        {id: 69490, title: 'People Are Alike All Over', airDate: '1960-03-25'},
        {id: 69492, title: 'Execution', airDate: '1960-04-01'},
        {id: 69494, title: 'The Big Tall Wish', airDate: '1960-04-08'},
        {id: 69496, title: 'A Nice Place to Visit', airDate: '1960-04-15'},
        {id: 69498, title: 'Nightmare as a Child', airDate: '1960-04-29'},
        {id: 69500, title: 'A Stop at Willoughby', airDate: '1960-05-06'},
        {id: 69502, title: 'The Chaser', airDate: '1960-05-13'},
        {id: 69504, title: 'A Passage for Trumpet', airDate: '1960-05-20'},
        {id: 69506, title: 'Mr. Bevis', airDate: '1960-06-03'},
        {id: 69508, title: 'The After Hours', airDate: '1960-06-10'},
        {id: 69510, title: 'The Mighty Casey', airDate: '1960-06-17'},
        {id: 69512, title: 'A World of His Own', airDate: '1960-07-01'},
    ],
};

// https://openlibrary.org/books/OL9375349M
// https://www.penguinrandomhouse.com/books/179206/the-hobbit-by-jrr-tolkien/
// The original publication year and the date of this particular paperback differ.
const book = {
    title: 'The Hobbit', year: 1937, creator: 'J.R.R. Tolkien', source: 'Open Library · Penguin Random House',
    ids: {edition: 'OL9375349M', work: 'OL27482W', isbn13: '9780345339683', isbn10: '0345339681'},
    publisher: 'Ballantine Books', imprint: 'Del Rey', published: '1986-07-12',
    format: 'Mass market paperback', pages: 320,
};

// https://www.ashorthike.com/press/
// https://store.steampowered.com/app/1055540/A_Short_Hike/
// https://www.igdb.com/games/a-short-hike
const game = {
    title: 'A Short Hike', year: 2019, creator: 'Adam Robinson-Yu', source: 'Steam · A Short Hike press kit',
    ids: {steam: 1055540, igdb: 'a-short-hike'},
    publisher: 'adamgryu', humbleRelease: '2019-04-05', steamRelease: '2019-07-30',
    genres: ['Adventure', 'Indie'],
    platforms: ['Windows', 'macOS', 'Linux', 'Nintendo Switch', 'PS4', 'Xbox One'],
};

const runtime = Math.floor(movie.runtime / 60) + 'h ' + movie.runtime % 60 + 'm';
const series = tv.year + '–' + tv.ended.slice(0, 4) + ' · ' + tv.seasons + ' seasons · ' + tv.episodes + ' episodes';
const edition = book.imprint + ' · ' + book.published.slice(0, 4) + ' · ' + book.pages + ' pages';
const steamDate = new Date(game.steamRelease).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

export const guideCatalog = {
    movie: {
        ...movie,
        facts: [movie.year, runtime, movie.creator].join(' · '),
        rows: [
            ['Director', movie.creator],
            ['Starring', movie.cast.join(', ')],
            ['Screenplay', movie.screenplay.join(', ')],
            ['Genres', movie.genres.join(', ')],
        ],
        match: [['Director', movie.creator], ['Runtime', runtime], ['Starring', movie.cast.slice(0, 2).join(', ')]],
    },
    tv: {
        ...tv,
        facts: [tv.year, tv.creator, tv.seasons + ' seasons'].join(' · '),
        rows: [
            ['Created by', tv.creator],
            ['Network', tv.network],
            ['Series', series],
            ['Season 1', tv.seasonOne.length + ' episodes'],
        ],
        match: [['Created by', tv.creator], ['Network', tv.network], ['Episodes', String(tv.episodes)]],
    },
    book: {
        ...book,
        facts: [book.year, book.creator, book.pages + ' pages'].join(' · '),
        rows: [
            ['Author', book.creator],
            ['First published', String(book.year)],
            ['Edition', edition],
            ['ISBN', book.ids.isbn13],
        ],
        match: [['Author', book.creator], ['Edition', edition], ['ISBN', book.ids.isbn13]],
    },
    game: {
        ...game,
        facts: [game.year, game.creator, game.genres[0]].join(' · '),
        rows: [
            ['Developer', game.creator],
            ['Steam release', steamDate],
            ['Genres', game.genres.join(', ')],
            ['Platforms', game.platforms.join(', ')],
        ],
        match: [['Developer', game.creator], ['Release year', String(game.year)], ['Genres', game.genres.join(', ')]],
    },
} as const satisfies Record<GuideMedium, unknown>;

// Korean theatrical release. Kept separate from the four default guide examples.
// https://koreanfilm.or.kr/eng/films/index/filmsView.jsp?movieCd=20183407
// https://tv.apple.com/kr/movie/vertigo/umc.cmc.33avenb5vmwotwgzr43q5q75z?l=en
const koreanMovie = {
    title: 'Vertigo', year: 2019, creator: 'Jeon Kye-soo', source: 'Korean Film Council',
    ids: {kofic: '20183407', imdb: 'tt11135842'},
    released: '2019-10-16', runtime: 114,
    cast: ['Chun Woo-hee', 'Yoo Teo', 'Jeong Jae-gwang'],
    screenplay: ['Jeon Kye-soo'],
    genres: ['Drama', 'Romance'],
} as const;
const koreanRuntime = Math.floor(koreanMovie.runtime / 60) + 'h ' + koreanMovie.runtime % 60 + 'm';

export const vertigo2019 = {
    ...koreanMovie,
    facts: [koreanMovie.year, koreanRuntime, koreanMovie.creator].join(' · '),
    rows: [
        ['Director', koreanMovie.creator],
        ['Starring', koreanMovie.cast.join(', ')],
        ['Screenplay', koreanMovie.screenplay.join(', ')],
        ['Genres', koreanMovie.genres.join(', ')],
    ],
    match: [
        ['Director', koreanMovie.creator],
        ['Runtime', koreanRuntime],
        ['Starring', koreanMovie.cast.slice(0, 2).join(', ')],
    ],
} as const;
