import {bindWidgetActions} from '../src/widget-actions';
import type LibraryPlugin from '../src/main';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {App, Editor, EditorPosition, EditorSuggestContext, TFile} from 'obsidian';
import {createMockApp, installObsidianDom, TFile as MockFile, TFolder as MockFolder} from './obsidian-mock';
import {LibraryEditorSuggest, libraryLink, lensSuggestions, lensTrigger, linkingTrigger, rankLibraryRows, type IndexedSuggestionRow, type LibraryEditorSuggestion, type SuggestionIndex} from '../src/editor-suggest';

vi.mock('obsidian', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    class EditorSuggest {
        context: EditorSuggestContext | null = null;
        containerEl = document.createElement('div');
        instructions: unknown[] = [];
        closed = 0;
        constructor(public app: App) {}
        setInstructions(instructions: unknown[]) {this.instructions = instructions;}
        trigger(cursor: EditorPosition, editor: Editor, file: TFile | null) {
            const owner = this as unknown as {onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): unknown};
            return owner.onTrigger(cursor, editor, file);
        }
        close() {this.closed++;}
    }
    return {...actual, EditorSuggest};
});
installObsidianDom();
afterEach(() => vi.useRealTimers());
function entry(title: string, mtime = 1, medium: IndexedSuggestionRow['medium'] = 'movie', fm: Record<string, unknown> = {}): IndexedSuggestionRow {
    const folder = {movie: 'Movies', tv: 'TV', book: 'Books', game: 'Video Games'}[medium];
    const file = new MockFile(`Library/${folder}/${title}.md`); file.stat.mtime = mtime;
    return {medium, row: {file: file as unknown as TFile, title, year: 1995, frontmatter: {...fm}, status: fm.Status ?? 'Queue'}};
}
function editor(text: string) {
    const lines = text.split('\n'), replaceRange = vi.fn();
    return {lines, replaceRange, value: {getLine: (i: number) => lines[i], lineCount: () => lines.length, replaceRange} as unknown as Editor, cursor: {line: lines.length - 1, ch: lines.at(-1)!.length}};
}
function fixture(rows: IndexedSuggestionRow[], mobile = false) {
    const h = createMockApp(); Object.assign(h.raw.workspace, {containerEl: document.createElement('div')});
    const listeners = new Set<(paths: string[]) => void>();
    const index = {isReady: true, readwise: vi.fn(() => {throw new Error('Attempted to access Reader');}), rows: vi.fn(medium => rows.filter(row => row.medium === medium).map(row => row.row)), on: (_name, fn) => {listeners.add(fn); return () => {listeners.delete(fn);};}} satisfies SuggestionIndex & {readwise: unknown};
    const previewRows = vi.fn(() => [] as IndexedSuggestionRow[]);
    const images = {display: vi.fn(() => 'resource:cover')};
    const view = new LibraryEditorSuggest(h.app, index, {isMobile: () => mobile, previewRows, images});
    function query(text = '@he') {
        const e = editor(text), t = view.onTrigger(e.cursor, e.value, null)!;
        const context = {...t, editor: e.value, file: rows[0]?.row.file} as EditorSuggestContext; view.context = context;
        return {e, t, suggestions: view.getSuggestions(context)};
    }
    return {...h, index, listeners, previewRows, images, view, query, changed: (paths = rows.map(entry => entry.row.file.path)) => listeners.forEach(fn => fn(paths))};
}

