import {beforeEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {createMockApp, installObsidianDom, Notice} from './obsidian-mock';
import {renderYearWrap} from '../src/year-wrap-view';
import {libraryPageBytes} from '../src/library-pages';
import type {CandidateLine} from '../src/year-wrap-model';

const toast = vi.hoisted(() => vi.fn());
vi.mock('../src/undo-toast', async original => ({...await original<object>(), undoToast: toast}));
let picker: {emptyStateText: string; getSuggestions(query: string): CandidateLine[]; renderSuggestion(line: CandidateLine, el: HTMLElement): void; onChooseSuggestion(line: CandidateLine): void; onClose(): void};
vi.mock('../src/mobile-sheet', async original => ({...await original<object>(), MobileSuggestModal: class {
    modalEl = document.createElement('div'); inputEl = document.createElement('input');
    constructor(public app: unknown) {}
    setPlaceholder() {}
    open() {picker = this as unknown as typeof picker; picker.getSuggestions('');}
    onClose() {}
}}));
installObsidianDom();
beforeEach(() => {document.body.empty(); toast.mockClear(); Notice.shown.length = 0;});

const quote = 'A long and very funny little film.';
async function fixture(folder = 'Screen/Films') {
    const m = createMockApp(), before = '\uFEFF' + libraryPageBytes(2025).replace('cssclasses:', '# Keep this\ncssclasses:').replaceAll('\n','\r\n') + 'My notes.\r\n';
    const page = m.addFile('Library/Your 2025.md', before), movie = m.addFile(folder + '/Film.md', '## Review\n' + quote);
    const frontmatter = {Rating: 'A', 'Date Completed': '2025-03-12', Status: 'Completed'};
    const rows = {movie: [{file: movie as unknown as TFile, frontmatter, title: 'Film', year: '2025'}], tv: [], book: [], game: []};
    const root = document.body.createDiv(), scope = {generation: 1};
    const draw = () => renderYearWrap(root, page as unknown as TFile, {year: 2025}, {app: m.app, cover: () => '', rows: () => rows, canOpen: () => scope.generation === 1});
    draw();
    root.querySelector<HTMLButtonElement>('.library-wrap-line button')!.click();
    await vi.waitFor(() => expect(picker.getSuggestions('')[0]?.line).toBe(quote));
    const picked = picker.getSuggestions('')[0];
    const choose = async () => {
        picker.onClose();
        picker.onChooseSuggestion(picked);
        await vi.waitFor(() => expect(Notice.shown.length + toast.mock.calls.length).toBeGreaterThan(0));
    };
    return {...m, page, movie, scope, before, choose, draw, rows};
}

it.each(['scope', 'source replacement', 'move', 'review', 'recap', 'page replacement', 'redraw', 'removed finish', 'during process'])('refuses a stale choice after %s', async reason => {
    const m = await fixture();
    if (reason === 'scope') m.scope.generation++;
    if (reason === 'source replacement') m.addFile(m.movie.path, m.texts.get(m.movie.path)!);
    if (reason === 'move') m.movie.path = 'Elsewhere/Film.md';
    if (reason === 'review') m.texts.set(m.movie.path, '## Review\nCompletely different words.');
    if (reason === 'recap') m.texts.set(m.page.path, m.before + 'Competing edit');
    if (reason === 'page replacement') m.addFile(m.page.path, m.before);
    if (reason === 'redraw') m.draw();
    if (reason === 'removed finish') m.rows.movie.length = 0;
    if (reason === 'during process') {
        const process = m.raw.vault.process;
        m.raw.vault.process = (file, change) => {m.scope.generation++; return process(file, change);};
    }
    const original = new Map(m.texts);
    await m.choose();
    expect(m.writes).toEqual([]);
    expect(m.texts).toEqual(original);
    expect(toast).not.toHaveBeenCalled();
});

it.each(['Library/Movies', 'Screen/Films'])('preserves unrelated text and supports exact Undo from %s', async folder => {
    const m = await fixture(folder);
    await m.choose();
    const changed = m.texts.get(m.page.path)!;
    expect(changed).toContain(quote);
    expect(changed).toContain('[[' + folder + '/Film|Film]]');
    expect(changed.replace(/^Favourite Line.*\r\n/gmu, '')).toBe(m.before);
    await toast.mock.calls[0][1]();
    expect(m.texts.get(m.page.path)).toBe(m.before);
});

it('refuses Undo when another edit follows the save', async () => {
    const m = await fixture();
    await m.choose();
    const newer = m.texts.get(m.page.path) + 'Another edit.';
    m.texts.set(m.page.path, newer);
    await expect(toast.mock.calls[0][1]()).rejects.toThrow();
    expect(m.texts.get(m.page.path)).toBe(newer);
});

it('stops before the next review when a pending read outlives its assignment', async () => {
    const m = createMockApp(), page = m.addFile('Library/Your 2025.md', libraryPageBytes(2025));
    const movie = ['A', 'B'].map(title => ({title, year: '2025', frontmatter: {Rating: 'A', 'Date Completed': '2025-03-12', Status: 'Completed'},
        file: m.addFile('Screen/' + title + '.md', '## Review\n' + quote) as unknown as TFile}));
    let active = true;
    const read = vi.spyOn(m.raw.vault, 'cachedRead').mockImplementationOnce(async () => {active = false; return '## Review\n' + quote;});
    const root = document.body.createDiv();
    renderYearWrap(root, page as unknown as TFile, {}, {app: m.app, rows: () => ({movie, tv: [], book: [], game: []}), cover: () => '', canOpen: () => active});
    root.querySelector<HTMLButtonElement>('.library-wrap-line button')!.click();
    await vi.waitFor(() => expect(picker.emptyStateText).toContain('Reopen'));
    expect(read).toHaveBeenCalledTimes(1);
    expect(picker.getSuggestions('')).toEqual([]);
    picker.onClose();
    expect(root.querySelector('.library-wrap-line')).not.toBeNull();
});

it('keeps an empty year local to its page and original sources', async () => {
    const m = createMockApp(), page = m.addFile('Library/Your 2025.md', libraryPageBytes(2025));
    const root = document.body.createDiv();
    const draw = (el: HTMLElement, title: string) => renderYearWrap(el, page as unknown as TFile, {}, {
        app: m.app, cover: () => '', rows: () => ({tv: [], book: [], game: [], movie: [{
            title, year: '2025', frontmatter: {Rating: 'A', 'Date Completed': '2025-03-12', Status: 'Completed'},
            file: m.addFile('Screen/' + title + '.md', title === 'Empty' ? '' : '## Review\n' + quote) as unknown as TFile,
        }]}),
    });
    draw(root, 'Empty');
    root.querySelector<HTMLButtonElement>('.library-wrap-line button')!.click();
    await vi.waitFor(() => expect(picker.emptyStateText).toBe('No lines from 2025'));
    picker.onClose();
    expect(root.querySelector('.library-wrap-line')).toBeNull();
    const other = document.body.createDiv();
    draw(other, 'New');
    draw(root, 'New');
    for (const el of [root, other]) expect(el.querySelector('.library-wrap-line')).not.toBeNull();
});

it('distinguishes identical lines from a same-named movie and book in the recap picker', async () => {
    const m = createMockApp(), page = m.addFile('Library/Your 2025.md', libraryPageBytes(2025));
    const sentence = 'I keep coming back to that final scene.';
    const source = (folder: string, date: string) => ({
        title: 'Little Women', year: '', frontmatter: {Status: 'Completed', 'Date Completed': date},
        file: m.addFile(folder + '/Little Women.md', '## Review\n' + sentence) as unknown as TFile
    });
    const film = source('Screen', '2025-12-14'), book = source('Shelf', '2025-11-03');
    const root = document.body.createDiv(), read = vi.spyOn(m.raw.vault, 'cachedRead');
    renderYearWrap(root, page as unknown as TFile, {}, {
        app: m.app, rows: () => ({movie: [film], book: [book], tv: [], game: []}), cover: () => ''
    });
    root.querySelector<HTMLButtonElement>('.library-wrap-line button')!.click();
    await vi.waitFor(() => expect(picker.getSuggestions('')).toHaveLength(2));
    const labels = picker.getSuggestions('').map(entry => {
        const option = document.createElement('div');
        picker.renderSuggestion(entry, option);
        expect(option.querySelector('.library-wrap-line-sentence')?.textContent).toBe(sentence);
        return option.querySelector('.library-wrap-line-title')?.textContent;
    });
    expect(labels).toEqual(['Little Women · Movie · 14 Dec', 'Little Women · Book · 3 Nov']);
    expect(picker.getSuggestions('movie 14 Dec').map(line => line.path)).toEqual([film.file.path]);
    expect(picker.getSuggestions('book 3 Nov')).toEqual([{path: book.file.path, title: book.title, line: sentence}]);
    expect(read).toHaveBeenCalledTimes(2);
    expect(m.writes).toEqual([]);
    picker.onClose();
});

it('uses a release year and then the exact path only for indistinguishable recap sources', async () => {
    const m = createMockApp(), page = m.addFile('Library/Your 2025.md', libraryPageBytes(2025));
    const movie = [1933, 2019, 2019].map((year, i) => ({
        title: 'Little Women', year, frontmatter: {Status: 'Completed', 'Date Completed': '2025-12-14'},
        file: m.addFile('Screen/' + i + '/Little Women.md', '## Review\n' + quote + ' Another wonderful little moment to remember.') as unknown as TFile
    }));
    const root = document.body.createDiv(), read = vi.spyOn(m.raw.vault, 'cachedRead');
    renderYearWrap(root, page as unknown as TFile, {}, {
        app: m.app, rows: () => ({movie, book: [], tv: [], game: []}), cover: () => ''
    });
    root.querySelector<HTMLButtonElement>('.library-wrap-line button')!.click();
    await vi.waitFor(() => expect(picker.getSuggestions('')).toHaveLength(6));
    const subtitles = picker.getSuggestions('funny').map(line => {
        const row = document.createElement('div');
        picker.renderSuggestion(line, row);
        return row.querySelector('.library-wrap-line-title')?.textContent;
    });
    expect(subtitles).toEqual([
        'Little Women · Movie · 14 Dec · 1933',
        'Little Women · Movie · 14 Dec · 2019 · Screen/1/Little Women.md',
        'Little Women · Movie · 14 Dec · 2019 · Screen/2/Little Women.md'
    ]);
    expect(picker.getSuggestions('2019 Screen/2 funny').map(line => line.path)).toEqual([movie[2].file.path]);
    expect(read).toHaveBeenCalledTimes(3);
    expect(m.writes).toEqual([]);
    picker.onClose();
});
