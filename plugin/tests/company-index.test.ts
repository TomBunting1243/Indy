import type {App} from 'obsidian';
import {expect, it, vi} from 'vitest';
import {CompanyIndex} from '../src/credits-widget';

it('indexes company keys once per title in vault order without resolving destinations', () => {
    const games = Array.from({length: 40}, (_, i) => ({
        path: `Library/Video Games/${40 - i}.md`,
        frontmatter: {Type: 'game', Developer: ['[[Studios/Common.md|Studio]]', '[[broken', 'Other, COMMON'], Publisher: 'Common'},
    }));
    const movie = {path: 'Library/Movies/A.md', frontmatter: {Type: 'movie', Distributor: '[[Elsewhere/Common|Other Name]]'}};
    const getMarkdownFiles = vi.fn(() => [...games, movie]);
    const getFirstLinkpathDest = vi.fn(() => null);
    const index = new CompanyIndex({
        vault: {getMarkdownFiles},
        metadataCache: {getFileCache: (file: unknown) => file, getFirstLinkpathDest},
    } as unknown as App);

    const original = index.titlesOf('common');
    expect(original).toEqual(games);
    expect(index.titlesOf('other')).toEqual(games);
    expect(index.titlesOf('studio')).toEqual([]);
    expect(index.titlesOf('[[broken')).toEqual([]);
    expect(getMarkdownFiles).toHaveBeenCalledTimes(1);
    expect(index.titlesOf('common', 'movie')).toEqual([movie]);
    games[0].frontmatter = {Type: 'game', Developer: ['Different'], Publisher: 'Different'};
    index.invalidate();
    expect(index.titlesOf('common')).toEqual(games.slice(1));
    expect(index.titlesOf('different')).toEqual([games[0]]);
    expect(original).toEqual(games);
    expect(getMarkdownFiles).toHaveBeenCalledTimes(3);
    expect(getFirstLinkpathDest).not.toHaveBeenCalled();
});

it('resolves display targets from the requesting file and preserves aliases and misses', () => {
    const getFirstLinkpathDest = vi.fn((target: string, from: string) =>
        from === 'A.md' ? {path: `Local/${target}.md`} : null);
    const index = new CompanyIndex({metadataCache: {getFirstLinkpathDest}} as unknown as App);
    const link = ' [[Folder/Company.md|Studio]] ';
    expect(index.targetOf(link, 'A.md')).toEqual({key: 'company', path: 'Local/Folder/Company.md', name: 'Studio'});
    expect(index.targetOf(link, 'B.md')).toEqual({key: 'company', path: '', name: 'Studio'});
    expect(index.targetOf(' Plain ', 'A.md')).toEqual({key: 'plain', path: 'Local/Plain.md', name: 'Plain'});
    expect(index.targetOf('[[broken', 'A.md')).toBeNull();
    expect(index.targetOf(null, 'A.md')).toBeNull();
    expect(getFirstLinkpathDest.mock.calls).toEqual([['Folder/Company', 'A.md'], ['Folder/Company', 'B.md'], ['Plain', 'A.md']]);
});
