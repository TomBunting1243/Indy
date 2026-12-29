import type {App, Component, TFile} from 'obsidian';
import {displayDate, displayGrade} from './display-format';
import {inspectMarkdown} from './markdown-regions';
import {validGrade} from './media-lens-schemas';
import {resolveFrontmatter} from './props';
import {consistentTvNumbers, tvEpisodeLinks} from './tv-import-scope';
import type {Episode} from './tv-model';
import type {TvPageDeps} from './tv-page-widgets';
import {tvIdentity} from './tv-schema';
import {calendarDate} from './watch-dates';

type Fields = Record<string, unknown>;

function tvRole(fm: Fields | null, role: 'tv-episode' | 'tv-season') {
    return !!fm && !fm.jack_preview_of && ['Type', 'type'].every(key => !Object.hasOwn(fm, key)
        || typeof fm[key] === 'string' && ['tv', role].includes(fm[key].trim().toLowerCase()));
}
export interface TvNoteOptions {
    app: App;
    file: TFile;
    kind: string;
    text: string;
    fm: Fields;
    scope: Component;
    tv: TvPageDeps | null;
    current: () => boolean;
    seasonOfEpisode?: (episode: TFile) => TFile | null;
    showOf?: (file: TFile) => TFile | null;
}

export const words = (value: unknown) => typeof value === 'string' ? value.trim() : '';
export const join = (...parts: string[]) => parts.filter(Boolean).join(' · ');
export const countLabel = (n: number, name: string) => n > 0 ? n + ' ' + name + (n === 1 ? '' : 's') : '';
export function count(value: unknown): number {
    const n = typeof value === 'number' ? value : /^\d+$/u.test(words(value)) ? Number(value) : 0;
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
function day(value: unknown) {
    const date = calendarDate(value);
    return date && !date.startsWith('0000-') ? date : '';
}
export function shownDate(value: unknown): string {
    const date = day(value);
    if (date) return displayDate(date);
    const text = typeof value === 'number' ? String(value) : words(value);
    return /^[1-9]\d{3}$/u.test(text) ? text : /^[1-9]\d{3}-\d{2}$/u.test(text) ? displayDate(text) : '';
}
function runtime(value: unknown) {
    const text = typeof value === 'number' ? String(value) : words(value);
    const minutes = /^(\d+)\s*(?:m|min(?:ute)?s?)?$/iu.exec(text);
    if (minutes) return count(minutes[1]) ? count(minutes[1]) + ' min' : '';
    return /^[1-9]\d*\s*h(?:\s*\d+\s*m)?$/iu.test(text) ? text : '';
}
export function names(raw: unknown): string[] {
    const values: unknown[] = Array.isArray(raw) ? raw : [raw];
    return [...new Set(values.map(words).filter(value => value && !/^(?:unknown|n\/a|none|tba|[-—])$/iu.test(value)))];
}
export const labelOf = (text: string) => text.replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/gu,
    (_, target: string, label?: string) => label || target.split('/').pop()?.replace(/\.md$/iu, '') || target);

/** Only visible headings and callouts own sections. Frontmatter, quoted examples
 * and fenced guides must not shadow an otherwise missing section. */
export function authoredSections(text: string) {
    const seen = new Set<string>();
    const body = text.replace(/^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?---[ \t]*(?:\r?\n|$)/u, '');
    let previous = '';
    inspectMarkdown(body, (line, _at, protectedLine) => {
        if (protectedLine) {previous = ''; return;}
        const heading = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/u.exec(line)?.[1]
            ?? (/^ {0,3}(?:=+|-+)\s*$/u.test(line) ? previous : '');
        if (heading) seen.add(heading.replace(/[*_]/gu, '').trim().toLowerCase());
        const callout = /^ {0,3}>\s*\[!([^\]]+)\]/u.exec(line);
        if (callout) seen.add(callout[1].toLowerCase().replace(/^summary\|folio-hidden(?:-auto)?$/u, 'summary'));
        previous = line.trim();
    });
    return (...labels: string[]) => labels.some(label => seen.has(label.toLowerCase()));
}

