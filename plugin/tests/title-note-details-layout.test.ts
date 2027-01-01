import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Component, type TFile} from 'obsidian';
import {mountTitleNoteBody} from '../src/title-note-body';
import {createMockApp, installObsidianDom} from './obsidian-mock';

beforeEach(() => installObsidianDom());
afterEach(() => document.body.replaceChildren());

function fixture(kind: 'movie' | 'book') {
    const m = createMockApp(), root = document.body.createDiv(), scope = new Component();
    const file = m.addFile(kind === 'movie' ? 'Library/Movies/Example.md' : 'Library/Books/Example.md', '## Review\nKeep my prose.') as unknown as TFile;
    const text = '## Review\nKeep my prose.';
    const open = vi.fn(); scope.load();
    const draw = (fields: Record<string, unknown>, genre = true) => mountTitleNoteBody(root, {app: m.app, file, kind, text,
        fm: {Type: kind, ...fields}, current: () => true, scope, includes: block => block === 'details',
        movieGenre: genre ? () => open : undefined});
    const list = () => root.querySelector('dl')!;
    return {m, root, scope, file, text, open, draw, list};
}

function check(list: HTMLDListElement) {
    const pairs = [...list.querySelectorAll(':scope > .title-pair')];
    expect(list.classList.contains('title-pairs-with-link')).toBe(Boolean(list.querySelector('.title-pair a')));
    for (const pair of pairs) {
        expect(pair.classList.contains('title-single-pair')).toBe(pair === list.firstElementChild && !pair.nextElementSibling?.classList.contains('title-pair'));
        const value = pair.querySelector('dd')!;
        expect(value.classList.contains('title-link-value')).toBe(Boolean(value.querySelector('a')));
    }
    for (const value of list.querySelectorAll('.title-genres dd')) {
        expect(value.classList.contains('title-genre-action')).toBe(Boolean(value.querySelector('button')));
    }
    return pairs;
}

it('owns Movie link alignment and actual genre controls with disabled, hidden and unresolved redraws', () => {
    const f = fixture('movie');
    try {
        const date = '2024-02-23', genres = ['Drama', 'Unknown category', 'Mystery'];
        const fields = {'Release Date': date, tmdb_rating: 7.5, tmdb_id: 99, Genres: genres};
        f.draw(fields);
        const original = f.list(), pairs = check(original);
        expect(pairs).toHaveLength(2);
        expect(pairs[0].classList.contains('title-single-pair')).toBe(false);
        expect(pairs[1].querySelector('a')?.getAttribute('href')).toBe('https://www.themoviedb.org/movie/99');
        expect(original.classList.contains('title-pairs-with-link')).toBe(true);
        const [first, unknown, last] = [...original.querySelectorAll('.title-genres dd')];
        expect([first, unknown, last].map(el => el.classList.contains('title-genre-action'))).toEqual([true, false, true]);
        const button = first.querySelector('button')!;
        button.click();
        expect(f.open.mock.calls.map(([name]) => name)).toEqual(['Drama']);
        button.disabled = true; button.click();
        check(original);
        expect(f.open).toHaveBeenCalledTimes(1);
        button.disabled = false; button.hidden = true;
        check(original);
        expect(first.classList.contains('title-genre-action')).toBe(true);
        button.hidden = false;
        f.draw({'Release Date': date, tmdb_rating: 7.5, Genres: genres}, false);
        const next = f.list();
        expect(original.isConnected).toBe(false);
        expect(check(next)).toHaveLength(2);
        expect(next.classList.contains('title-pairs-with-link')).toBe(false);
        expect(next.querySelector('a, button')).toBeNull();
        button.click();
        expect(f.open).toHaveBeenCalledTimes(1);
        f.draw({tmdb_rating: 7.5, tmdb_id: 99, Genres: genres});
        expect(check(f.list())).toHaveLength(1);
        expect(f.list().firstElementChild?.classList.contains('title-single-pair')).toBe(true);
        expect(f.list().classList.contains('title-pairs-with-link')).toBe(true);
        expect(f.m.writes).toEqual([]);
        expect(f.m.texts.get(f.file.path)).toBe(f.text);
    } finally {f.scope.unload();}
    expect(f.root.children).toHaveLength(0);
});

it('distinguishes a single first Book pair before a nonpair, two pairs, and no pair', () => {
    const f = fixture('book');
    try {
        f.draw({Format: 'Paperback', Author: 'An author'});
        let pairs = check(f.list());
        expect(pairs).toHaveLength(1);
        expect(pairs[0].classList.contains('title-single-pair')).toBe(true);
        expect(pairs[0].nextElementSibling?.classList.contains('title-fact')).toBe(true);
        f.draw({Format: 'Paperback', Pages: 100, Author: 'An author'});
        pairs = check(f.list());
        expect(pairs).toHaveLength(2);
        expect(pairs[0].classList.contains('title-single-pair')).toBe(false);
        f.draw({Pages: 100});
        pairs = check(f.list());
        expect(pairs).toHaveLength(1);
        expect(pairs[0].classList.contains('title-single-pair')).toBe(true);
        f.draw({Author: 'An author'});
        expect(check(f.list())).toHaveLength(0);
        expect(f.list().querySelector('.title-single-pair')).toBeNull();
        expect(f.m.writes).toEqual([]);
    } finally {f.scope.unload();}
});
