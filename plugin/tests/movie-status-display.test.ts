import {lensWidgetModel} from '../src/dashboard-lens';
import './quick-sheet-dom-mock';
import {expect, it} from 'vitest';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {bindMovieCustomization, defaultMovieCustomization, refreshMovieCustomization, watchMovieCustomization, movieStatusValue, assertMovieCustomization, readMovieCustomization} from '../src/movie-customization';
import {paintPosterSignals, posterSignals} from '../src/poster-signals';
import {collectionPosterSignals, statusChoiceText, statusText, watchMovieLabels} from '../src/movie-status-display';
import {QuickSheetBody, type QuickSheetDeps} from '../src/quick-sheet-modal';
import {describeToken, parse, parseTyped, run, serialize, suggest} from '../src/lens';
import {indexMovieStatuses, schema} from '../src/media-lens-schemas';
import {libraryItem, MEDIA, lensToBase} from '../src/dashboard-media';

installObsidianDom();
function fixture() {
    const h = createMockApp(), config = defaultMovieCustomization();
    config.labels = {Queue: 'Friday night', Backlog: 'Someday', Index: 'Archive', Completed: 'Seen'};
    const dispose = bindMovieCustomization(h.app, () => config);
    const file = h.addFile('Library/Movies/Fixture.md', '---\nType: movie\nStatus: Queue\n---\nMy notes');
    const row = {file: file as never, frontmatter: {Status: 'Queue'}, title: 'Fixture', year: '1999'};
    return {...h, config, row, dispose};
}

it('renders the same custom Movie choices as segments and canonical dropdown values', () => {
    const {app, row, dispose, config} = fixture();
    try {
        for (const dropdown of [true, false]) {
            const root = document.createElement('div');
            const body = new QuickSheetBody({app, file: row.file, actions: {} as QuickSheetDeps['actions'], primary: null, images: {display: () => null}},
                {...row, medium: 'movie', kind: 'movie', fm: row.frontmatter, status: 'Queue'},
                {root, modalEl: null, scope: null, alive: () => true, leave: async () => {}});
            body.mountStatus(root, dropdown ? {pickerGroup: root} : {});
            expect([...root.querySelectorAll(dropdown ? 'option' : '[role=radio]')].map(el => el.textContent))
                .toEqual(['Archive', 'Someday', 'Friday night', 'Seen']);
            if (dropdown) expect(root.querySelector('select')!.value).toBe('Queue');
            else expect(root.querySelector('[aria-checked=true]')!.textContent).toBe('Friday night');
            config.labels.Queue = 'Tonight';
            refreshMovieCustomization(app);
            expect(root.querySelector(dropdown ? 'option[value=Queue]' : '[aria-checked=true]')!.textContent).toBe('Tonight');
            body.dispose();
            config.labels.Queue = 'Friday night';
            refreshMovieCustomization(app);
            expect(root.textContent).toContain('Tonight');
        }
        expect(libraryItem(MEDIA.movie, row, () => '', app).badge).toBe('Friday night');
        expect(statusText('Queue', 'book', app)).toBe('Queue');
        expect(statusText('Completed', 'movie', createMockApp().app)).toBe('Watched');
        expect(statusText('Borrowed', 'movie', app)).toBe('Borrowed');
    } finally { dispose(); }
    expect(statusText('Queue', 'movie', app)).toBe('Queue');
});

it('resolves typed custom filters, preserves IDs for queries and Bases, and matches a saved lens after renaming', () => {
    const {app, row, config, dispose} = fixture();
    try {
        const definition = schema('movie', app), rows = [row, {...row, frontmatter: {Status: 'Completed'}}];
        const lens = parseTyped('status:"friday NIGHT" -status:seen', definition);
        const result = run(rows, lens, definition, {facets: ['status']});
        expect(result.items).toEqual([row]);
        expect(describeToken(lens.tokens[0], definition)).toContain('Friday night');
        expect(suggest('status:fri', definition, result.facets)).toMatchObject([{label: 'Friday night', insert: 'status:Queue '}]);
        const query = serialize(lens, definition);
        expect(query).toBe('status:Queue -status:Completed');
        const base = lensToBase('movie', lens).text;
        expect(base).toContain('Queue');
        expect(base).not.toContain('Friday night');
        config.labels.Queue = 'Tonight';
        expect(run(rows, parse(query, definition), definition).items).toEqual([row]);
        expect(describeToken(lens.tokens[0], definition)).toContain('Tonight');
        expect(parse('status:Seen', schema('book', app)).tokens[0].values).toEqual(['Seen']);
        expect(parse('status:Loaned', definition).tokens[0].values).toEqual(['Loaned']);
    } finally { dispose(); }
});


