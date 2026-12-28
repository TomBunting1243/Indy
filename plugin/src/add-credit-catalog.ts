import type {TmdbRow} from './media-lens-schemas';
import type {TmdbItem, TmdbPerson, TmdbPersonCredit, TmdbPersonMatch} from './providers/types';
import {calendarDate} from './watch-dates.ts';

type Credit = TmdbPersonCredit & TmdbRow & {adult?: boolean};
type Match = TmdbPersonMatch & {adult?: boolean; known_for?: Credit[]};
type Title = TmdbItem & TmdbRow & {creditLabel: string};
const idOk = (id: number) => Number.isSafeInteger(id) && id > 0;
const text = (value: unknown) => typeof value === 'string' && !/\p{Cc}/u.test(value) ? value.trim() : '';
const eligible = (row: Match | Credit) => row && (row.adult === undefined || row.adult === false);
const titleOf = (row: Credit) => row.media_type === 'movie' ? text(row.title) : row.media_type === 'tv' ? text(row.name) : '';

export function tmdbCreditPeople(rows: TmdbPersonMatch[]): {id: number; name: string; detail: string}[] {
    const people = [], seen = new Set<number>(), counts = new Map<string, number>();
    if (!Array.isArray(rows)) return [];
    for (const row of rows as Match[]) {
        if (!eligible(row) || !idOk(row.id) || seen.has(row.id) || !text(row.name)) continue;
        seen.add(row.id);
        const titles = new Set<string>();
        if (Array.isArray(row.known_for)) for (const credit of row.known_for) {
            const title = eligible(credit) && titleOf(credit);
            if (title) titles.add(title);
            if (titles.size === 2) break;
        }
        const detail = [text(row.known_for_department), [...titles].join(', ')].filter(Boolean).join(' · ');
        const name = text(row.name), key = JSON.stringify([name, detail]);
        counts.set(key, (counts.get(key) ?? 0) + 1);
        people.push({id: row.id, name, detail, key});
    }
    return people.map(({id, name, detail, key}) => ({
        id, name, detail: !detail ? `TMDB #${id}` : counts.get(key) === 1 ? detail : `${detail} · TMDB #${id}`,
    }));
}

// Project provider fields explicitly. A local file, status or existing match belongs to the Add host.
function project(row: Credit, title: string): Title {
    const movie = row.media_type === 'movie';
    const result: Title = {id: row.id, creditLabel: '', [movie ? 'title' : 'name']: title};
    const original = movie ? 'original_title' : 'original_name', date = movie ? 'release_date' : 'first_air_date';
    if (text(row[original])) result[original] = text(row[original]);
    const day = calendarDate(row[date]);
    if (day && day === row[date]) result[date] = day;
    if (typeof row.overview === 'string') result.overview = row.overview;
    for (const key of ['poster_path', 'backdrop_path'] as const) {
        const path = row[key];
        if (typeof path === 'string' && /^\/[\w-]+\.(?:jpg|jpeg|png|webp)$/iu.test(path)) result[key] = path;
    }
    if (Array.isArray(row.genre_ids)) result.genre_ids = row.genre_ids.filter(idOk);
    if (typeof row.original_language === 'string' && /^[a-z]{2}$/u.test(row.original_language)) result.original_language = row.original_language;
    if (!movie && Array.isArray(row.origin_country)) result.origin_country = row.origin_country.filter(code => typeof code === 'string' && /^[A-Z]{2}$/u.test(code));
    if (typeof row.popularity === 'number' && Number.isFinite(row.popularity) && row.popularity >= 0) result.popularity = row.popularity;
    if (row.vote_count !== undefined && Number.isSafeInteger(row.vote_count) && row.vote_count >= 0 &&
        typeof row.vote_average === 'number' && row.vote_average >= 0 && row.vote_average <= 10) {
        result.vote_count = row.vote_count;
        result.vote_average = row.vote_average;
    }
    if (movie && row.runtime !== undefined && idOk(row.runtime)) result.runtime = row.runtime;
    return result;
}

export function tmdbCreditTitles(person: TmdbPerson, medium: 'movie' | 'tv'): Title[] {
    if (!eligible(person) || !idOk(person.id) || !text(person.name)) return [];
    const name = text(person.name);
    // A TV cast credit can be a single guest appearance.
    const labels = {Cast: medium === 'movie' ? 'Starring' : 'Cast ·', Director: 'Directed by', Writer: 'Written by', Creator: 'Created by'};
    type Role = keyof typeof labels;
    const titles = new Map<number, {row: Title; roles: Set<Role>}>();
    for (const group of ['cast', 'crew'] as const) {
        const credits: Credit[] = person.combined_credits?.[group];
        if (!Array.isArray(credits)) continue;
        for (const credit of credits) {
            if (!eligible(credit) || credit.media_type !== medium || !idOk(credit.id)) continue;
            const title = titleOf(credit);
            const role = group === 'cast' ? 'Cast'
                : credit.job === 'Director' ? 'Director'
                : ['Writer', 'Screenplay', 'Story', 'Teleplay'].includes(credit.job ?? '') ? 'Writer'
                : medium === 'tv' && credit.job === 'Creator' ? 'Creator' : '';
            if (!title || !role) continue;
            const entry = titles.get(credit.id) ?? {row: project(credit, title), roles: new Set<Role>()};
            entry.roles.add(role);
            titles.set(credit.id, entry);
        }
    }
    const order = Object.keys(labels) as Role[];
    return [...titles.values()].map(({row, roles}) => {
        const [first, ...rest] = order.filter(role => roles.has(role));
        const creditLabel = rest.length ? name + ' · ' + [first, ...rest.map(role => role.toLowerCase())].join(', ')
            : labels[first] + ' ' + name;
        return {...row, creditLabel};
    }).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
}