export interface Entry {
    season: TFile | null;
    ep: Readonly<Episode> | null;
    fields: Fields;
    n: number;
    title: string;
    code: string;
    aired: string;
    runtime: string;
    watched: boolean;
    date: string;
    grade: string;
}
export interface Guide {
    file: TFile;
    number: number;
    total: number;
    entries: Entry[];
}
export interface TvContext {
    show: TFile | null;
    series: Fields;
    guides: Guide[];
    rows: Entry[];
    me?: Entry;
    next?: Entry;
}
function entry(fields: Fields, season: TFile | null, ep: Readonly<Episode> | null, today: string, path = ''): Entry {
    const id = tvIdentity(fields, path);
    const n = ep?.n ?? id.episodeNumber ?? 0;
    const code = (ep?.code || id.code || '').replace(/^S0*(\d+)E0*(\d+)$/iu, 'S$1 E$2');
    const ownDate = day(fields['Date Watched']);
    const cleared = !ownDate && fields.Completed === false;
    const watchedDate = cleared ? '' : ownDate || (ep?.watched ? day(ep.watchedDate) : '') || day(fields.plex_last_watched);
    const date = watchedDate <= today ? watchedDate : '';
    const grade = words(Object.hasOwn(fields, 'Rating') ? fields.Rating : ep?.grade).replace(/−/gu, '-');
    return {fields, n, code, season, ep, date, grade: displayGrade(validGrade(grade)),
        title: words(fields.Title) || words(ep?.title) || (n ? 'Episode ' + n : ''),
        runtime: runtime(fields.Runtime) || runtime(ep?.runtime),
        watched: !cleared && Boolean(date || fields.Completed === true || ep?.watched),
        aired: day(fields['Date Aired']) || day(fields.Aired) || day(ep?.aired)};
}

export function localContext(options: {kind:string; fm:Fields; file:{path:string}}, today: string): TvContext {
    const me = options.kind === 'tv-episode' ? entry(options.fm, null, null, today, options.file.path) : undefined;
    return {series: {}, show: null, guides: [], rows: me ? [me] : [], me};
}

/** The page model owns discovery and selected-folder admission. An Episode
 * must also be the very same file on its numbered row. Never find a series
 * by display name or infer episode membership from a matching number. */
export async function tvContext(options: TvNoteOptions, today: string): Promise<TvContext> {
    const {app, file, kind, fm, tv, current, seasonOfEpisode, showOf} = options;
    const own = localContext(options, today);
    if (!tv || tv.app !== app) return own;
    const episode = kind === 'tv-episode', series = kind === 'tv-show';
    const currentFile = (f: TFile) => !/^RESUME_SESSION\.md$/iu.test(f.name) && app.vault.getFileByPath(f.path) === f;
    const fields = (f: TFile) => f === file ? fm : resolveFrontmatter(app.metadataCache.getFileCache(f)?.frontmatter ?? {});
    const season = episode ? seasonOfEpisode?.(file) : series ? null : file;
    const show = series ? file : showOf?.(file) ?? null;
    if ((!series && (!season || !currentFile(season))) || (show && !currentFile(show))) return own;
    const belongs = (f: TFile, data: Fields) => tvEpisodeLinks(data, false, target => !!show &&
        (target.includes('/') ? target + '.md' === show.path : app.metadataCache.getFirstLinkpathDest(target, f.path) === show));
    const identity = tvIdentity(fm, file.path);
    if (episode && (identity.seasonNumber === null || !identity.episodeNumber || !belongs(file, fm)
        || !consistentTvNumbers(fm, file.path, identity.seasonNumber, identity.episodeNumber))) return own;
    const guideNumber = (guide: TFile) => {
        if (!currentFile(guide) || (showOf && showOf(guide) !== show)) return null;
        const data = fields(guide), number = tvIdentity(data, guide.path).seasonNumber;
        return number !== null && tvRole(data, 'tv-season') && consistentTvNumbers(data, guide.path, number)
            && belongs(guide, data.Series === true ? {Show: data.Show} : data) ? number : null;
    };
    if (season && (guideNumber(season) !== identity.seasonNumber || (episode && season.parent !== file.parent))) return own;
    const guidePath = season?.path, showPath = show?.path;
    const guideStamp = season?.stat?.mtime, showStamp = show?.stat?.mtime;
    const progress = series ? await tv.progress(file) : null;
    const rows = season ? await tv.episodes(season) : [];
    if (!current() || !currentFile(file) || season?.stat?.mtime !== guideStamp || show?.stat?.mtime !== showStamp
        || (season && (season.path !== guidePath || !currentFile(season)))
        || (episode && seasonOfEpisode?.(file) !== season) || (show && (show.path !== showPath || !currentFile(show)))
        || (!series && (showOf?.(file) ?? null) !== show)) return own;

    function readGuide({season: guide, episodes}: {season: TFile; episodes: readonly Episode[]}): Guide | null {
        const number = guideNumber(guide);
        if (number === null || episodes.some(ep => ep.ambiguousGuide)
            || new Set(episodes.map(ep => ep.n)).size !== episodes.length) return null;
        const expected = count(fields(guide).Episodes);
        const entries: Entry[] = [];
        for (const ep of episodes) {
            const {note, n} = ep;
            if (!count(n) || (ep.code && !consistentTvNumbers({Code: ep.code}, '', number, n))) continue;
            // The index pads a count-only guide with unnamed, undated rows.
            if (!note && (!ep.title || ep.title === 'Episode ' + n) && !ep.aired && !ep.runtime && !ep.watchedDate) continue;
            if (note && (!currentFile(note) || note.parent !== guide.parent)) continue;
            const data = note ? fields(note) : {};
            if (note && (!tvRole(data, 'tv-episode') || !consistentTvNumbers(data, note.path, number, n) || !belongs(note, data))) continue;
            entries.push(entry(data, guide, ep, today));
        }
        const total = expected || (entries.length === episodes.length && entries.every((item, i) => item.n === i + 1) ? entries.length : 0);
        return {file: guide, number, total, entries};
    }
    const source = progress?.seasons ?? (season ? [{season, episodes: rows}] : []);
    const guides = source.map(readGuide).filter((guide): guide is Guide => !!guide);
    if (!guides.length || new Set(guides.map(g => g.number)).size !== guides.length) return own;
    const all = guides.flatMap(g => g.entries);
    const me = episode ? all.find(row => row.ep?.note === file && row.n === identity.episodeNumber) : undefined;
    if (episode && (!me || guides[0].number !== identity.seasonNumber)) return own;
    const eligible = (row: Entry) => !row.watched && !!row.aired && row.aired <= today;
    const next = progress ? all.find(row => row.season === progress.next?.season && row.n === progress.next.n && eligible(row))
        : ['completed', 'finished', 'abandoned', 'dropped'].includes(words(fields(guides[0].file).Status).toLowerCase())
            ? undefined : all.find(eligible);
    return {show, series: show ? fields(show) : {}, guides, rows: all, me, next};
}

