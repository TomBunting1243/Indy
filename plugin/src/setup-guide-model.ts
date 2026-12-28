import {guideCatalog, vertigo2019} from './setup-guide-catalog';

export type GuideMedium = 'movie' | 'tv' | 'book' | 'game';
export type GuideView = 'add' | 'manual' | 'note' | 'search' | 'activity' | 'finish' | 'poster' | 'screenshots' | 'stills' | 'quick-note' | 'handbook';

export interface GuideExample {
    id: string;
    inLibrary: boolean;
    medium: GuideMedium;
    title: string;
    creator: string;
    year: number;
    status: string;
    episode: number;
    page: number;
    minutes: number;
    log: string[];
    poster: string;
    local: boolean;
    images: string[];
    manual?: boolean;
    favorite?: boolean;
    grade?: string;
    note?: string;
    started?: string;
    platform?: string;
    lastPlayed?: string;
    lastFinished?: string;
}

export interface GuideWatchDraft {
    readonly title: string;
    date: string;
    mode: string;
    name: string;
    theater: string;
    grade: string;
    favorite: boolean;
    review: string;
    notes: string;
    later: boolean;
}

export interface GuideAdd {
    medium: GuideMedium;
    source: string;
    query: string;
    picked?: string;
    destination: string;
    manualTitle: string;
    manualId?: string;
    quickNotes?: Record<string, string>;
    watchDrafts?: Record<string, GuideWatchDraft>;
}

export interface GuidePractice {
    view: GuideView;
    id: string;
    items: GuideExample[];
    add: GuideAdd;
    drafts?: Partial<Record<GuideMedium, GuideAdd>>;
    search: string;
    handbookChapter?: number;
    receipt?: {id: string; message: string; kind: 'add' | 'change'};
}

/** Practice data for a single setup dialog. Never persisted or shared between dialogs. */
export interface GuideVisit {
    selected?: GuideMedium;
    examples?: Record<GuideMedium, GuideExample>;
    practice?: GuidePractice;
}

export interface GuideContext {
    pickerPreferences?: Map<string, unknown>;
    pickerQueries?: Map<string, string>;
    editing?(active: boolean): void;
    signal: AbortSignal;
    state: GuidePractice;
    example: Readonly<GuideExample>;
    go(view: GuideView, id?: string, exercise?: {add?: GuideAdd; search?: string}): void;
    back(): void;
    nextManualId(): string;
    save(patch: Partial<GuideExample>, message: string): void;
    add(item: GuideExample, message: string): void;
    undo(): void;
    hint(text: string): void;
    tempHint?(text: string, owner: AbortSignal): void;
}

export const guideMedia: Record<GuideMedium, string> = {movie: 'Movie', tv: 'TV', book: 'Book', game: 'Game'};

export const guidePages = guideCatalog.book.pages;
export const guideEpisodes = guideCatalog.tv.seasonOne.map(episode => episode.title);
export const guideAirDates = guideCatalog.tv.seasonOne.map(episode => episode.airDate);

export function guideExamples(): Record<GuideMedium, GuideExample> {
    function example(medium: GuideMedium, status: string): GuideExample {
        const {title, year, creator} = guideCatalog[medium];
        return {
            id: medium, medium, title, year, creator, status, inLibrary: medium !== 'movie',
            episode: 0, page: 0, minutes: 0, log: [], poster: 'original', local: false, images: [],
        };
    }
    return {
        movie: example('movie', 'Backlog'),
        tv: {...example('tv', 'Watching'), episode: 7},
        book: {...example('book', 'Reading'), page: 84},
        game: example('game', 'Backlog'),
    };
}

export function createPractice(): GuidePractice {
    const {movie, tv, book, game} = guideExamples();
    const {title, year, creator} = vertigo2019;
    const alternate: GuideExample = {...movie, id: 'alternate', title, year, creator, log: [], images: []};
    return {
        view: 'add', id: movie.id, items: [movie, alternate, tv, book, game], search: '',
        add: {medium: 'movie', source: 'tmdb', query: movie.title, destination: 'Queue', manualTitle: ''},
    };
}