it('stops after filling the kind limit and checks later kinds again when the filter narrows', () => {
    const series = entry('The Night Show', 1, 'tv');
    const title = vi.fn(() => series.row.title);
    Object.defineProperty(series.row.frontmatter, 'Title', {get: title});
    const {view} = fixture([entry('The Day'), entry('The Night'), series, entry('The Evening', 1, 'tv')]);
    try {
        view.prime();
        title.mockClear();
        const titles = (query: string, limit: number) =>
            view.searchAll(query, limit).map(item => item.kind === 'link' ? item.row.title : '');
        expect(titles('kind:movie,movie,tv the', 2)).toEqual(['The Day', 'The Night']);
        expect(title).not.toHaveBeenCalled();
        expect(titles('kind:movie,tv the n', 2)).toEqual(['The Night', 'The Night Show']);
        expect(title).toHaveBeenCalled();
        expect(titles('kind:tv,movie', 3)).toEqual(['The Night Show', 'The Evening', 'The Day']);
        expect(titles('kind:movie,tv', 0)).toEqual([]);
        expect(titles('kind:movie,tv', -1)).toEqual(['The Day']);
    } finally {view.dispose();}
});

    it('uses plural book credits as a fallback for Search and @ links', () => {
        const plural = {Authors: ['[[People/Writer|Sample Writerly]]']};
        const book = entry('Sample Book', 1, 'book', plural);
        const h = fixture([book, entry('Other', 2, 'book', {...plural, Author: 'Someone Else'}), entry('Movie', 3, 'movie', plural)]);
        try {
            for (const query of ['writerly', 'kind:book writerly', 'kind:book author:"Sample Writerly"']) {
                expect(h.view.searchAll(query).map(hit => hit.row.title)).toEqual(['Sample Book']);
            }
            const {e, t, suggestions} = h.query('@Writerly');
            expect(suggestions).toHaveLength(1);
            h.view.selectSuggestion(suggestions[0], new KeyboardEvent('keydown', {key: 'Enter'}));
            expect(e.replaceRange).toHaveBeenCalledWith('[[Library/Books/Sample Book.md|Sample Book]]', t.start, t.end);
        } finally {h.view.dispose();}
    });
describe('Review grade searches', () => {
    it.each(['movie', 'tv', 'book', 'game'] as const)('matches the %s review control, saved query and global search', async medium => {
        const {gradeQuery, renderReviewLine, reviewFacts} = await import('../src/review-line');
        const {parse, run, serialize} = await import('../src/lens');
        const {schema} = await import('../src/media-lens-schemas');
        const records = ['A-', 'A', 91, undefined].map((Rating, i) => entry('Title ' + i, i, medium, {Rating, 'IGDB Rating': i ? 91 : 72}));
        const h = fixture(records);
        try {
            const host = document.createElement('div'), open = vi.fn();
            renderReviewLine(host, reviewFacts({Rating: 'A-'}, medium === 'tv' ? 'tv-show' : medium), open);
            host.querySelector('button')!.click();
            const query = gradeQuery(medium, 'A-');
            expect(open).toHaveBeenCalledWith(query);
            expect(h.view.searchAll(query).map(result => result.row.title)).toEqual(['Title 0']);
            const definition = schema(medium);
            const saved = serialize(parse(query.slice(query.indexOf(' ') + 1), definition), definition);
            expect(run(records.map(item => item.row), parse(saved, definition), definition).items).toEqual([records[0].row]);
            if (medium === 'game') expect(h.view.searchAll('kind:game rating:>=90').map(hit => hit.row.title)).toEqual(['Title 1', 'Title 2', 'Title 3']);
        } finally {h.view.dispose();}
    });
});

it('keeps scoped completions inside the current index even with a legacy preview host', () => {
    const h = fixture([entry('Helm'), entry('Here'), entry('Hero', 1, 'movie', {jack_preview_of: 'Other.md'})]);
    Object.assign(h.index, {scopedFolderPath: () => 'Library/Movies', isScopedMember: (_medium: string, file: TFile) => file.basename !== 'Here'});
    h.previewRows.mockReturnValue([entry('Hearth')]);
    expect(h.query('@he').suggestions).toHaveLength(1);
    expect(h.previewRows).not.toHaveBeenCalled();
    Object.assign(h.index, {scopedFolderPath: () => null});
    expect(h.query('@he').suggestions).toHaveLength(0);
    h.view.dispose();
});

