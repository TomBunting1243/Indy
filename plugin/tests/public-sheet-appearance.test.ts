import * as feedback from '../src/save-feedback';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {Component, Modal, type TFile} from 'obsidian';
import {connectFolioAppearance} from '../src/folio-appearance';
import {MobileModal, MobileSuggestModal, registerSheetAppearance} from '../src/mobile-sheet';
import {ConfirmActionModal} from '../src/confirm-action';
import {ConfirmDeleteModal} from '../src/confirm-delete';
import {bindMovieCustomization, defaultMovieCustomization, refreshMovieCustomization} from '../src/movie-customization';
import {ListAddSheet} from '../src/list-add-sheet';
import {PlaylistAddPicker, TvPlaylistAddPicker} from '../src/playlist-add-picker';
import {pickPlaylist} from '../src/production-playlists';
import {ListProviders} from '../src/list-add-providers';
import {GameProductionBridge} from '../src/production-bridge-game';
import {BookProductionBridge} from '../src/production-bridge-book';
import {EpisodePicker} from '../src/tv-season-sheets';
import {clearYearWrapLines, renderYearWrap} from '../src/year-wrap-view';
import {mountTheaterHeader} from '../src/theater';
import {HIDDEN} from '../src/connections-core';
import {renderConnections} from '../src/connections-view';
import {createMockApp, installObsidianDom, TFolder} from './obsidian-mock';

const attr = 'data-folio-appearance';
const cleanup: Array<() => void> = [];
const dialogs = new Set<{close(): void}>();

// Native shells only. The production adapters own lifecycle, app lookup and root selection.
vi.mock('obsidian', async original => {
    const host = await original<typeof import('./obsidian-mock')>();
    class Modal {
        containerEl = document.createElement('div');
        modalEl = this.containerEl.createDiv({cls: 'modal'});
        titleEl = this.modalEl.createDiv({cls: 'modal-title'});
        contentEl = this.modalEl.createDiv({cls: 'modal-content'});
        scope = new host.Scope();
        constructor(readonly app: unknown) {
            this.modalEl.createEl('button', {cls: 'modal-close-button'}).onclick = () => this.close();
        }
        open() {dialogs.add(this); document.body.append(this.containerEl); this.onOpen();}
        close() {if (dialogs.delete(this)) {this.onClose(); this.containerEl.remove();}}
        setTitle(value: string) {this.titleEl.textContent = value;}
        onOpen() {}
        onClose() {}
    }
    class Suggest extends Modal {
        inputEl = this.contentEl.createEl('input');
        results = this.contentEl.createDiv({cls: 'suggestion-container'});
        constructor(app: unknown) {super(app); this.modalEl.className = 'prompt';}
        setPlaceholder(text: string) {this.inputEl.placeholder = text;}
        setInstructions() {}
        getSuggestions(_query: string): unknown[] | Promise<unknown[]> {return [];}
        renderSuggestion(_item: unknown, _el: HTMLElement) {}
        onOpen() {
            this.inputEl.oninput = async () => {
                const matches = await this.getSuggestions(this.inputEl.value);
                if (!this.modalEl.isConnected) return;
                this.results.empty();
                for (const item of matches) this.renderSuggestion(item, this.results.createDiv({cls: 'suggestion-item'}));
            };
        }
    }
    class Setting {
        settingEl: HTMLElement;
        controlEl: HTMLElement;
        constructor(parent: HTMLElement) {
            this.settingEl = parent.createDiv({cls: 'setting-item'});
            this.controlEl = this.settingEl.createDiv({cls: 'setting-item-control'});
        }
        setName(text: string) {this.settingEl.createDiv({cls: 'setting-item-name', text}); return this;}
        setDesc(text: string) {
            this.settingEl.querySelector('.setting-item-description')?.remove();
            if (text) this.settingEl.createDiv({cls: 'setting-item-description', text});
            return this;
        }
        setClass(cls: string) {this.settingEl.addClass(cls); return this;}
        addText(build: (value: InstanceType<typeof host.TextComponent>) => void) {
            build(new host.TextComponent(this.controlEl)); return this;
        }
        addTextArea(build: (value: InstanceType<typeof host.TextAreaComponent>) => void) {
            build(new host.TextAreaComponent(this.controlEl)); return this;
        }
        addDropdown(build: (value: InstanceType<typeof host.DropdownComponent>) => void) {
            build(new host.DropdownComponent(this.controlEl)); return this;
        }
    }
    class Menu {
        root = document.createElement('div');
        addSeparator() {return this;}
        addItem(build: (item: unknown) => void) {
            const button = this.root.createEl('button');
            const item = {
                setTitle(value: string) {button.textContent = value; return item;},
                setChecked: () => item,
                onClick: (action: () => void) => {button.onclick = () => {this.root.remove(); action();}; return item;},
            };
            build(item);
            return this;
        }
        showAtPosition() {document.body.append(this.root);}
    }
    class Notice extends host.Notice {
        containerEl = document.body.createDiv({cls: 'notice'});
        messageEl = this.containerEl.createDiv({cls: 'notice-message'});
        hide() {this.containerEl.remove();}
    }
    return {...host, Modal, SuggestModal: Suggest, FuzzySuggestModal: Suggest, Setting, Menu, Notice};
});

