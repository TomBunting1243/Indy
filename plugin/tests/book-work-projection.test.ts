import {createHash} from 'node:crypto';
import type {RequestUrlParam} from 'obsidian';
import {expect, it, vi} from 'vitest';
import {createApi} from '../src/api';
import {bookMatches} from '../src/book-update-source';
import type {LibraryIndex} from '../src/lens-index';
import {lookupBooks} from '../src/list-add-books';
import {ModuleLoader} from '../src/module-loader';
import {createProviders, MemoryProviderCache} from '../src/providers';
import {DEFAULT_SETTINGS} from '../src/settings';
import type {TemplaterCompat} from '../src/templater-compat';
import books from '../vendor/add-media/bookSearchProvider.js';
import {createMockApp} from './obsidian-mock';

const workFields = 'key,title,subtitle,author_name,first_publish_year,cover_i,cover_edition_key,subject';
const fullFields = 'key,title,subtitle,author_name,first_publish_year,publish_date,isbn,cover_i,cover_edition_key,publisher,number_of_pages_median,subject';
const works = [
    {key: '/works/OL9W', title: 'Nine', subtitle: 'Part one', author_name: ['Ada'], first_publish_year: 1901,
        cover_i: 42, cover_edition_key: 'OL1M', subject: ['Stories']},
    {key: '/works/OL1W', title: 'One'},
];
const metadata = {publish_date: ['1991'], isbn: ['0140328726'], publisher: ['Press'], number_of_pages_median: 400};

function fixture() {
    let now = 0;
    const requests: URLSearchParams[] = [];
    const request = async ({url}: RequestUrlParam) => {
        const params = new URL(url).searchParams;
        requests.push(params);
        const docs = params.get('q') === 'Invalid' ? [{key: '/books/OL1M', title: 'Edition'}]
            : params.get('fields') === fullFields ? works.map(row => ({...row, ...metadata})) : works;
        const json = {numFound: docs.length, start: 0, docs};
        return {json, status: 200, headers: {}, text: JSON.stringify(json), arrayBuffer: new ArrayBuffer(0)};
    };
    const clients = createProviders({get: () => null}, () => ({cacheMinutes: {metadata: 5}}),
        {request, cache: new MemoryProviderCache(), now: () => now, sleep: async ms => {now += ms;},
            hash: async text => createHash('sha256').update(text).digest('hex')});
    return {clients, requests};
}

it.each([true, false])('keeps full and work searches separate and reuses each shape (full first %s)', async fullFirst => {
    const {clients: {openLibrary}, requests} = fixture();
    const full = async () => (await openLibrary.search('Nine', {limit: 10})).docs[0];
    const work = async () => (await lookupBooks(openLibrary, 'Nine', null)).map(row => row.id);
    for (const run of fullFirst ? [full, work] : [work, full]) {
        const [a, b] = await Promise.all([run(), run()]);
        expect(b).toEqual(a);
        expect(await run()).toEqual(a);
    }
    expect(await full()).toMatchObject(metadata);
    expect(await work()).toEqual(works.map(row => row.key));
    expect(requests.map(p => p.get('fields'))).toEqual(fullFirst ? [fullFields, workFields] : [workFields, fullFields]);
});

it('passes work searches through the lazy provider bridge without changing constraints or order', async () => {
    const {clients, requests} = fixture();
    const {app} = createMockApp(), loader = new ModuleLoader(app);
    vi.spyOn(loader, 'chunk').mockResolvedValue({createProviders: () => clients});
    const bridge = createApi(app, loader, {on: vi.fn(() => () => {})} as unknown as LibraryIndex,
        {} as TemplaterCompat, () => DEFAULT_SETTINGS);
    try {
        const {providers} = bridge.api;
        const add = books({}, {user: {addProviders: () => providers}});
        const rows = await add.search('Nine', {limit: 60, openLibraryOnly: true, constraints: [{key: 'publisher', values: ['Press']}]});
        expect(rows.items).toMatchObject([{rank: 0, volumeInfo: {subtitle: 'Part one', categories: ['Stories']}}, {rank: 1, volumeInfo: {title: 'One'}}]);
        expect(await bookMatches(providers.openLibrary, 'Nine')).toMatchObject([{title: 'Nine', published: '1901'}, {title: 'One'}]);
        expect(requests.map(p => Object.fromEntries(p))).toEqual([
            {q: 'Nine publisher:"Press"', page: '1', limit: '60', fields: workFields},
            {q: 'Nine', page: '1', limit: '12', fields: workFields},
        ]);
    } finally {bridge.dispose();}
});

it('rejects malformed work results before caching', async () => {
    const {clients, requests} = fixture();
    for (let i = 0; i < 2; i++) await expect(lookupBooks(clients.openLibrary, 'Invalid', null)).rejects.toMatchObject({code: 'payload'});
    expect(requests).toHaveLength(2);
});