describe('plain credit search', () => {
    it('keeps the full studio name and reason for a scalar Developer containing a comma', () => {
        const h = fixture([entry('Example', 1, 'game', {Developer: 'A, Inc.'})]);
        try {
            expect(h.view.searchAll('A Inc')).toMatchObject([{row: {title: 'Example'}, credit: {role: 'Developer', name: 'A, Inc.'}}]);
        } finally {h.view.dispose();}
    });

    it('ranks every title tier first, then returns each matching note once and keeps terms together', () => {
        const h = fixture([
            entry('Beyond', 20, 'movie', {Director: 'Someone Else', Starring: ['One', 'Two', 'Three', 'José Silva', 'José Silva']}),
            entry('Across', 30, 'movie', {Director: 'José Santos', Starring: ['Maria Silva']}),
            entry('About Jose Silva', 3), entry('Jose Silva Story', 2), entry('Jose Silva', 1, 'movie', {Director: 'José Silva'}),
            entry('Series', 10, 'tv', {'Created By': 'José Silva'}),
        ]);
        try {
            const hits = h.view.searchAll('jose silva');
            expect(hits.map(hit => hit.row.title)).toEqual(['Jose Silva', 'Jose Silva Story', 'About Jose Silva', 'Beyond', 'Series']);
            expect(hits.slice(0, 3).every(hit => !hit.credit)).toBe(true);
            expect(hits[3].credit).toEqual({role: 'Starring', name: 'José Silva'});
            expect(h.view.searchAll('sil jo', 1, 'tv').map(hit => hit.row.title)).toEqual(['Series']);
            expect(h.view.searchAll('jose silva', 3)).toEqual(hits.slice(0, 3));
        } finally {h.view.dispose();}
    });

    it('matches short words, initials and prefixes without broad single-letter or two-letter queries', () => {
        const h = fixture([
            entry('Alpha', 1, 'book', {Author: 'J. K. Rowling'}),
            entry('Beta', 2, 'movie', {Starring: ['Jet Li']}),
            entry('Gamma', 3, 'movie', {Director: 'Li Na'}),
            entry('Delta', 4, 'movie', {Director: 'Lily Jones'}),
        ]);
        try {
            const titles = (query: string) => h.view.searchAll(query).map(hit => hit.row.title);
            expect(titles('J. K. Row')).toEqual(['Alpha']);
            expect(titles('Jet Li')).toEqual(['Beta']);
            expect(titles('Li Na')).toEqual(['Gamma']);
            expect(titles('Li')).toEqual(['Gamma', 'Beta']);
            expect(titles('Lil')).toEqual(['Delta']);
            expect(titles('L')).toEqual([]);
        } finally {h.view.dispose();}
    });

    it.each([
        ['movie', 'Director', 'Directed by'], ['movie', 'Writer', 'Writing credit ·'], ['movie', 'Starring', 'Cast ·'],
        ['tv', 'Director', 'Director ·'], ['tv', 'Writer', 'Writing credit ·'], ['tv', 'Starring', 'Cast ·'],
        ['tv', 'Created By', 'Created by'], ['book', 'Author', 'By'], ['game', 'Developer', 'Developed by'],
    ] as const)('shows a text-only %s %s reason only on credit search rows', (medium, role, label) => {
        const h = fixture([entry('Example', 1, medium, {Director: 'Someone Else', [role]: 'Alex <b>Sample</b>'})]);
        try {
            const render = (hit: LibraryEditorSuggestion, art: 'search' | 'cover') => {
                const el = document.createElement('div');
                h.view.renderSuggestion(hit, el, art);
                return el.querySelector('.library-editor-suggest-meta')!;
            };
            const [hit] = h.view.searchAll('alex');
            const meta = render(hit, 'search');
            expect(meta.textContent).toContain(' · ' + label + ' Alex <b>Sample</b>');
            expect(meta.querySelector('b')).toBeNull();
            expect(meta.textContent).not.toContain('Someone Else');
            expect(render(h.view.searchAll('example')[0], 'search').textContent).not.toContain(label + ' Alex');
            expect(render(h.view.searchAll('kind:' + medium)[0], 'search').textContent).not.toContain(label + ' Alex');
            const {suggestions, e, t} = h.query('@alex');
            expect(render(suggestions[0], 'cover').textContent).not.toContain('Alex');
            h.view.selectSuggestion(suggestions[0], new KeyboardEvent('keydown', {key: 'Enter'}));
            expect(e.replaceRange).toHaveBeenCalledWith(libraryLink(hit.row), t.start, t.end);
        } finally {h.view.dispose();}
    });

    it('rebuilds credits after a media change and keeps each result reason independent', () => {
        const film = entry('Example', 1, 'movie', {Writer: 'Ada Brown', Director: 'Terry Green'});
        const h = fixture([film]);
        try {
            const [first] = h.view.searchAll('brown');
            expect(h.view.searchAll('green')[0].credit?.name).toBe('Terry Green');
            expect(first.credit?.name).toBe('Ada Brown');
            film.row.frontmatter.Writer = 'Mia Black';
            h.changed(['Journal.md']);
            expect(h.view.searchAll('black')).toEqual([]);
            h.changed();
            expect(h.view.searchAll('brown')).toEqual([]);
            expect(h.view.searchAll('black')[0].credit?.name).toBe('Mia Black');
        } finally {h.view.dispose();}
    });
});