export function guideFolder(medium: GuideMedium): string {
    return {movie: 'Library/Movies', tv: 'Library/TV', book: 'Library/Books', game: 'Library/Video Games'}[medium];
}

export function guideBase(item: Readonly<GuideExample>): string {
    if (item.medium === 'book' || item.manual || item.id.startsWith('manual-') || !item.year) return item.title;
    return item.title + ' (' + item.year + ')';
}

function catalogEntry(item: Readonly<GuideExample>) {
    if (item.manual || item.id.startsWith('manual-')) return undefined;
    return item.id === 'alternate' ? vertigo2019 : guideCatalog[item.medium];
}

export function guideRecord(item: Readonly<GuideExample>): {
    title: string; year: number; creator: string; facts: string; rows: readonly (readonly string[])[]; source: string;
} {
    const entry = catalogEntry(item);
    if (entry) return entry;
    const {title, year, creator} = item;
    return {title, year, creator, facts: [year, creator].filter(Boolean).join(' · '), rows: [], source: ''};
}

const catalogTerms: Record<GuideMedium, string[]> = {
    movie: [String(guideCatalog.movie.runtime)],
    tv: [guideCatalog.tv.premiered, guideCatalog.tv.ended, ...guideEpisodes, ...guideAirDates,
        ...guideCatalog.tv.seasonOne.map(episode => String(episode.id))],
    book: [guideCatalog.book.publisher, guideCatalog.book.format, guideCatalog.book.published],
    game: [guideCatalog.game.publisher, guideCatalog.game.humbleRelease, guideCatalog.game.steamRelease, 'PC', 'PlayStation 4'],
};

export function matchesGuideExample(example: GuideExample, query: string): boolean {
    const {medium, title, creator, year, status} = example;
    let term = query.trim().toLowerCase();
    const scope = /^kind:(\S+)\s*/u.exec(term);
    if (scope) {
        if (!scope[1].split(',').includes(medium)) return false;
        term = term.slice(scope[0].length);
    }
    if (term.startsWith('year:')) {
        const value = term.slice(5).trim();
        return /^\d{4}$/u.test(value) && String(year) === value;
    }
    if (term.startsWith('status:')) {
        const value = term.slice(7).trim().replace(/^"([^"]*)"$/u, '$1');
        if (value === 'completed') return status === 'Watched' || status === 'Finished';
        return status.toLowerCase() === value;
    }
    const credit = /^(director|creator|author|developer):\s*(.+)$/u.exec(term);
    if (credit) {
        const key = {movie: 'director', tv: 'creator', book: 'author', game: 'developer'}[medium];
        const name = credit[2].replace(/^"([^"]*)"$/u, '$1').trim();
        return credit[1] === key && !!name && creator.toLowerCase().includes(name);
    }
    const entry = catalogEntry(example);
    const basic = [title, creator, guideBase(example), year ? title + ' ' + year : '', guideMedia[medium], status];
    if (basic.some(value => value.toLowerCase().includes(term))) return true;
    if (!entry) return false;
    if (medium === 'book') {
        const isbn = term.replace(/^isbn(?:-1[03])?:?\s*/u, '').replace(/[\s-]/gu, '');
        const {isbn10, isbn13} = guideCatalog.book.ids;
        if (isbn === isbn10 || isbn === isbn13) return true;
    }
    const extra = entry === vertigo2019 ? [String(vertigo2019.runtime), vertigo2019.released] : catalogTerms[medium];
    return [entry.source, entry.facts,
        ...entry.rows.map(([, value]) => value), ...Object.values(entry.ids).map(String), ...extra]
        .some(value => value.toLowerCase().includes(term));
}
