import {expect, it} from 'vitest';
import {automaticCreditChoice, creditQuery, exactCreditChoice, mergeCreditRows} from '../vendor/add-media/credit-match.js';

it('accepts short, lowercase, multiword and international bare names without rewriting them', () => {
    for (const name of ['EA', '2K', 'Cher', '李安', '𐐀𐐀', 'a24', 'J. R. R. Tolkien', 'de la Cruz, Jr.', 'O’Connor', 'Studio  54', 'a'.repeat(120)]) {
        expect(creditQuery('  ' + name + '  ')).toBe(name);
    }
});

it('keeps identifiers, links, unfinished filters and malformed text out of secondary lookups', () => {
    for (const text of [null, 123, '', ' ', '李', 'a.', '5K:', '👋', '123', '１２３', '0-8044-2957-X',
        'ISBN-13 9780321125217', 'isbn:123', 'OL1234W', 'tt1234567', 'nm00010', 'TMDB 42', 'IGDB-11',
        'Steam App 234', 'Steam AppID 123', 'App ID 456', 'app/123', 'steam://run/100', 'https://example.org', 'www.example', 'imdb.com',
        '[[Pinned]]', '^pin', '#tag', 'A Smith genre:', 'actor:"unfinished', '"open', 'year>=2021', 'Lee,',
        'A\nB', 'A\u0000B', 'A\u202eB', 'A\u2028B', 'a'.repeat(121)]) {
        expect(creditQuery(text), String(text)).toBe('');
    }
});

it('chooses only a unique matching provider ID and retains the original candidate', () => {
    const match = Object.freeze({id: 2, name: 'Renée O’Neill‑Lee, Jr.'});
    const text = " renee   o'neill-lee, JR. ";
    expect(exactCreditChoice([{id: 1, name: 'Renée'}, match, {...match}], text)).toBe(match);
    expect(exactCreditChoice([match, {...match, id: 9}], text)).toBeNull();
    for (const name of ['Renée', 'Renée O’Neill‑Lee', 'Renée O’Neill‑Lee Jr.', 'Renée ONeill‑Lee, Jr.', 'Renée O’Neill‑Lee, Jr']) {
        expect(exactCreditChoice([match], name)).toBeNull();
    }
    for (const id of [0, -1, 1.1, Infinity, Number.MAX_SAFE_INTEGER + 1, '2', null]) {
        expect(exactCreditChoice([{...match, id}], text)).toBeNull();
    }
    const quoted = {id: 7, name: 'Studio “A”'};
    expect(exactCreditChoice([quoted], 'studio "a"')).toBe(quoted);
});

it('uses provider rank for partial names but gives a unique exact match priority', () => {
    const first = Object.freeze({id: 1, name: 'Christopher Nolan'});
    const next = {id: 2, name: 'Jonathan Nolan'};
    const exact = {id: 3, name: 'Nolan'};
    const company = {id: 4, name: 'Supergiant Games'};
    expect(automaticCreditChoice([first, next], 'Nolan')).toBe(first);
    expect(automaticCreditChoice([next, first], 'nola')).toBe(next);
    expect(automaticCreditChoice([company, first], 'Nolan')).toBeNull();
    expect(automaticCreditChoice([first, exact], 'Nolan')).toBe(exact);
    expect(automaticCreditChoice([first, exact, {...exact, id: 5}], 'Nolan')).toBeNull();
    for (const text of ['Supergiant', 'Superg', 'supergiant ga']) {
        expect(automaticCreditChoice([company], text)).toBe(company);
    }
});

it('matches normalized word starts and counts Unicode letters and digits for thresholds', () => {
    const row = {id: 7, name: 'Renée O’Neill‑Lee, Jr.'};
    for (const text of [" renee   o'nei ", 'Lee', 'Neill-Lee', 'rene']) {
        expect(automaticCreditChoice([row], text)).toBe(row);
    }
    for (const text of ['Ren', 'née', 'eill', 'Le', "O'Ne", 'Jr.']) {
        expect(automaticCreditChoice([row], text)).toBeNull();
    }
    const studio = {id: 8, name: 'スタジオ ジブリ'};
    expect(automaticCreditChoice([studio], 'ジブリ')).toBe(studio);
    expect(automaticCreditChoice([studio], 'スタジ')).toBeNull();
    const short = {id: 9, name: 'EA'};
    expect(automaticCreditChoice([short], 'EA')).toBe(short);
});

it('refuses ambiguous, unsafe or invalid choices and ignores hidden metadata', () => {
    const row = {id: 1, name: 'Christopher Nolan'};
    const other = {id: 2, name: 'Chris', alias: 'Nolan', known_for: ['Nolan']};
    expect(automaticCreditChoice([other], 'Nolan')).toBeNull();
    expect(automaticCreditChoice([row, {...row}], 'Nolan')).toBe(row);
    expect(automaticCreditChoice([row, {...other, name: 'Chrístopher  NOLAN'}], 'Nolan')).toBeNull();
    for (const id of [0, -1, '1', 1.5, Number.MAX_SAFE_INTEGER + 1]) {
        expect(automaticCreditChoice([{...row, id}, row], 'Nolan')).toBeNull();
    }
    for (const text of ['actor:Nolan', 'nm12345', 'Nolan\n', '[[Nolan]]', '2026', '']) {
        expect(automaticCreditChoice([{id: 1, name: text + ' Studio'}], text)).toBeNull();
    }
    expect(automaticCreditChoice([], 'Nolan')).toBeNull();
});

it.each(['movie', 'tv', 'game'])('keeps leading exact %s hits, three credits, ordinary order and credit tail', kind => {
    const title = kind === 'movie' ? 'title' : 'name';
    const original = kind === 'movie' ? 'original_title' : kind === 'tv' ? 'original_name' : 'name';
    const a = {[title]: 'Lée', id: 1}, b = {[original]: 'Lee', id: 2}, c = {[title]: 'Lee II', id: 3};
    const ordinary = Object.freeze([a, b, c]);
    const credits = Object.freeze([4, 5, 6, 7].map(id => Object.freeze({id, [title]: 'Extra ' + id})));
    const merged = mergeCreditRows(ordinary, credits, 'lee', kind);
    [a, b, ...credits.slice(0, 3), c, credits[3]].forEach((row, index) => expect(merged[index]).toBe(row));
    expect(mergeCreditRows([c, a], credits, 'lee', kind)).toEqual([c, ...credits.slice(0, 3), a, credits[3]]);
    expect(mergeCreditRows([], credits, 'lee', kind)).toEqual(credits);
});

it('prefers the ordinary object even on page two and removes repeat IDs within each source', () => {
    const first = {id: 1, title: 'First'}, later = {id: 2, title: 'Second', existing: {path: 'Second.md'}};
    const copy = {id: 2, title: 'Second', creditLabel: 'Directed by Lee'};
    const extra = {id: 3, title: 'Third'};
    const credits = [{...first}, copy, {...extra, media_type: 'tv'}, extra, {...extra}, {id: 0}, {id: '4'}];
    expect(mergeCreditRows([first], credits, 'Lee', 'movie')).toEqual([first, copy, extra]);
    const merged = mergeCreditRows([first, {...first}, later], credits, 'Lee', 'movie');
    expect(merged).toEqual([first, extra, later]);
    expect(merged[2]).toBe(later);
    const manual = [{title: 'A'}, {title: 'B'}];
    expect(mergeCreditRows(manual, [], 'Lee', 'movie')).toEqual(manual);
});