describe('on-demand saved credits', () => {
    it.each([['tv', '李', '李安'], ['movie', 'J. K.', 'J. K. Simmons']] as const)(
        'requests short kind:%s text %s on a cold index and returns the same hits after warming',
        (medium, text, name) => {
            const item = entry('Example', 1, medium), h = fixture([item]);
            const query = 'kind:' + medium + ' ' + text;
            let ready = false;
            const ensureSearchCredits = vi.fn();
            Object.assign(h.index, {ensureSearchCredits, isSearchCreditsPending: (key: string) => key === medium && !ready});
            const titles = () => h.view.searchAll(query).map(hit => hit.row.title);
            const refresh = vi.fn(titles);
            const stop = h.view.watchLibraryScope(refresh, () => query);
            try {
                expect(h.view.searchAll(text)).toEqual([]);
                expect(ensureSearchCredits).not.toHaveBeenCalled();
                expect(titles()).toEqual([]);
                expect(ensureSearchCredits.mock.calls).toEqual([[medium]]);
                expect(h.view.searchPending(query)).toBe(true);
                Object.assign(item.row, {bodyCredits: [{role: 'Starring', name}]});
                ready = true;
                h.changed();
                expect(refresh).toHaveLastReturnedWith(['Example']);
                expect(h.view.searchPending(query)).toBe(false);
                expect(titles()).toEqual(['Example']);
            } finally {stop(); h.view.dispose();}
        });

    it('refreshes the latest query on first and last settlement without losing immediate hits', () => {
        const film = entry('North'), series = entry('East', 1, 'tv');
        const h = fixture([film, series, entry('Taylor'), entry('West', 1, 'movie', {Director: 'Taylor Hill'})]);
        const started = new Set<string>(), pending = new Set<string>();
        let revision = 0, query = '';
        Object.assign(h.index, {
            ensureSearchCredits(medium: string) {
                if (started.has(medium)) return;
                started.add(medium);
                pending.add(medium);
            },
            isSearchCreditsPending: (medium: string) => pending.has(medium),
        });
        Object.defineProperty(h.index, 'searchCreditsRevision', {get: () => revision});
        const titles = () => h.view.searchAll(query).map(hit => hit.row.title);
        const refresh = vi.fn(() => titles());
        const stop = h.view.watchLibraryScope(refresh, () => query);
        try {
            h.view.prime();
            expect(started.size).toBe(0);
            query = 'tay';
            expect(titles()).toEqual(['Taylor', 'West']);
            query = 'taylor';
            expect(titles()).toEqual(['Taylor', 'West']);
            expect([...started]).toEqual(['movie', 'tv']);
            expect(h.view.searchPending(query)).toBe(true);
            expect(h.view.searchPending('kind:movie year:2020')).toBe(false);
            expect(h.view.searchPending('kind:book Taylor')).toBe(false);
            Object.assign(film.row, {bodyCredits: [{role: 'Starring', name: 'Taylor Lane'}]});
            pending.delete('movie');
            revision++;
            h.changed([]);
            expect(refresh).toHaveBeenCalledWith(false);
            expect(refresh).toHaveLastReturnedWith(['Taylor', 'North', 'West']);
            expect(h.view.searchPending('kind:movie Taylor')).toBe(false);
            expect(h.view.searchPending(query)).toBe(true);
            query = 'lane';
            pending.delete('tv');
            revision++;
            h.changed([]);
            expect(refresh).toHaveLastReturnedWith(['North']);
            expect(h.view.searchPending(query)).toBe(false);
            h.changed([]);
            expect(refresh).toHaveBeenCalledTimes(2);
            Object.assign(film.row, {bodyCredits: []});
            h.changed([film.row.file.path]);
            expect(refresh).toHaveLastReturnedWith([]);
            expect(refresh).toHaveBeenCalledTimes(3);
        } finally {stop(); h.view.dispose();}
    });

    it('only requests eligible media for searchable text, never for idle, editor links or filter-only queries', () => {
        const h = fixture([entry('North'), entry('East', 1, 'tv')]);
        const ensureSearchCredits = vi.fn();
        Object.assign(h.index, {ensureSearchCredits});
        try {
            h.view.prime();
            h.query('@north');
            for (const query of ['', ' ', 'A', 'J. K.', 'kind:tv', 'kind:movie year:2020', 'kind:book,game Alex']) h.view.searchAll(query);
            h.view.searchAll('Alex', 20, 'book');
            h.view.searchAll('kind:movie Alex', 20, 'tv');
            expect(ensureSearchCredits).not.toHaveBeenCalled();
            h.view.searchAll('kind:tv Alex');
            h.view.searchAll('Li', 20, 'movie');
            h.view.searchAll('kind:movie year:2020 Alex');
            expect(ensureSearchCredits.mock.calls).toEqual([['tv'], ['movie'], ['movie']]);
            Object.assign(h.index, {scopedFolderPath: (medium: string) => medium === 'movie' ? null : 'Library/TV'});
            h.view.searchAll('Alex');
            expect(ensureSearchCredits).toHaveBeenCalledTimes(4);
            expect(ensureSearchCredits).toHaveBeenLastCalledWith('tv');
        } finally {h.view.dispose();}
    });
});

