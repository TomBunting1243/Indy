import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {fixture} from './playlist-add-script-fixture';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {JackLens, parse, parseTyped, run, serialize, suggest, type Schema} from '../src/lens';
import {MediaLensSchemas} from '../src/media-lens-schemas';
import {bindMovieCustomization, defaultMovieCustomization} from '../src/movie-customization';
import {bindDocumentDefaults, type DocumentDefaults} from '../src/document-defaults';
import {movieAddFields} from '../src/movie-add-fields';
import {MediaCreationWriter} from '../src/media-creation';

beforeEach(() => {installObsidianDom(); vi.useFakeTimers();});
afterEach(() => {vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren();});

it.each(['local', 'tmdb', 'coming'])('keeps %s Movie Add queries canonical through typing, suggestions and reopening', async source => {
    const f = fixture('movie', false);
    const config = defaultMovieCustomization();
    config.labels.Queue = 'Up next';
    const dispose = bindMovieCustomization(f.m.app, () => config);
    try {
        Object.assign(f.tp.user, {JackLens, MediaLensSchemas, movieAddFields: () => movieAddFields(f.m.app)});
        const sheet = await f.open();
        const definition: Schema = sheet.sources[source].schema;
        const key = source === 'local' ? 'status' : 'library';
        const row = (status: string) => source === 'local' ? {status} : {existingMatch: {status}};
        const rows = [row('Queue'), row('Completed')];
        expect(parseTyped('status:Watched', definition).tokens[0].values).toEqual(['Watched']);
        const query = parseTyped('status:"up NEXT"', definition);
        const result = run(rows, {...query, group: key}, definition, {facets: [key]});
        expect(result.items).toEqual([rows[0]]);
        expect(result.groups).toEqual([['Queue', [rows[0]]]]);
        expect(result.facets[key]).toContainEqual(expect.objectContaining({label: 'Up next', value: 'Queue'}));
        expect(suggest('status:up', definition, result.facets)).toMatchObject([{label: 'Up next', insert: key + ':Queue '}]);
        const saved = serialize(query, definition);
        expect(saved).toBe(key + ':Queue');
        config.labels.Queue = 'Later';
        expect(definition.fields[key].format?.('Queue')).toBe('Up next');
        expect(run(rows, parse(saved, definition), definition).items).toEqual([rows[0]]);
        // A raw third-party status can have the same name as the new label.
        const extra = row('Up next');
        const legacy = parse(key + ':"Up next"', definition);
        expect(run([...rows, extra], legacy, definition).items).toEqual([extra]);
        expect(definition.fields[key].format?.('Queue')).toBe('Up next (Queue)');
        expect(parseTyped('status:"Up next"', definition).tokens[0].values).toEqual(['Up next']);
    } finally {dispose(); f.unload();}
});

it.each(['layout', 'plain', 'grade'])('refuses a changed Movie %s setting between opening and submission', async change => {
    const f = createMockApp();
    const settings = {layout: {} as DocumentDefaults, plain: false, grade: true};
    const unbind = bindDocumentDefaults(f.app, () => settings.layout, () => settings.plain, () => settings.grade);
    const writer = new MediaCreationWriter(f.app, 'movie', 'production', () => true);
    try {
        const sheet = movieAddFields(f.app);
        if (change === 'layout') settings.layout.movie = {version: 1, revision: 1, body: '{{ block:summary }}'};
        if (change === 'plain') settings.plain = true;
        if (change === 'grade') settings.grade = false;
        await expect(writer.prepare({...sheet.request({}), medium: 'movie', status: 'Index', today: '2026-05-07',
            metadata: {title: 'Friday'}})).rejects.toThrow(/settings changed/u);
        expect(f.writes).toEqual([]);
    } finally {unbind(); writer.dispose();}
});
