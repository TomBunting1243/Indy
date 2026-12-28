import {expect, it} from 'vitest';
import {PERSONAL_FIELDS} from '../src/production-edits';
import {defaultMovieCustomization, readMovieCustomization, storedMovieCustomization, validateMovieCustomization} from '../src/movie-customization';
import {applyMovieValues, readMovieValues} from '../src/movie-custom-properties';
import {propertyRegistry} from '../src/property-registry';
import {movieTemplateFields} from '../src/movie-template';

const source = '---\nType: movie\nTitle: Friday\nStatus: Backlog\nBacklog Position: 7\n---\n## Review\nMy own text.';
const configuration = (key: string) => {
    const config = defaultMovieCustomization();
    config.fields.push({key, id: 'choice', type: 'text', ask: true, show: true});
    return config;
};

it('keeps the original note presentation until a fact is explicitly shown or hidden', () => {
    const config = defaultMovieCustomization();
    expect(config.widgets).toMatchObject({runtime: 'default', director: 'default'});
    const switches = {stills:true, playlist:true, genres:true, release:true};
    expect(readMovieCustomization({...config, widgets: switches})).toEqual(config);
    const legacy = {...config, widgets: {...switches, runtime: false, director: true}};
    expect(readMovieCustomization(legacy)?.widgets).toEqual({...config.widgets, director: 'show'});
    expect(legacy.widgets).toEqual({...switches, runtime: false, director: true});
    config.widgets.runtime='hide';
    config.widgets.director='show';
    expect(readMovieCustomization(storedMovieCustomization(config))).toEqual(config);
    for (const invalid of [{runtime:'hidden'}, {director:null}, {stills:'show'}, {unknown:true}]) {
        expect(readMovieCustomization({...config, widgets:{...config.widgets,...invalid}})).toBeUndefined();
    }
});

it('keeps independently owned properties out of Movie customization even when absent from the generated registry', () => {
    for (const key of [...PERSONAL_FIELDS, 'Review Added', 'Year Rank', 'Backlog Position',
        'backlog_POSITION', 'Year-rank', 'Review  added', 'Episode Number', 'ep-3-watched', 'ep_13_favorite']) {
        const config = configuration(key);
        expect(() => applyMovieValues(source, config, {choice: 'overwrite'}), key).toThrow();
        expect(() => validateMovieCustomization(config), key).toThrow();
    }
    for (const row of propertyRegistry) {
        for (const key of [row.key, ...row.aliases]) expect(() => validateMovieCustomization(configuration(key)), key).toThrow();
    }
});

it('gives optional personal fields their own namespace and leaves adjacent native data intact', () => {
    const config = configuration('Party size');
    const fields = movieTemplateFields(config);
    expect(new Set(fields.map(field => field.id)).size).toBe(fields.length);
    expect(fields.at(-1)).toMatchObject({id: 'field.choice', label: 'Party size'});
    expect(applyMovieValues(source, config, {choice: 'Two'})).toBe(source.replace('7\n---','7\nParty size: Two\n---'));
});

it.each(['plex_venue', 'Plex_Companion', 'arr_notes', 'RadaRR_personal', 'sonarr_party',
    'download_status', 'dispatch'])('keeps an unregistered service property %s out of Create, read and Update', key => {
    const original = source.replace('Status:', key + ': mine\nStatus:').replaceAll('\n', '\r\n');
    const config = configuration(key);
    expect(() => applyMovieValues(original, config, {choice:'overwrite'})).toThrow(/reserved/i);
    expect(() => readMovieValues(config, {[key]:'mine'})).toThrow(/reserved/i);
    expect(readMovieCustomization(config)).toBeUndefined();
});

it('refuses oversized field arrays before visiting individual records', () => {
    const config = configuration('Party size');
    let visited = false;
    const fields = Array(33).fill(config.fields[0]);
    Object.defineProperty(fields, '0', {get() {visited = true; return config.fields[0];}});
    expect(readMovieCustomization({...config, fields})).toBeUndefined();
    expect(visited).toBe(false);
});

it('keeps the writing limit in UTF-8 bytes and reserves canonical and default display names', () => {
    const config = defaultMovieCustomization();
    config.template = '😀'.repeat(16384);
    expect(readMovieCustomization(config)).toEqual(config);
    expect(readMovieCustomization({...config, template: config.template + 'x'})).toBeUndefined();
    expect(readMovieCustomization({...config, template: 'x'.repeat(65537)})).toBeUndefined();
    for (const name of ['Ｃompleted','watched','INDEX','Backlog']) {
        expect(readMovieCustomization({...config, labels: {...config.labels, Queue: name}})).toBeUndefined();
    }
});

it.each(['Wikipedia','Wikipedia URL','wikipedia-url','Rotten Tomatoes URL','rt_url'])('reserves linked provider property %s for Library', key => {
    const config = configuration(key);
    expect(() => applyMovieValues(source, config, {choice:'replace'})).toThrow(/reserved/iu);
    expect(() => readMovieValues(config, {[key]:'private'})).toThrow(/reserved/iu);
    expect(readMovieCustomization(config)).toBeUndefined();
});
