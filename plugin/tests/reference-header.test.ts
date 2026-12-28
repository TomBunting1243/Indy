import {readFileSync} from 'node:fs';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {mountReferenceHeader, type ReferenceHeaderDeps} from '../src/reference-header';
import * as page from '../src/reference-page';
import {Notice, createMockApp, installObsidianDom} from './obsidian-mock';

const opened = vi.hoisted(() => vi.fn());
const wiki = vi.hoisted(() => vi.fn(async () => {}));
const tmdb = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../src/reference-names', async original => ({...await original<object>(), fillFromWikipedia: wiki}));
vi.mock('../src/person-links', async original => ({...await original<object>(), runPersonGenerator: tmdb}));
vi.mock('../src/production-edits', async original => ({...await original<object>(), undoNotice: vi.fn()}));

const actions = vi.hoisted(() => new Map<string, () => void>());
vi.mock('obsidian', async importOriginal => {
    class Item {
        title = '';
        setTitle(title: string) {this.title = title; return this;}
        setIcon() {return this;}
        setWarning() {return this;}
        onClick(run: () => void) {actions.set(this.title, run); return this;}
    }
    class Menu {
        addItem(configure: (item: Item) => void) {configure(new Item()); return this;}
        addSeparator() {return this;}
        showAtPosition() {}
    }
    const actual = await importOriginal<typeof import('./obsidian-mock')>();
    class SuggestModal extends actual.SuggestModal<string> {
        constructor(public app: unknown) {super();}
        open() {opened(this);}
    }
    return {...actual, Menu, SuggestModal};
});

afterEach(() => {document.body.replaceChildren(); actions.clear(); Notice.shown.length = 0; vi.restoreAllMocks(); vi.clearAllMocks();});

function render(title: string, frontmatter: Record<string, string> = {}) {
    installObsidianDom();
    const mock = createMockApp();
    const file = mock.addFile('Library/People/' + title + '.md', '---\nType: person\n---\n');
    const properties = {Type: 'person', ...frontmatter};
    Object.assign(mock.app.metadataCache, {resolvedLinks: {}, getFileCache: () => ({frontmatter: properties})});
    const root = document.body.createDiv(), deleteNote = vi.fn();
    mountReferenceHeader(root, file as never, {
        app: mock.app, images: {display: () => null}, kindOf: () => 'person', deleteNote,
    } as unknown as ReferenceHeaderDeps);
    const text = root.querySelector<HTMLElement>('.library-header-text')!;
    expect(root.querySelectorAll('.library-header-more')).toHaveLength(1);
    const more = text.querySelector<HTMLButtonElement>('button.library-header-more')!;
    return {text, more, file, deleteNote, mock, properties};
}

