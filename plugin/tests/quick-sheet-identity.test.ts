import './quick-sheet-dom-mock';
import {expect, it} from 'vitest';
import {installObsidianDom, TFile} from './obsidian-mock';
import {QuickSheetBody} from '../src/quick-sheet-modal';
import {editorMediaFromFrontmatter} from '../src/editor-media';

it.each([
    ['tv-season', 'The Good Place (Season 1)', '(Season 1)'],
    ['tv-season', 'A very long name for a television show (Season 12)', '(Season 12)'],
    ['tv-season', 'The Good Place', undefined],
    ['movie', 'A movie (Season 1)', undefined],
] as const)('preserves the original %s title and year for %s', (kind, title, suffix) => {
    installObsidianDom();
    const file = new TFile('Test.md') as unknown as import('obsidian').TFile;
    const media = editorMediaFromFrontmatter(file, {Type: kind, Title: title, Year: 2016})!;
    const root = document.createElement('div');
    const body = new QuickSheetBody({file, images: {display: () => ''}} as never, media, {root} as never);
    body.mountIdentity(root);
    expect(root.querySelector('.library-qs-title')?.textContent).toBe(title + ' 2016');
    expect(root.querySelector('.library-qs-season')?.textContent).toBe(suffix);
    expect(media.title).toBe(title);
});

it.each([
    ['movie', 'Up', 2009, true],
    ['movie', 'What We Carried into the Mountains and What We Brought Home Again', 2026, true],
    ['movie', 'Undated', undefined, false],
    ['tv-season', 'The Good Place (Season 1)', 2016, false],
] as const)('reserves a mobile year beside the name only for eligible titles like %s %s', (kind, title, year, split) => {
    installObsidianDom();
    const file = new TFile('Test.md') as unknown as import('obsidian').TFile;
    const media = editorMediaFromFrontmatter(file, {Type: kind, Title: title, Year: year})!;
    const mobile = document.body.classList.contains('is-mobile');
    try {
        for (const phone of [false, true]) {
            document.body.classList.toggle('is-mobile', phone);
            const root = document.createElement('div');
            new QuickSheetBody({file, images: {display: () => ''}} as never, media, {root} as never).mountIdentity(root);
            const heading = root.querySelector('.library-qs-title')!;
            expect(heading.textContent).toBe(title + (year ? ' ' + year : ''));
            expect(heading.querySelector('.library-qs-name')?.textContent).toBe(phone && split ? title : undefined);
            expect(heading.querySelector('.library-qs-name + .library-qs-year')?.textContent).toBe(phone && split ? ' ' + year : undefined);
            expect(heading.querySelector('.library-qs-season')?.textContent).toBe(kind === 'tv-season' ? '(Season 1)' : undefined);
        }
    } finally {
        document.body.classList.toggle('is-mobile', mobile);
    }
});

it('names the Seen Review field separately from its autosave description', async () => {
    installObsidianDom();
    const file = new TFile('Test.md') as unknown as import('obsidian').TFile;
    const media = editorMediaFromFrontmatter(file, {Type: 'movie', Title: 'Test'})!;
    const root = document.createElement('div');
    const app = {vault: {read: async () => '---\nType: movie\n---\n\n## Review\n'}};
    const body = new QuickSheetBody({file, app, actions: {}} as never, media, {root, alive: () => true} as never);
    const row = body.mountReview(root);
    await body.settled();
    const field = row.querySelector('textarea')!;
    expect(field.disabled).toBe(false);
    expect(row.querySelector('.setting-item-name')?.textContent).toBe('Review');
    expect(field.getAttribute('aria-label')).toBe('Review');
    const description = field.getAttribute('aria-describedby');
    expect(row.querySelector('#' + description)?.textContent).toBe('Saves when you leave this field.');
});