it('keeps saved filters literal and distinguishes imported values in typed search and status choices', () => {
    const {app, config, row, dispose} = fixture();
    try {
        config.labels.Queue = 'Loaned';
        config.labels.Completed = 'Watched';
        const rows = ['Queue', 'Loaned', 'Completed', 'Watched'].map(Status => ({...row, title: Status, frontmatter: {Status}}));
        const raw = indexMovieStatuses(rows);
        const definition = schema('movie', app, raw);
        const files = rows.map(item => ({file: row.file, fm: {Type: 'movie', ...item.frontmatter}}));
        for (const item of rows) {
            const value = item.frontmatter.Status, query = 'status:' + value;
            expect(lensWidgetModel({medium: 'movie'}, files, query, 'Saved', app).items.map(hit => hit.status)).toEqual([value]);
            expect(run(rows, parseTyped(query, definition), definition).items).toEqual([item]);
        }
        const facets = run(rows, parse('', definition), definition, {facets: ['status']}).facets.status;
        expect(facets.find(entry => entry.value === 'Queue')?.label).toBe('Loaned (Queue)');
        expect(facets.find(entry => entry.value === 'Loaned')?.label).toBe('Loaned');
        expect(statusChoiceText('Queue', 'movie', app, 'Loaned')).toBe('Loaned (Queue)');
        expect(statusChoiceText('Loaned', 'movie', app, 'Loaned')).toBe('Loaned');
        expect(statusChoiceText('Completed', 'movie', app, 'Watched')).toBe('Watched (Completed)');
        indexMovieStatuses([row], raw);
        expect(parseTyped('status:Loaned', definition).tokens[0].values).toEqual(['Queue']);
        expect(parse('status:Loaned', definition).tokens[0].values).toEqual(['Loaned']);
        expect(parseTyped('status:Watched', definition).tokens[0].values).toEqual(['Watched']);
    } finally {dispose();}
});

it('shows custom names on Movie posters while preserving grade, color, completion and hidden words', () => {
    const {app, dispose} = fixture();
    try {
        const cover = document.createElement('div');
        const fm = {Type: 'movie', Status: 'Completed', Rating: 'A-', Favorite: true, Downloaded: true};
        const signals = collectionPosterSignals(app, fm, 'movie');
        expect(signals).toEqual({...posterSignals(fm, 'movie'), word: 'Seen'});
        paintPosterSignals(cover, signals);
        expect(cover.querySelector('.library-cover-grade')?.textContent).toBe('A−');
        expect(cover.querySelector('.library-status .library-visually-hidden')?.textContent).toBe('Seen');
        expect(cover.querySelector('.library-cover-word')).toBeNull();
        const queued = {...fm, Rating: '', Status: 'Queue'};
        paintPosterSignals(cover, collectionPosterSignals(app, queued, 'movie'));
        expect(cover.querySelector('.library-status-blue .library-cover-word')?.textContent).toBe('Friday night');
        expect(collectionPosterSignals(app, fm, 'movie', {status: false})).toEqual(posterSignals(fm, 'movie', {status: false}));
        for (const medium of ['tv', 'book', 'game']) {
            const other = {...fm, Type: medium};
            expect(collectionPosterSignals(app, other, medium)).toEqual(posterSignals(other, medium));
            expect(collectionPosterSignals(app, other, 'movie')).toEqual(posterSignals(other, 'movie'));
        }
        expect(collectionPosterSignals(app, {...fm, type: 'book'}, 'movie').word).toBe('Watched');
        expect(collectionPosterSignals(app, {Status: 'Loaned'}, 'movie').word).toBe('Loaned');
    } finally {dispose();}
    expect(collectionPosterSignals(app, {Status: 'Completed'}, 'movie').word).toBe('Watched');
});

it('skips a subscription torn down by an earlier callback during the same refresh', () => {
    const {app, config, dispose} = fixture();
    try {
        const calls: string[] = [];
        watchMovieCustomization(app, () => { calls.push('first'); stop(); });
        const stop = watchMovieCustomization(app, () => calls.push('disposed'));
        watchMovieCustomization(app, () => calls.push('last'));
        config.labels.Queue = 'Tonight';
        expect(refreshMovieCustomization(app)).toBe(true);
        expect(refreshMovieCustomization(app)).toBe(false);
        expect(calls).toEqual(['first', 'last']);
    } finally { dispose(); }
});

it('reads live custom aliases while resolving stable status IDs independently of settings', () => {
    const app = createMockApp().app, config = defaultMovieCustomization();
    let reads = 0;
    const dispose = bindMovieCustomization(app, () => { reads++; return config; });
    try {
        reads = 0;
        expect(movieStatusValue(app, '  Ｃompleted ')).toBe('Completed');
        expect(reads).toBe(0);
        expect(movieStatusValue(app, 'Watched')).toBe('Watched');
        config.labels.Completed = 'Already seen';
        expect(movieStatusValue(app, 'Already   SEEN')).toBe('Completed');
        config.labels.Completed = 'Finished it';
        expect(movieStatusValue(app, 'Already seen')).toBe('Already seen');
        expect(movieStatusValue(app, 'Finished it')).toBe('Completed');
    } finally { dispose(); }
});

it('drops stale labels on invalid settings, blocks writes and recovers without retaining old aliases', () => {
    const app = createMockApp().app, config = defaultMovieCustomization();
    config.labels.Queue = 'Tonight';
    let current = readMovieCustomization(config);
    const dispose = bindMovieCustomization(app, () => current, () => !current);
    const labels: string[] = [];
    const stop = watchMovieLabels(app, () => labels.push(statusText('Queue', 'movie', app)));
    try {
        current = readMovieCustomization({...config, version: 2});
        refreshMovieCustomization(app);
        expect(() => assertMovieCustomization(app)).toThrow();
        expect(movieStatusValue(app, 'Tonight')).toBe('Tonight');
        config.labels.Queue = 'Friday';
        current = readMovieCustomization(config);
        refreshMovieCustomization(app);
        expect(assertMovieCustomization(app).labels.Queue).toBe('Friday');
        current = readMovieCustomization({...config, widgets: {...config.widgets, stills: false}});
        refreshMovieCustomization(app);
        expect(labels).toEqual(['Queue', 'Friday']);
    } finally { stop(); dispose(); }
});