beforeEach(() => {
    installObsidianDom();
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), {matches: true}));
    vi.stubGlobal('fetch', vi.fn(() => {throw Error('Offline fixture');}));
});
afterEach(() => {
    for (const release of cleanup.splice(0).reverse()) release();
    for (const dialog of [...dialogs].reverse()) dialog.close();
    document.body.classList.remove('is-mobile');
    document.body.replaceChildren();
    expect(fetch).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function fixture() {
    const h = createMockApp();
    const look = connectFolioAppearance(h.app, 'jack-library', 'apple');
    const release = vi.fn();
    const bind = vi.fn((root: HTMLElement) => {
        const unbind = look.bind(root);
        return () => {release(root); unbind();};
    });
    cleanup.push(look.dispose, registerSheetAppearance(h.app, bind));
    const note = (path: string, source = '') => h.addFile(path, source) as unknown as TFile;
    const scope = new Component();
    scope.load();
    cleanup.push(() => scope.unload());
    return {...h, look, bind, release, scope, note};
}
class Prompt extends MobileSuggestModal<string> {
    getSuggestions() {return [];}
    renderSuggestion() {}
    onChooseSuggestion() {}
}
function cancel(root: HTMLElement) {
    root.querySelector<HTMLButtonElement>('.modal-close-button')!.click();
    expect(root.isConnected).toBe(false);
    expect(root.hasAttribute(attr)).toBe(false);
}
function prompt(marker: string, placeholder: string) {
    const root = document.querySelector<HTMLElement>('.prompt')!;
    expect(root?.querySelector('input')?.placeholder).toBe(placeholder);
    expect(root.classList.contains(marker)).toBe(true);
    expect(root.getAttribute(attr)).toBe('apple');
    return root;
}

const sheets = ['library-ui library-hub-action', 'library-ui library-waiting-sheet', 'library-ui library-finish-modal', 'library-ui library-title-history', 'library-ui library-list-add',
    'library-ui library-checkup', 'library-ui library-art-modal is-cover', 'library-ui library-lens-sheet',
    'library-ui library-marginalia-sheet', 'library-ui library-slotbox-sheet', 'library-ui library-theater-add',
    'library-ui library-card-sheet', 'library-confirm-sheet', 'library-shots-modal'];
const prompts = ['library-ui library-month-jump', 'library-ui library-match-picker', 'library-ui library-person-picker', 'library-ui library-search', 'library-ui library-playlist-add', 'library-ui library-playlist-suggest',
    'library-note-picker', 'library-list-candidate', 'library-game-platform-picker', 'library-book-update-picker',
    'library-tv-episode-picker', 'library-wrap-line-picker', 'library-connections-hide', 'library-theater-film-picker'];

describe.each(['desktop', 'phone'])('Owned public adapters on %s', device => {
    beforeEach(() => {document.body.classList.toggle('is-mobile', device === 'phone');});
    it.each([...sheets, ...prompts])('only binds the presented root once for %s', classes => {
        const h = fixture(), form = prompts.includes(classes) ? new Prompt(h.app) : new MobileModal(h.app);
        const root = form.modalEl;
        root.classList.add(...classes.split(' '));
        root.setAttribute(attr, 'previous');
        const field = form.contentEl.createEl('input');
        field.value = 'A draft';
        expect(h.bind).not.toHaveBeenCalled();
        form.open();
        form.open();
        expect(root.getAttribute(attr)).toBe('apple');
        expect(h.bind).toHaveBeenCalledExactlyOnceWith(root);
        field.focus();
        h.look.set('obsidian');
        expect(document.activeElement).toBe(field);
        expect(field.value).toBe('A draft');
        expect(root.getAttribute(attr)).toBe('obsidian');
        expect(field.hasAttribute(attr)).toBe(false);
        form.close();
        form.close();
        expect(h.release).toHaveBeenCalledExactlyOnceWith(root);
        expect(root.getAttribute(attr)).toBe('previous');
        h.look.set('apple');
        expect(root.getAttribute(attr)).toBe('previous');
        expect(h.writes).toEqual([]);
    });

    it('leaves plain hosts, fallback prompts and marks on children or ancestors alone', () => {
        const h = fixture();
        const unpaired = [...sheets, ...prompts].filter(c => c.startsWith('library-ui ')).map(c => c.split(' ')[1]);
        for (const cls of ['', 'library-ui', 'library-wrap', 'library-shots', 'library-tv-native', 'library-theater-film-choice', ...unpaired]) {
            const form = new Prompt(h.app);
            if (cls) form.modalEl.addClass(cls);
            form.containerEl.addClass('library-ui', 'library-list-add');
            form.contentEl.addClass('library-list-candidate', 'library-ui', 'library-finish-modal');
            form.open();
            expect(form.modalEl.hasAttribute(attr), cls).toBe(false);
            form.close();
        }
        const plain = new Modal(h.app), other = new MobileModal(createMockApp().app);
        for (const form of [plain, other]) {
            form.modalEl.addClass('library-confirm-sheet');
            form.open();
            expect(form.modalEl.hasAttribute(attr)).toBe(false);
            form.close();
        }
        expect(h.bind).not.toHaveBeenCalled();
        expect(document.body.hasAttribute(attr)).toBe(false);
        expect(document.documentElement.hasAttribute(attr)).toBe(false);
    });
});

function button(root: ParentNode, text: string) {
    const found = [...root.querySelectorAll('button')].filter(el => el.textContent === text);
    expect(found, text).toHaveLength(1);
    return found[0];
}

it.each(['complete', 'partial', 'unconfirmed', 'failed'] as const)('pasted-list save pulses only on a complete receipt · %s', async mode => {
    const h = fixture(), pulse = vi.spyOn(feedback, 'pulseSavedReceipt');
    const config = defaultMovieCustomization();
    config.labels.Queue = 'Coming up';
    cleanup.push(bindMovieCustomization(h.app, () => config));
    vi.spyOn(ListProviders.prototype, 'lookup').mockImplementation(async entry =>
        [{title: entry.title, id: entry.title, year: '', fact: '', cover: ''}]);
    vi.spyOn(ListProviders.prototype, 'details').mockImplementation(async (choice, status) => {
        if (mode === 'partial' && choice.title === 'South') throw Error('missing details');
        return {metadata: {title: choice.title}, status, today: '2026-01-03'};
    });
    const add = vi.fn(async (requests: readonly Record<string, unknown>[]) => ({
        files: mode === 'unconfirmed' ? [] : requests.map((_, i) => h.note('Library/Movies/' + i + '.md', 'a film')),
        undo: async () => {},
    }));
    if (mode === 'failed') add.mockRejectedValueOnce(Error('Private detail'));
    const list = new ListAddSheet({app: h.app, providers: {} as never, compat: {} as never, rows: () => [],
        batch: async () => ({add}), today: () => '2026-01-03', cover: () => '', register: vi.fn()},
    {medium: 'movie', text: 'North\nSouth'});
    list.open();
    const root = list.modalEl;
    button(root, 'Find 2 titles').click();
    await vi.waitFor(() => expect(button(root, 'Add 2').disabled).toBe(false));
    expect(pulse).not.toHaveBeenCalled();
    const select = root.querySelector<HTMLSelectElement>('select[aria-label="Status"]')!;
    select.value = 'Queue';
    select.dispatchEvent(new Event('change'));
    button(root, 'Add 2').click();
    await vi.waitFor(() => expect(add).toHaveBeenCalledOnce());
    expect(add.mock.calls[0][0].map(request => request.status)).toEqual(mode === 'partial' ? ['Queue'] : ['Queue', 'Queue']);
    if (mode === 'failed') {
        await vi.waitFor(() => expect(root.querySelector('.library-list-error')?.textContent).toBe('Couldn’t add these titles'));
        expect(root.textContent).not.toContain('Private detail');
    }
    if (mode === 'complete') {
        expect(document.querySelector('.notice .library-toast-label')?.textContent).toContain('2 movies → Coming up');
        await vi.waitFor(() => expect(pulse).toHaveBeenCalledExactlyOnceWith(
            document.querySelector('.notice .library-toast-label'), 'add'));
        expect(document.querySelector('.notice .library-toast-label [data-library-saved-receipt="add"]')).not.toBeNull();
        expect(document.querySelector('.notice .library-toast-action')?.textContent).toBe('Undo');
        expect(root.isConnected).toBe(false);
    } else {
        await vi.waitFor(() => expect(root.textContent).not.toContain('Adding 2…'));
        expect(pulse).not.toHaveBeenCalled();
    }
});

it.each([true, false])('keeps list counts and checkbox state when no titles are selected · mobile %s', async mobile => {
    document.body.classList.toggle('is-mobile', mobile);
    const h = fixture();
    vi.spyOn(ListProviders.prototype, 'lookup').mockResolvedValue([{title: 'North', year: '2004', id: '10', fact: 'Film', cover: ''}]);
    const list = new ListAddSheet({app: h.app, providers: {} as never, compat: {} as never, rows: () => [],
        batch: async () => null, today: () => '2026-01-03', cover: () => '', register: vi.fn()}, {medium: 'movie'});
    list.open();
    const root = list.modalEl, count = () => root.querySelector('.library-list-count')?.textContent;
    expect(button(root, mobile ? 'Find titles' : 'Find 0 titles').disabled).toBe(true);
    expect(count()).toBe('0 titles');
    const input = root.querySelector('textarea')!;
    input.value = 'North';
    input.dispatchEvent(new Event('input'));
    button(root, 'Find 1 title').click();
    await vi.waitFor(() => expect(button(root, 'Add 1').disabled).toBe(false));
    const row = root.querySelector<HTMLButtonElement>('.library-list-row[role=checkbox]')!;
    const state = () => row.querySelector('.library-list-state')?.textContent;
    expect(state()).toBe('Film · Add');
    row.click();
    expect(row.getAttribute('aria-checked')).toBe('false');
    expect(state()).toBe(mobile ? 'Film · Not selected' : 'Film · Add');
    expect(count()).toBe('0 to add · 0 in library · 0 to choose');
    expect(button(root, mobile ? 'Add titles' : 'Add 0').disabled).toBe(true);
    row.click();
    expect(row.getAttribute('aria-checked')).toBe('true');
    expect(state()).toBe('Film · Add');
    expect(button(root, 'Add 1').disabled).toBe(false);
    list.dispose();
});

it.each([true, false])('keeps a full list destination with a bounded mobile action · mobile %s', async mobile => {
    document.body.classList.toggle('is-mobile', mobile);
    const h = fixture();
    vi.spyOn(ListProviders.prototype, 'lookup').mockImplementation(async entry =>
        [{title: entry.title, id: entry.title, year: '', fact: '', cover: ''}]);
    const list = new ListAddSheet({app: h.app, providers: {} as never, compat: {} as never, rows: () => [],
        batch: async () => null, today: () => '2026-01-03', cover: () => '', register: vi.fn()},
    {medium: 'movie', text: 'North'});
    list.open();
    const root = list.modalEl;
    button(root, 'Find 1 title').click();
    await vi.waitFor(() => expect(button(root, 'Add 1').disabled).toBe(false));
    const target = root.querySelector<HTMLSelectElement>('select[aria-label="Playlist"]')!;
    target.value = 'new';
    target.dispatchEvent(new Event('change'));
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Playlist name"]')!;
    const name = 'Walking stories for a winter evening with friends';
    field.value = name;
    field.dispatchEvent(new Event('input'));
    const action = button(root, mobile ? 'Add 1 to playlist' : 'Add 1 to ' + name);
    expect(action.disabled).toBe(false);
    if (mobile) {
        const id = field.getAttribute('aria-describedby')!;
        expect(action.getAttribute('aria-describedby')).toBe(id);
        expect(document.getElementById(id)?.textContent).toContain('Library/Movies/Playlists/' + name + '.md');
        root.querySelector<HTMLButtonElement>('.library-list-row')!.click();
        expect(button(root, 'Add to playlist').disabled).toBe(true);
    }
    target.value = '';
    target.dispatchEvent(new Event('change'));
    expect(action.hasAttribute('aria-describedby')).toBe(false);
    expect(root.querySelector('.library-playlist-destination')).toBeNull();
    target.value = 'new';
    target.dispatchEvent(new Event('change'));
    expect(root.querySelector<HTMLInputElement>('input[aria-label="Playlist name"]')!.value).toBe(name);
    list.dispose();
});

it('keeps a phone list bound through redraw, candidate cancellation and Back without a second lookup', async () => {
    document.body.classList.add('is-mobile');
    const h = fixture();
    const find = vi.spyOn(ListProviders.prototype, 'lookup').mockResolvedValue(['1982', '2004'].map(year =>
        ({title: 'North', id: year, year, fact: 'A film', cover: ''})));
    const list = new ListAddSheet({app: h.app, providers: {} as never, compat: {} as never, rows: () => [],
        batch: async () => null, today: () => '2026-01-03', cover: () => '', register: vi.fn()}, {medium: 'movie', text: 'North'});
    list.open();
    const root = list.modalEl;
    const editor = root.querySelector('textarea')!;
    const main = editor.closest('.library-list-main')!;
    expect(main.querySelector('.library-list-count')).not.toBeNull();
    expect(main.querySelector('select[aria-label="Collection"]')).not.toBeNull();
    expect(main.contains(button(root, 'Find 1 title'))).toBe(false);
    editor.setSelectionRange(2, 2);
    editor.dispatchEvent(new Event('input'));
    expect(root.querySelector('textarea')).toBe(editor);
    expect(editor.selectionStart).toBe(2);
    button(root, 'Find 1 title').click();
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('.library-list-row')?.disabled).toBe(false));
    const review = root.querySelector('.library-list-main')!;
    expect(review.querySelector('.library-list-row')).not.toBeNull();
    expect(review.contains(button(root, 'Back'))).toBe(false);
    root.querySelector<HTMLButtonElement>('.library-list-row')!.click();
    const child = prompt('library-list-candidate', 'Which North?');
    expect(root.getAttribute(attr)).toBe('apple');
    expect(list.containerEl.inert).toBe(true);
    const field = child.querySelector('input')!;
    field.value = '1982';
    field.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(child.querySelectorAll('.suggestion-item')).toHaveLength(2));
    const match = child.querySelector('.suggestion-title')!;
    expect(match.textContent).toBe('North · 1982');
    expect(child.textContent).toContain('None of these');
    h.look.set('obsidian');
    expect(child.getAttribute(attr)).toBe('obsidian');
    expect(root.getAttribute(attr)).toBe('obsidian');
    expect(field.value).toBe('1982');
    expect(child.querySelector('.suggestion-title')).toBe(match);
    cancel(child);
    await Promise.resolve();
    expect(document.activeElement).toBe(root.querySelector('.library-list-row'));
    expect(list.containerEl.inert).toBe(false);
    button(root, 'Back').click();
    expect(root.querySelector('textarea')!.value).toBe('North');
    expect(root.getAttribute(attr)).toBe('obsidian');
    expect(h.bind.mock.calls.map(([el]) => el)).toEqual([root, child]);
    expect(find).toHaveBeenCalledOnce();
    root.querySelector<HTMLButtonElement>('.modal-close-button')!.click();
    const discard = document.querySelector<HTMLElement>('.library-confirm-sheet')!;
    expect(discard.getAttribute(attr)).toBe('obsidian');
    button(discard, 'Discard changes').click();
    await vi.waitFor(() => expect(root.isConnected).toBe(false));
    expect(root.hasAttribute(attr)).toBe(false);
    expect(h.writes).toEqual([]);
});