describe('Reference header More', () => {
    it('lets a long reference name wrap while respecting the native inline title', () => {
        const {text} = render('Alexandra Katherine North of the Northern Ferry Company');
        const title = text.querySelector<HTMLElement>('h1.is-long')!;
        document.body.createEl('style').textContent = readFileSync('src/page-header.css', 'utf8').split('\n')
            .filter(line => /^(?:\.markdown-rendered |\.library-reference |body\.show-inline-title \.library-has-header )\.library-header-title[,{]/u.test(line)).join('\n');
        const host = text.closest<HTMLElement>('.library-reference')!;
        host.classList.add('library-has-header', 'markdown-rendered');
        expect(getComputedStyle(title).overflow).toBe('visible');
        expect(getComputedStyle(title).overflowWrap).toBe('anywhere');
        expect(getComputedStyle(title).getPropertyValue('-webkit-line-clamp')).not.toBe('2');
        document.body.classList.add('show-inline-title');
        try {expect(getComputedStyle(title).display).toBe('none');}
        finally {document.body.classList.remove('show-inline-title');}
    });
    it.each(['Rowan North', 'A very long reference title that wraps on narrow screens'])('keeps the action outside the hideable heading for %s', title => {
        const {text, more} = render(title);
        const heading = text.querySelector('h1')!;
        expect(heading.nextElementSibling).toBe(more);
        expect(more.textContent).toBe('Page actions');
        expect(more.getAttribute('aria-haspopup')).toBe('menu');
        expect(more.hasAttribute('aria-label')).toBe(false);
        expect(more.querySelector('.library-visually-hidden')).toBeNull();
        expect(more.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
        expect(more.firstElementChild?.getAttribute('data-icon')).toBe('more-horizontal');
        expect(text.children).toHaveLength(2);
        expect(heading.textContent).toBe(title);
    });
    it.each([
        [{Description: 'Director'}, '.library-header-facts'],
        [{imdb_id: 'nm123'}, '.library-header-links'],
        [{Description: 'Director', imdb_id: 'nm123'}, '.library-header-links'],
    ] as const)('preserves the metadata host for %o', (fm, host) => {
        const {text, more} = render('Rowan North', fm);
        expect(more.parentElement).toBe(text.querySelector(host));
        expect(more.textContent).toBe('More');
        expect(more.querySelector('.library-visually-hidden')?.textContent).toBe('More');
        more.click();
        expect(actions.has('Description' in fm ? 'Refresh from Wikipedia' : 'Add from Wikipedia')).toBe(true);
    });
    it('opens the existing menu bound to the exact reference file', () => {
        const {more, deleteNote, file} = render('Rowan North (person)');
        more.click();
        expect(actions.has('Also known as…')).toBe(true);
        expect(actions.has('Add from Wikipedia')).toBe(true);
        expect(deleteNote).not.toHaveBeenCalled();
        actions.get('Delete page…')!();
        expect(deleteNote.mock.calls[0][0]).toBe(file);
    });
});

describe('Reference menu identity', () => {
    function menu() {
        const state = render('Rowan North');
        const {mock, file, properties} = state;
        const alias = vi.spyOn(page, 'addReferenceAlias');
        state.more.click();
        function change(reason: string) {
            if (reason === 'replacement') mock.addFile(file.path, 'Replacement');
            else if (reason === 'declaration') properties.Type = 'movie';
            else {
                const old = file.path;
                mock.files.delete(old);
                file.path = 'Library/People/Moved.md';
                mock.files.set(file.path, file);
                mock.texts.set(file.path, mock.texts.get(old)!);
                mock.texts.delete(old);
            }
        }
        return {...state, alias, change};
    }

    it.each(['move', 'replacement', 'declaration'])('refuses stale menu actions after %s', reason => {
        const {change, deleteNote, mock} = menu();
        change(reason);
        for (const action of ['Also known as…', 'Add from Wikipedia', 'Refresh from TMDB', 'Delete page…']) actions.get(action)!();
        for (const call of [opened, wiki, tmdb, deleteNote]) expect(call).not.toHaveBeenCalled();
        expect(mock.writes).toEqual([]);
        expect(Notice.shown).toHaveLength(4);
    });

    it.each(['move', 'replacement', 'declaration'])('refuses an alias after %s while the picker is open', reason => {
        const {change, alias, mock} = menu();
        actions.get('Also known as…')!();
        change(reason);
        opened.mock.calls[0][0].onChooseSuggestion('R. North');
        expect(alias).not.toHaveBeenCalled();
        expect(mock.writes).toEqual([]);
        expect(Notice.shown[0]?.message).toBe('The page changed. Check it and try again.');
    });

    it('submits one alias to the unchanged file', async () => {
        const {alias, mock, file} = menu();
        actions.get('Also known as…')!();
        opened.mock.calls[0][0].onChooseSuggestion('R. North');
        expect(alias).toHaveBeenCalledTimes(1);
        await alias.mock.results[0].value;
        expect(alias.mock.calls[0][1]).toBe(file);
        expect(mock.writes).toHaveLength(1);
        expect(mock.texts.get(file.path)).toContain('R. North');
    });
});