describe('editor suggestion triggers', () => {
    it.each(['writer.example.org', 'writer@example.org'])('reads only the current line when continuing prose after %s', address => {
        const {view} = fixture([]);
        const {lines, value} = editor(Array(5000).fill('Journal entry').join('\n'));
        lines[2] = `Contact ${address}, then `;
        const reads = vi.spyOn(value, 'getLine');
        try {
            const counts = [];
            for (const letter of 'next') {
                lines[2] += letter;
                reads.mockClear();
                expect(view.onTrigger({line: 2, ch: lines[2].length}, value, null)).toBeNull();
                counts.push(reads.mock.calls.length);
                expect(reads.mock.calls[0]).toEqual([2]);
            }
            expect(counts).toEqual([1, 1, 1, 1]);
        } finally {view.dispose();}
    });

    it('replaces only the title query after an email', () => {
        const h = fixture([entry('Heat'), entry('Moon')]);
        const before = 'Contact writer@example.org, then next ';
        try {
            const {e, suggestions} = h.query(before + '@he');
            expect(suggestions).toMatchObject([{kind: 'link', row: {title: 'Heat'}}]);
            h.view.selectSuggestion(suggestions[0], new KeyboardEvent('keydown', {key: 'Enter'}));
            expect(e.replaceRange).toHaveBeenCalledWith('[[Library/Movies/Heat.md|Heat]]', {line: 0, ch: before.length}, e.cursor);
        } finally {h.view.dispose();}
    });

    it('checks the prefix at the cursor and respects composition and Markdown context', () => {
        const {view} = fixture([]);
        try {
            for (const text of ['@h', '\\@he', '[[note|@he', '[see @he', '```ts\n@he']) {
                const e = editor(text);
                expect(view.onTrigger(e.cursor, e.value, null)).toBeNull();
            }
            const e = editor('See @東京, later');
            const cursor = {line: 0, ch: 7};
            document.dispatchEvent(new Event('compositionstart'));
            expect(view.onTrigger(cursor, e.value, null)).toBeNull();
            document.dispatchEvent(new Event('compositionend'));
            expect(view.onTrigger(cursor, e.value, null)).toMatchObject({kind: 'link', query: '東京'});
        } finally {view.dispose();}
    });

    it('uses lens metadata below the cursor even without a link query', () => {
        const {view} = fixture([]);
        const e = editor('```library\nlens: sta\nmedium: movie\ntype: lens\n```');
        try {
            expect(view.onTrigger({line: 1, ch: 9}, e.value, null)).toMatchObject({kind: 'lens', medium: 'movie', query: 'sta'});
        } finally {view.dispose();}
    });
});