it('binds Other platform and cancels without editing the Game', async () => {
    const h = fixture(), {app} = h;
    const game = h.note('Library/Video Games/North.md');
    const edit = vi.fn(), edits = {edit} as never;
    const games = new GameProductionBridge({app, edits, kindOf: () => 'game', playSheet: vi.fn(), today: () => '2026-01-03', alive: () => true});
    const pick = games.actions({} as never).platform!(game);
    const platform = prompt('library-game-platform-picker', 'Choose a platform');
    cancel(platform);
    await pick;
    expect(edit).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it('binds a Book update without an ID and preserves the search field on a switch', async () => {
    const h = fixture(), {app} = h;
    const book = h.note('Library/Books/North.md', '---\nTitle: North\nType: book\n---\n');
    const edit = vi.fn(), edits = {edit} as never;
    const search = vi.fn(async (query: string) => ({numFound: 1, start: 0, docs: [{key: '/works/OL123W', title: query}]}));
    const details = vi.fn();
    const books = new BookProductionBridge({app, edits, kindOf: () => 'book', openLibrary: {search, details, document: vi.fn(), isbn: vi.fn()},
        progressSheet: vi.fn(), finishSheet: vi.fn()});
    const match = books.actions({} as never).updateInfo!(book);
    await vi.waitFor(() => expect(document.querySelector('.prompt input')).not.toBeNull());
    const matchRoot = prompt('library-book-update-picker', 'Find this book on Open Library');
    const field = matchRoot.querySelector('input')!;
    expect(field.value).toBe('North');
    expect(search).toHaveBeenCalledExactlyOnceWith('North', {limit: 12, projection: 'work'});
    field.value = 'Northern light';
    field.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(matchRoot.querySelector('.suggestion-item')?.firstChild?.textContent).toBe('Northern light'));
    const result = matchRoot.querySelector('.suggestion-item');
    field.focus();
    h.look.set('obsidian');
    expect(matchRoot.getAttribute(attr)).toBe('obsidian');
    expect(field.value).toBe('Northern light');
    expect(matchRoot.querySelector('.suggestion-item')).toBe(result);
    expect(document.activeElement).toBe(field);
    cancel(matchRoot);
    await match;
    expect(search.mock.calls).toEqual([['North', {limit: 12, projection: 'work'}], ['Northern light', {limit: 12, projection: 'work'}]]);
    expect(details).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it('marks the episode review prompt, leaving the ordinary fuzzy host and its selection untouched', () => {
    const h = fixture(), choose = vi.fn();
    const sheet = new EpisodePicker(h.app, [{n: 1, title: 'Arrivals', code: 'S01E01', watched: true, grade: '',
        aired: '2020-01-03', watchedDate: '2021-01-20'}], () => true, choose);
    sheet.open();
    const root = prompt('library-tv-episode-picker', 'Review which episode?');
    expect(root.classList.contains('library-finish-modal')).toBe(false);
    cancel(root);
    expect(choose).not.toHaveBeenCalled();
});

it('binds the Year line prompt separately from the wrap block', () => {
    const h = fixture(), page = h.note('Library/Your 1998.md'), root = document.body.createDiv();
    const movie = h.note('Library/Movies/North.md', '## Review\nA line about the winter.\n');
    const row = {file: movie, frontmatter: {Rating: 'A', Year: 1998, 'Date Completed': '1998-10-12'}, title: 'North', year: '1998'};
    cleanup.push(() => clearYearWrapLines(1998));
    renderYearWrap(root, page, {year: 1998}, {app: h.app, cover: () => '', rows: () => ({movie: [row], tv: [], book: [], game: []})});
    root.querySelector<HTMLButtonElement>('.library-wrap-line button')!.click();
    const picker = prompt('library-wrap-line-picker', 'Find a line');
    expect(picker.classList.contains('library-wrap')).toBe(true);
    expect(root.querySelector('[' + attr + ']')).toBeNull();
    cancel(picker);
    expect(h.writes).toEqual([]);
});

it.each([false, true])('binds Hide a title according to the existing curation permission (%s)', canCurate => {
    const h = fixture(), page = h.note('Library/Movies/North.md'), root = document.body.createDiv();
    // Hide is offered only while a visible title remains alongside hidden ones.
    const east = h.note('Library/Movies/East.md'), west = h.note('Library/Movies/West.md');
    const rows = [page, east, west].map(file => ({file, title: file.basename, year: '1998',
        frontmatter: {Type: 'movie', Year: 1998, ...(file === page ? {[HIDDEN]: ['[[Library/Movies/East]]']} : {})}}));
    h.raw.metadataCache.getFileCache = file => ({frontmatter: rows.find(row => row.file.path === file.path)?.frontmatter ?? {}});
    const index = {rows: () => rows, scopedFolderPath: () => 'Library/Movies',
        isScopedMember: (medium: string, file: TFile) => medium === 'movie' && rows.some(row => row.file === file)};
    renderConnections(root, page, 'movie', {app: h.app, index: index as never, cover: () => '', kindOf: () => 'movie',
        isMobile: () => false, edits: {} as never, search: () => null, productionActions: () => null, canCurate: () => canCurate}, h.scope);
    expect(root.textContent).toContain('1 hidden');
    button(root, 'Connections options').click();
    if (canCurate) {
        button(document, 'Hide a title…').click();
        cancel(prompt('library-connections-hide', 'Hide a title'));
    } else {
        expect(document.body.textContent).not.toContain('Hide a title…');
        expect(h.bind).not.toHaveBeenCalled();
    }
    expect(h.writes).toEqual([]);
});

it('binds the theater film picker, returning focus and making no selection on cancellation', async () => {
    const h = fixture(), theater = h.note('Areas/Places/Movie Theaters/West.md', '---\nType: Movie Theater\n---\n'), root = document.body.createDiv();
    h.raw.metadataCache.getFileCache = file => ({frontmatter: file.path === theater.path ? {Type: 'Movie Theater'} : {}});
    const logWatch = vi.fn();
    await mountTheaterHeader(root, theater, h.scope, {app: h.app, logWatch});
    const opener = button(root, 'Log a watch here');
    opener.click();
    cancel(prompt('library-theater-film-picker', 'Choose a film'));
    expect(document.activeElement).toBe(opener);
    expect(logWatch).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it('keeps confirmation cancellation and destructive button behavior independent of appearance', () => {
    const h = fixture(), answer = vi.fn(), trash = vi.fn();
    const confirm = new ConfirmActionModal(h.app, {title: 'Create page?', body: 'Create the missing page', cta: 'Create'}, answer);
    confirm.open();
    h.look.set('obsidian');
    expect(confirm.modalEl.getAttribute(attr)).toBe('obsidian');
    button(confirm.modalEl, 'Cancel').click();
    expect(answer).toHaveBeenCalledExactlyOnceWith(false);
    const remove = new ConfirmDeleteModal(h.app, h.note('Library/Movies/North.md'), trash);
    remove.open();
    expect(remove.modalEl.getAttribute(attr)).toBe('obsidian');
    expect(button(remove.modalEl, 'Delete').classList.contains('mod-warning')).toBe(true);
    cancel(remove.modalEl);
    expect(trash).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it('does not bind a queued phone prompt until mount and releases its predecessor at settled close', async () => {
    document.body.classList.add('is-mobile');
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), {matches: false}));
    const h = fixture(), first = new MobileModal(h.app), next = new Prompt(h.app), skipped = new Prompt(h.app);
    first.modalEl.addClass('library-checkup', 'library-ui');
    for (const item of [next, skipped]) item.modalEl.addClass('library-list-candidate');
    let settle!: () => void;
    const finished = new Promise<void>(resolve => {settle = resolve;});
    first.open();
    Object.assign(first.modalEl, {animate: () => ({finished, cancel: settle})});
    first.close();
    next.open();
    skipped.open();
    skipped.close();
    expect(first.modalEl.inert).toBe(true);
    expect(first.modalEl.getAttribute(attr)).toBe('apple');
    expect(h.release).not.toHaveBeenCalled();
    expect(h.bind).toHaveBeenCalledExactlyOnceWith(first.modalEl);
    expect(next.modalEl.isConnected).toBe(false);
    h.look.set('obsidian');
    settle();
    await vi.waitFor(() => expect(next.modalEl.isConnected).toBe(true));
    expect(first.modalEl.hasAttribute(attr)).toBe(false);
    expect(h.release).toHaveBeenCalledExactlyOnceWith(first.modalEl);
    expect(next.modalEl.getAttribute(attr)).toBe('obsidian');
    expect(skipped.modalEl.isConnected).toBe(false);
    expect(h.bind).toHaveBeenCalledTimes(2);
    cancel(next.modalEl);
});

it('keeps all conflicting Google list candidates visible with official attribution and canonical edition links', async () => {
    document.body.classList.add('is-mobile');
    const h=fixture();
    const google={configured:async()=>true,search:async()=>['first','second'].map(id=>({source:'googleBooks',id,sourceUrl:'https://books.google.com/books?id='+id,
        volumeInfo:{title:'Fixture '+id,industryIdentifiers:[{type:'ISBN_10',identifier:'0140328726'}]}}))};
    const rows=()=>[{file:{path:'Library/Books/Saved.md'},title:'Saved',year:'',frontmatter:{'Google Books ID':'other','ISBN 10':'0140328726'}}] as never;
    const list=new ListAddSheet({app:h.app,providers:{googleBooks:google} as never,compat:{} as never,rows,batch:async()=>null,
        today:()=> '2001-01-01',cover:()=>'',register:vi.fn()},{medium:'book',text:'Fixture'});
    list.open();button(list.modalEl,'Find 1 title').click();
    await vi.waitFor(()=>expect(list.modalEl.querySelector<HTMLButtonElement>('.library-list-row')?.disabled).toBe(false));
    expect(list.modalEl.querySelector('img[alt="Powered by Google"]')).not.toBeNull();
    list.modalEl.querySelector<HTMLButtonElement>('.library-list-row')!.click();
    const child=prompt('library-list-candidate','Which Fixture?'), input=child.querySelector('input')!;
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(()=>expect(child.querySelectorAll('.suggestion-item[aria-disabled="true"]')).toHaveLength(2));
    const links=[...child.querySelectorAll<HTMLAnchorElement>('a')];
    expect(links.map(a=>a.href)).toEqual(['https://books.google.com/books?id=first','https://books.google.com/books?id=second']);
    expect(child.querySelectorAll('img[alt="Powered by Google"]')).toHaveLength(2);
    expect(button(list.modalEl,'Add titles').disabled).toBe(true);
});

it.each(['movie', 'book', 'game', 'tv'] as const)('keeps the full %s playlist destination outside the phone search field', medium => {
    const h = fixture(), name = 'Quiet weekends and rainy afternoons';
    const cue = medium === 'tv' ? 'Search your TV library' : 'Search ' + medium + 's';
    for (const mobile of [false, true]) {
        document.body.classList.toggle('is-mobile', mobile);
        const picker = medium === 'tv'
            ? new TvPlaylistAddPicker(h.app, [], name, vi.fn(), vi.fn())
            : new PlaylistAddPicker(h.app, [], medium, {} as never, name, vi.fn(), vi.fn());
        picker.open();
        expect(picker.inputEl.placeholder).toBe(mobile ? cue : 'Add to ' + name + '…');
        const line = picker.modalEl.querySelector('.library-playlist-context');
        if (mobile) {
            expect(line?.textContent).toBe('Add to ' + name);
            expect(picker.inputEl.getAttribute('aria-label')).toContain(name);
            if (medium === 'tv') expect(line?.parentElement?.querySelector('button')?.textContent).toBe('Close');
        } else expect(line).toBeNull();
        picker.close();
    }
});

it('separates the full title from the playlist search cue on mobile', () => {
    document.body.classList.add('is-mobile');
    const h = fixture(), title = 'A Field Guide to the Islands of San Francisco Bay';
    pickPlaylist(h.app, h.note('Library/Movies/' + title + '.md'), 'movie', vi.fn());
    const root = prompt('library-playlist-suggest', 'Find a playlist');
    expect(root.querySelector('.library-playlist-context')?.textContent).toBe('Add ' + title + ' to…');
    expect(root.querySelector('input')?.getAttribute('aria-label')).toBe('Add ' + title + ' to playlist');
});

it('marks a repeated list entry as disabled information without a checkbox', async () => {
    document.body.classList.add('is-mobile');
    const h = fixture();
    vi.spyOn(ListProviders.prototype, 'lookup').mockResolvedValue([{title: 'North', year: '2004', id: '10', fact: '', cover: ''}]);
    const list = new ListAddSheet({app: h.app, providers: {} as never, compat: {} as never, rows: () => [],
        batch: async () => null, today: () => '2026-01-03', cover: () => '', register: vi.fn()}, {medium: 'movie', text: 'North\nNorth'});
    list.open();
    button(list.modalEl, 'Find 2 titles').click();
    await vi.waitFor(() => expect(list.modalEl.querySelector('.library-list-row[aria-checked]')).not.toBeNull());
    const repeat = list.modalEl.querySelector<HTMLButtonElement>('.library-list-row.is-repeat')!;
    expect(repeat.disabled).toBe(true);
    expect(repeat.hasAttribute('aria-checked')).toBe(false);
    expect(repeat.querySelector('.library-list-state')?.textContent).toBe('Already in this list');
    expect(repeat.querySelector('.library-list-check')?.childElementCount).toBe(0);
    list.dispose();
});

it('explains skipped Movie questions only for Movie list imports with Add fields enabled', () => {
    const h = fixture(), config = defaultMovieCustomization();
    const unbind = bindMovieCustomization(h.app, () => config);
    const list = new ListAddSheet({app: h.app, providers: {} as never, compat: {} as never, rows: () => [],
        batch: async () => null, today: () => '2026-01-03', cover: () => '', register: vi.fn()}, {medium: 'movie'});
    try {
        list.open();
        const hint = 'Lists skip optional Movie questions';
        expect(list.modalEl.textContent).not.toContain(hint);
        config.fields.push({id: 'with', key: 'With', type: 'text', ask: true, show: true});
        refreshMovieCustomization(h.app);
        expect(list.modalEl.textContent).toContain(hint);
        const select = list.modalEl.querySelector('select')!;
        select.value = 'book';
        select.dispatchEvent(new Event('change'));
        expect(list.modalEl.textContent).not.toContain(hint);
    } finally {list.dispose(); unbind();}
});

it('refreshes Movie list labels without replacing the selected status, its stored value or the row', async () => {
    const h = fixture(), config = defaultMovieCustomization();
    config.labels.Queue = 'Coming up';
    const unbind = bindMovieCustomization(h.app, () => config);
    const file = h.note('Library/Movies/North.md');
    const local = {file, title: 'North', year: '2004', frontmatter: {Type: 'Movie', Status: 'Queue'}};
    const list = new ListAddSheet({app: h.app, providers: {} as never, compat: {} as never, rows: () => [local],
        batch: async () => null, today: () => '2026-01-03', cover: () => '', register: vi.fn()}, {medium: 'movie', text: 'North'});
    try {
        list.open();
        button(list.modalEl, 'Find 1 title').click();
        const state = () => list.modalEl.querySelector('.library-list-state');
        await vi.waitFor(() => expect(state()?.textContent).toContain('In library · Coming up'));
        const select = list.modalEl.querySelector<HTMLSelectElement>('select[aria-label="Status"]')!;
        select.value = 'Queue';
        select.dispatchEvent(new Event('change'));
        const row = state();
        expect(select.selectedOptions[0].textContent).toBe('Coming up');
        config.labels = {...config.labels, Queue: 'Next up'};
        refreshMovieCustomization(h.app);
        expect(state()).toBe(row);
        expect(state()?.textContent).toContain('In library · Next up');
        expect(select.selectedOptions[0].textContent).toBe('Next up');
        expect(select.value).toBe('Queue');
        expect(local.frontmatter.Status).toBe('Queue');
        expect(h.writes).toEqual([]);
    } finally {list.dispose(); unbind();}
});

it('asks for a fresh Movie list review when questions change after Find', async () => {
    const h = fixture(), config = defaultMovieCustomization(), folder = new TFolder('Cinema');
    h.files.set(folder.path, folder);
    Object.assign(h.raw.vault, {configDir: '.obsidian', getFolderByPath: (path: string) => h.files.get(path)});
    cleanup.push(bindMovieCustomization(h.app, () => config));
    vi.spyOn(ListProviders.prototype, 'lookup').mockResolvedValue([{title: 'North', year: '2004', id: '10', fact: 'Film', cover: ''}]);
    vi.spyOn(ListProviders.prototype, 'details').mockResolvedValue({metadata: {title: 'North', id: 10}, status: 'Index', today: '2026-01-03'});
    const list = new ListAddSheet({app: h.app, providers: {} as never, compat: {} as never, rows: () => [],
        movieFolders: {active: () => true, readSelection: () => ({selection: {version: 1, paths: {movie: folder.path}}, revision: 0})},
        batch: async () => null, today: () => '2026-01-03', cover: () => '', register: vi.fn()}, {medium: 'movie', text: 'North'});
    list.open();
    const root = list.modalEl;
    button(root, 'Find 1 title').click();
    await vi.waitFor(() => expect(button(root, 'Add 1').disabled).toBe(false));
    config.fields.push({id: 'with', key: 'With', type: 'text', ask: true, show: true});
    refreshMovieCustomization(h.app);
    button(root, 'Add 1').click();
    await vi.waitFor(() => expect(root.querySelector('.library-list-error')?.textContent).toBe('Movie settings changed · find titles again'));
    expect(h.writes).toEqual([]);
    button(root, 'Back').click();
    expect(button(root, 'Find 1 title').disabled).toBe(false);
    list.dispose();
});
