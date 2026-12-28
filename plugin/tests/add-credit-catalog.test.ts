import {expect, it} from 'vitest';
import {tmdbCreditPeople, tmdbCreditTitles} from '../src/add-credit-catalog';
import type {TmdbPerson, TmdbPersonMatch} from '../src/providers/types';

const movie = {id: 7, media_type: 'movie', title: 'Summer', release_date: '2024-05-01'};
const tv = {id: 7, media_type: 'tv', name: 'Winter', first_air_date: '2023-01-02'};
const person = (cast: unknown[], crew: unknown[] = []) =>
    ({id: 12, name: 'Jo Bell', combined_credits: {cast, crew}} as TmdbPerson);

it('keeps namesakes separate and uses up to two distinct eligible titles or a provider fallback', () => {
    const rows = [
        {id: 12, name: 'Jo Bell', known_for_department: 'Acting', known_for: [
            null, movie, movie, {...tv, adult: true, name: 'Hidden'}, {...tv, name: ['Bad']}, tv, {...movie, title: 'Fall'}, {...tv, name: 'Spring'},
        ]},
        {id: 12, name: 'Duplicate'},
        {id: 13, name: 'Jo Bell'},
        {id: 14, name: 'Jo Bell', adult: true},
        {id: 15, name: ' '}, {id: 0, name: 'Invalid'}, null,
    ];
    expect(tmdbCreditPeople(rows as TmdbPersonMatch[])).toEqual([
        {id: 12, name: 'Jo Bell', detail: 'Acting · Summer, Winter'},
        {id: 13, name: 'Jo Bell', detail: 'TMDB #13'},
    ]);
});

it('distinguishes identical names and details without adding IDs to distinct matches', () => {
    const match = {name: 'Jo Bell', known_for_department: 'Acting', known_for: [movie, tv]};
    const rows = [{...match, id: 3}, {...match, id: 5, name: 'Alex Bell'}, {...match, id: 7}];
    expect(tmdbCreditPeople(rows).map(row => row.detail)).toEqual([
        'Acting · Summer, Winter · TMDB #3', 'Acting · Summer, Winter', 'Acting · Summer, Winter · TMDB #7',
    ]);
});

it('keeps only the requested medium, combines repeated jobs once and ranks by popularity', () => {
    const credits = person([movie, tv, {...movie, id: 8, popularity: 23, title: 'Spring'}],
        ['Director', 'Story', 'Screenplay', 'Writer', 'Creator'].map(job => ({...movie, job})));
    expect(tmdbCreditTitles(credits, 'movie')).toEqual([
        {id: 8, title: 'Spring', release_date: movie.release_date, popularity: 23, creditLabel: 'Cast · Jo Bell'},
        {id: 7, title: 'Summer', release_date: movie.release_date, creditLabel: 'Jo Bell · Cast, director, writer, screenplay, story'},
    ]);
    expect(tmdbCreditTitles(credits, 'tv')).toEqual([
        {id: 7, name: 'Winter', first_air_date: tv.first_air_date, creditLabel: 'Cast · Jo Bell'},
    ]);
});

it.each([
    ['Christopher Nolan', 'Story', 'Story · Christopher Nolan'],
    ['David S. Goyer', 'Screenplay', 'Screenplay · David S. Goyer'],
    ['Zack Snyder', 'Director', 'Directed by Zack Snyder'],
])('reports only the supplied Man of Steel job for %s', (name, job, label) => {
    const film = {...movie, title: 'Man of Steel'};
    const credits = person([], [{...film, job}, {...film, job: 'Producer'}, {...film, job}]);
    expect(tmdbCreditTitles({...credits, name}, 'movie').map(row => row.creditLabel)).toEqual([label]);
});

it('keeps late jobs beyond the initial results and ignores unsupported crew labels', () => {
    const films = Array.from({length: 101}, (_, i) => ({...movie, id: i + 1, job: 'Story'}));
    const crew = ['Screenplay', 'Director', 'Story', 'Cast', 'Creator', 'toString', ['Writer']].map(job => ({...films[100], job}));
    const rows = tmdbCreditTitles(person([], [...films, ...crew]), 'movie');
    expect(rows.map(row => row.id)).toEqual(films.map(film => film.id));
    expect(rows[100].creditLabel).toBe('Jo Bell · Director, screenplay, story');
});