const openControls = vi.hoisted(() => vi.fn());
vi.mock('../src/movie-custom-editor', () => ({openMovieCustomization: openControls}));

function popup(mobile = false) {
    vi.useFakeTimers();
    openControls.mockClear();
    const h = fixture([entry('Heat')], mobile);
    Object.assign(h.app.workspace, {iterateAllLeaves() {}, on() {}, offref() {}});
    const release = bindWidgetActions({app: h.app, runtimeReady: true, settings: {}} as LibraryPlugin);
    const root = document.body.createDiv({cls: 'suggestion-container'});
    const list = root.createDiv({cls: 'suggestion', attr: {role: 'listbox'}});
    const instructions = root.createDiv({cls: 'prompt-instructions', text: 'Enter to link'});
    const updatePosition = vi.fn();
    Object.assign(h.view, {containerEl: undefined, suggestEl: root, updatePosition});
    return {...h, root, list, instructions, updatePosition, cleanup() {h.view.dispose(); release(); root.remove();}};
}

describe('link suggestion controls', () => {
    it('opens from the native footer without inserting a link and then closes the popup', async () => {
        const h = popup();
        try {
            const {e} = h.query();
            vi.runAllTimers();
            const button = h.instructions.querySelector<HTMLButtonElement>('button.library-customize')!;
            expect(button).toBeTruthy();
            expect(h.list.querySelector('button')).toBeNull();
            expect(h.updatePosition).toHaveBeenCalledWith(true);
            expect(button.dispatchEvent(new MouseEvent('mousedown', {cancelable: true}))).toBe(false);
            button.click();
            await vi.waitFor(() => expect(openControls).toHaveBeenCalledTimes(1));
            expect(openControls.mock.calls[0][4].widget).toEqual({id: 'link-suggestions', scope: 'library'});
            expect(e.replaceRange).not.toHaveBeenCalled();
            expect(h.view).toMatchObject({closed: 1});
            expect(button.isConnected).toBe(false);
            expect(h.instructions.textContent).toBe('Enter to link');
        } finally {h.cleanup();}
    });

    it('drops pending and mounted actions when @he becomes @h, including a click awaiting import', async () => {
        const h = popup(true);
        try {
            const erase = () => {
                const e = editor('@h');
                expect(h.view.onTrigger(e.cursor, e.value, null)).toBeNull();
                h.view.close();
            };
            h.query();
            erase();
            vi.runAllTimers();
            expect(h.root.querySelector('button')).toBeNull();
            h.query();
            vi.runAllTimers();
            const button = h.root.querySelector('button')!;
            expect(button.parentElement?.parentElement).toBe(h.root);
            expect(button.parentElement).not.toBe(h.list);
            expect(button.parentElement).not.toBe(h.instructions);
            button.click();
            erase();
            expect(h.root.children).toHaveLength(2);
            h.instructions.append(button);
            button.click();
            await vi.runAllTimersAsync();
            expect(openControls).not.toHaveBeenCalled();
        } finally {h.cleanup();}
    });

    it('keeps empty-state announcements even without a recognized popup shell', () => {
        const h = popup();
        try {
            Object.assign(h.view, {containerEl: h.list, suggestEl: undefined});
            const message = h.list.createDiv({cls: 'suggestion-empty'});
            h.query('@zzz');
            vi.runAllTimers();
            expect(message.textContent).toBe('No library match');
            expect(message.getAttribute('role')).toBe('status');
            expect(h.root.querySelector('button')).toBeNull();
        } finally {h.cleanup();}
    });

    it('rejects listbox roots and keeps the control out of lens completions', () => {
        const h = popup();
        try {
            h.root.setAttribute('role', 'listbox');
            h.query();
            vi.runAllTimers();
            expect(h.root.querySelector('button')).toBeNull();
            h.root.removeAttribute('role');
            h.query('```library\ntype: lens\nmedium: movie\nlens: sta');
            vi.runAllTimers();
            expect(h.root.querySelector('button')).toBeNull();
        } finally {h.cleanup();}
    });
});