// The editor uses a fictional record. Never ask for the live guide or vault.
export function tvSampleFacts(kind:string, fm:Fields) {
    const options = {kind, fm:resolveFrontmatter(fm), file:{path:''}};
    return tvBodyFacts(options,localContext(options,''));
}

export function tvBodyFacts(options: {kind:string; fm:Fields; file:{path:string}}, data: TvContext,
    conflicts?:ReadonlySet<string>, local:readonly {fieldId?:string}[] = []) {
    const {kind, fm, file} = options, {guides, me, series, show} = data;
    const list: {label:string;value:string;fieldId?:string}[] = [];
    const add = (label: string, value: string, fieldId?:string) => {
        if (value && (!fieldId || !conflicts?.has(fieldId))) list.push({label,value,fieldId});
    };
    const id = tvIdentity(fm, file.path);
    const guide = guides[0];
    if (kind === 'tv-show') {
        const first = guides.find(g => g.number === 1)?.entries.find(e => e.n === 1);
        const aired = shownDate(fm['First Aired']), release = shownDate(fm['Release Date']);
        add('First aired', aired || release || shownDate(first?.aired), !aired && release ? 'release_date' : 'first_aired');
        add('Last aired', shownDate(fm['Last Aired']));
        add('Airing status', words(fm['Airing Status']));
        const episodes = guides.every(g => g.total) ? guides.reduce((sum, g) => sum + g.total, 0) : 0;
        if (guides.length) add('In this guide', join(countLabel(guides.length, 'season'), countLabel(episodes, 'episode')));
        else add('Series', join(countLabel(count(fm['Total Seasons']), 'season'), countLabel(count(fm['Total Episodes']), 'episode')));
    } else {
        if (show) add('Series', words(series.Title) || show.basename);
        const season = id.seasonNumber === null ? '' : 'Season ' + id.seasonNumber;
        if (me) {
            const total = me.n && guide?.total >= me.n ? ' of ' + guide.total : '';
            add('Position', join(season, me.n ? 'Episode ' + me.n + total : ''));
            add('Air date', shownDate(me.aired || fm['Date Aired'] || fm.Aired), 'date_aired');
            add('Runtime', me.runtime, 'runtime');
        } else {
            const total = count(fm.Episodes) || guide?.total;
            if (total) add(season || 'Episodes', countLabel(total, 'episode'), 'episodes');
            else if (season) add('Season', String(id.seasonNumber));
            const dates = data.rows.map(e => e.aired).filter(Boolean).sort();
            if (dates.length > 1 && dates.length === total && dates[0] !== dates.at(-1)) {
                add('Original run', displayDate(dates[0]) + ' – ' + displayDate(dates.at(-1)));
            } else add('First aired', shownDate(fm['Date Aired'] ?? fm.Aired) || shownDate(data.rows.find(e => e.n === 1)?.aired), 'date_aired');
        }
    }
    if (!me) {
        add('Started', shownDate(fm['Date Started'] ?? fm['season-started'] ?? fm.SeriesStarted), 'date_started');
        add('Finished', shownDate(fm['Date Completed']), 'date_completed');
    }
    for (const [key, label, fieldId] of [['Network', 'Network', 'network'], ['Created By', 'Created by', 'created_by'], ['Genres', 'Genres', 'genres']]) {
        const own = Object.hasOwn(fm, key);
        // A validated local mapping takes precedence over inherited series metadata.
        if (!own && local.some(row => row.fieldId === fieldId)) continue;
        add(label, names(own ? fm[key] : series[key]).map(labelOf).join(', '), fieldId);
    }
    return list;
}