it('does not assume a starring role for cameos, self or archive footage', () => {
    const cast = ['Guest', 'Self', 'Self (archive footage)'].map((character, id) => ({...movie, id: id + 1, character, order: 99}));
    expect(tmdbCreditTitles(person(cast), 'movie').map(row => row.creditLabel)).toEqual(cast.map(() => 'Cast · Jo Bell'));
});

it('shows the name once and orders roles independently of the provider order', () => {
    const crew = ['Creator', 'Writer', 'Director'].map(job => ({...tv, job}));
    expect(tmdbCreditTitles(person([tv], crew), 'tv')[0].creditLabel).toBe('Jo Bell · Cast, director, writer, creator');
    expect(tmdbCreditTitles(person([], crew), 'tv')[0].creditLabel).toBe('Jo Bell · Director, writer, creator');
    expect(tmdbCreditTitles(person([tv], [crew[1]]), 'tv')[0].creditLabel).toBe('Jo Bell · Cast, writer');
});

it('identifies TV jobs without inferring creators, directors or series regulars from partial credits', () => {
    const rows = tmdbCreditTitles(person([{...tv, episode_count: 1}], [
        {...tv, id: 8, job: 'Creator'}, {...tv, id: 9, job: 'Writer'}, {...tv, id: 10, job: 'Director'},
        {...tv, id: 11, department: 'Writing', job: 'Executive Producer'}, {...tv, id: 12, job: 'Assistant Director'},
        {...tv, id: 13, job: 'Producer'},
    ]), 'tv');
    expect(rows.map(row => row.creditLabel)).toEqual(['Cast · Jo Bell', 'Created by Jo Bell', 'Writer · Jo Bell', 'Director · Jo Bell']);
});

it('includes explicit Teleplay and merges it with other writing credits on the same title', () => {
    const rows = tmdbCreditTitles(person([], [
        {...tv, job: 'Teleplay'}, {...tv, id: 8, job: 'Teleplay'}, {...tv, id: 8, job: 'Story'},
    ]), 'tv');
    expect(rows.map(row => [row.id, row.creditLabel])).toEqual([[7, 'Teleplay · Jo Bell'], [8, 'Jo Bell · Teleplay, story']]);
});

it('projects only safe catalogue data and leaves local ownership and preview evidence to Add', () => {
    const fields = {original_name: 'Hiver', genre_ids: [18], original_language: 'fr', origin_country: ['FR'],
        poster_path: '/abc.jpg', backdrop_path: '/def.png', overview: 'Snow', vote_count: 120, vote_average: 8};
    const row = Object.freeze({...tv, ...fields, file: {}, frontmatter: {}, manual: true, existing: {}, existingMatch: {},
        existingStatus: 'Queue', creditLabel: 'spoof', title: 'Wrong', release_date: movie.release_date});
    expect(tmdbCreditTitles(person([row]), 'tv')).toEqual([{
        id: 7, name: 'Winter', first_air_date: tv.first_air_date, creditLabel: 'Cast · Jo Bell', ...fields,
    }]);
});

it('rejects adult and invalid identities and discards malformed optional metadata', () => {
    const cast = [null, {...movie, id: 1.5}, {...movie, id: Number.MAX_SAFE_INTEGER + 1}, {...movie, id: '1'},
        {...movie, title: ' '}, {...movie, title: undefined, name: 'TV'}, {...movie, media_type: undefined},
        {...movie, adult: true}, {...movie, id: 9, release_date: '2023-02-29', poster_path: '/../../x.jpg',
            backdrop_path: {}, genre_ids: [null, -1, 7], origin_country: 'US', vote_average: 22, vote_count: 45,
            popularity: Infinity, original_language: [], runtime: 98}];
    expect(tmdbCreditTitles(person(cast), 'movie')).toEqual([
        {id: 9, title: 'Summer', creditLabel: 'Cast · Jo Bell', genre_ids: [7], runtime: 98},
    ]);
    const adult = {...person([movie]), adult: true};
    expect(tmdbCreditTitles(adult, 'movie')).toEqual([]);
    expect(tmdbCreditTitles({...person([movie]), id: 0}, 'movie')).toEqual([]);
    expect(tmdbCreditTitles({id: 1, name: 'Jo Bell'} as TmdbPerson, 'tv')).toEqual([]);
});
