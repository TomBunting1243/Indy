import {bindMovieCustomization, defaultMovieCustomization} from '../src/movie-customization';
import './quick-sheet-dom-mock';
import type {Command, Plugin} from 'obsidian';
import {expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom, Notice, setIcon} from './obsidian-mock';
import {DEFAULT_SETTINGS} from '../src/settings';
import {bindMediaCustomization, validateTitleProfile, defaultCustomizationDraft, moviePart, refreshMediaCustomization, storedMediaCustomization} from '../src/media-customization';
import {collectionPosterSignals, eligibleStatusMedium, mediaStatusLine, sharedStatusMedium, statusChoiceText, statusText, watchMediaLabels} from '../src/movie-status-display';
import {addStatusLabels, movieAddFields} from '../src/movie-add-fields';
import {indexMediaStatuses, schema} from '../src/media-lens-schemas';
import {JackLens, parse, parseTyped, run, serialize} from '../src/lens';
import {NotePicker} from '../src/note-picker';
import {seenAttention} from '../src/seen-sheet';
import * as sheets from '../src/one-at-a-time';
import * as modules from '../src/module-loader';
import {renderMediaCard} from '../src/editor-surfaces';
import {createImages} from '../src/images';
import {lensToBase} from '../src/dashboard-media';
import {registerHubSectionCommands} from '../src/hub-section-commands';
import JackPicker from '../vendor/add-media/JackPicker.js';

installObsidianDom();

function setup() {
    const {app} = createMockApp(), settings = structuredClone(DEFAULT_SETTINGS), draft = defaultCustomizationDraft();
    const dispose = bindMediaCustomization(app, () => settings);
    function save() {
        settings.mediaCustomization = storedMediaCustomization(draft);
        settings.movieCustomization = moviePart(draft.profiles.movie);
        refreshMediaCustomization(app);
    }
    return {app, draft, save, dispose};
}

it.each(['movie', 'book', 'game', 'tv'] as const)('keeps %s searches canonical and imported status literals accessible', medium => {
    const {app, draft, save, dispose} = setup(), kind = medium === 'tv' ? 'tv-show' : medium;
    try {
        draft.profiles[kind].labels.Queue = 'Up next';
        save();
        const rows = ['Queue', 'Completed', 'Up next'].map(Status => ({title: Status, frontmatter: {Status}}));
        const raw = indexMediaStatuses(medium, rows.slice(0, 2)), definition = schema(medium, app, raw);
        const lens = parseTyped('status:"UP NEXT"', definition);
        expect(serialize(lens, definition)).toBe('status:Queue');
        expect(lensToBase(medium, lens).text).toContain('Queue');
        expect(run(rows, lens, definition).items).toEqual([rows[0]]);
        expect(run(rows, parse('status:"Up next"', definition), definition).items).toEqual([rows[2]]);
        indexMediaStatuses(medium, rows, raw);
        const result = run(rows, parseTyped('status:"Up next"', definition), definition);
        expect(result.items).toEqual([rows[2]]);
        expect(statusChoiceText('Queue', medium, app, 'Up next')).toBe('Up next (Queue)');
        expect(statusChoiceText('Up next', medium, app, 'Up next')).toBe('Up next');
        expect(mediaStatusLine(app, 'Example', 'Queue', medium)).toBe('Example → Up next');
    } finally {dispose();}
});

it('updates only related views and registered commands across Save, Undo and disposal', () => {
    const {app, draft, save, dispose} = setup(), registrations = new Map<string, Command>();
    const cleanup: Array<() => void> = [], changed = vi.fn();
    const plugin = {register: (fn: () => void) => cleanup.push(fn), addCommand: (c: Command) => registrations.set(c.id, c),
        removeCommand: (id: string) => registrations.delete(id)} as unknown as Plugin;
    const stop = watchMediaLabels(app, changed, 'tv-episode');
    try {
        registerHubSectionCommands(plugin, app)(true);
        const name = () => registrations.get('hub-game-in-progress')?.name;
        const original = name();
        expect(original).toBeTruthy();
        const fm = {Type: 'video game', Status: 'In Progress', Rating: 'A'};
        const initial = collectionPosterSignals(app, fm, 'game');
        expect(initial.word).toBe('Playing');
        draft.profiles.game.labels['In Progress'] = 'On deck';
        draft.profiles.book.labels.Wishlist = 'To find';
        save();
        expect(name()).toContain('On deck');
        expect(collectionPosterSignals(app, fm, 'game')).toEqual({...initial, word: 'On deck'});
        expect(statusText('Wishlist', 'book', app)).toBe('To find');
        expect(changed).not.toHaveBeenCalled();
        draft.profiles['tv-show'].labels.Watching = 'Weekly';
        draft.profiles.game.labels['In Progress'] = 'In progress';
        save();
        expect(name()).toBe(original);
        expect(changed).toHaveBeenCalledTimes(1);
        for (const medium of ['tv', 'tv-show', 'tv-season', 'tv-episode']) expect(statusText('Watching', medium, app)).toBe('Weekly');
        stop();
        draft.profiles['tv-show'].labels.Watching = 'Watching';
        save();
        expect(changed).toHaveBeenCalledTimes(1);
        expect(statusText('Watching', 'tv-episode', app)).toBe('Watching');
    } finally {stop(); cleanup.forEach(fn => fn()); dispose();}
});

it('leaves tracking, mixed and contradictory metadata outside collection renames', () => {
    const book = {medium: 'book', fm: {Type: 'book'}, file: {path: 'Library/Books/Sample.md'}};
    expect(sharedStatusMedium([book])).toBe('book');
    expect(sharedStatusMedium([book, {...book, medium: 'movie', fm: {Type: 'movie'}}])).toBe('');
    expect(eligibleStatusMedium('book', book.fm, 'Library/Articles/Copied.md')).toBeUndefined();
    for (const type of ['article', 'movie', null, ['book']])
        expect(eligibleStatusMedium('book', {Type: 'book', type})).toBeUndefined();
    expect(eligibleStatusMedium('tv', {Type: 'tv-episode'})).toBe('tv');
});

it('holds the reviewed Add destination and search alias through a later rename', () => {
    const {app, draft, save, dispose} = setup();
    vi.stubGlobal('localStorage', {getItem: () => null, setItem: vi.fn()});
    class Modal {
        modalEl = document.createElement('div');
        contentEl = this.modalEl.createDiv();
        open() {document.body.append(this.modalEl); this.onOpen();}
        close() {this.onClose(); this.modalEl.remove();}
        onOpen() {}
        onClose() {}
    }
    const rows = ['Queue', 'Index'].map(Status => ({title: Status, frontmatter: {Status}}));
    type Row = typeof rows[number];
    let close: (() => void) | undefined;
    try {
        expect(addStatusLabels(app, 'book')).toBeUndefined();
        draft.profiles.book.labels.Queue = 'Up next';
        save();
        const labels = addStatusLabels(app, 'book')!;
        const sheet = JackPicker().openSheet(app, {
            id: 'book-add', compact: true, title: 'Add', Lens: JackLens, obsidian: {Modal, Notice, setIcon},
            labels, destinations: ['Queue', 'Index'], multi: false, keyOf: (row: Row) => row.title,
            sources: {local: {label: 'Books', rows: () => rows, schema: schema('book'), item: (row: Row) => row}},
            commit: vi.fn(),
        });
        close = () => sheet.close();
        const root: HTMLElement = sheet.picker.root;
        expect(root.textContent).toContain('Up next');
        draft.profiles.book.labels.Queue = 'Café';
        save();
        expect(sheet.destinationLabel('Queue')).toBe('Up next');
        expect(labels.canonicalize('UP NEXT')).toBe('Queue');
        expect(addStatusLabels(app, 'book')!.label('Queue')).toBe('Café');
        expect(addStatusLabels(app, 'book')!.canonicalize('cafe')).toBe('Queue');
        const input: HTMLInputElement = sheet.picker.input;
        input.value = 'status:"Up next" ';
        input.dispatchEvent(new Event('input', {bubbles: true}));
        expect(sheet.picker.lens.tokens[0].values).toEqual(['Queue']);
        const imported = {title: 'Imported', frontmatter: {Status: 'Up next'}};
        sheet.picker.setRows([...rows, imported]);
        // A committed chip retains its identity. Only a newly typed search sees the imported literal.
        expect(sheet.picker.lens.tokens[0].values).toEqual(['Queue']);
        sheet.picker.setLens({tokens: [], text: 'status:"Up next"'});
        expect(sheet.picker.lens.tokens[0].values).toEqual(['Up next']);
        expect(sheet.picker.items).toEqual([imported]);
        sheet.picker.setRows(rows);
        expect(sheet.picker.lens.tokens[0].values).toEqual(['Queue']);
    } finally {close?.(); dispose(); vi.unstubAllGlobals();}
});

it('updates editor card labels in place and restores the card options on Undo', () => {
    const {app, draft, save, dispose} = setup(), root = document.createElement('div');
    const file = {path: 'Library/Books/Example.md'} as never, fm = {Type: 'book', Status: 'Reading'};
    const media = {file, fm, kind: 'book', medium: 'book' as const, title: 'Example', year: '2025', status: 'Reading'};
    let stop: (() => void) | undefined;
    try {
        renderMediaCard(root, media, createImages(app), 0, undefined, app, release => {stop = release;});
        const status = root.querySelector('.library-status')!;
        expect(status.textContent).toBe('Reading');
        draft.profiles.book.labels.Reading = 'B'.repeat(48);
        save();
        expect(root.querySelector('.library-status')).toBe(status);
        expect(status.textContent).toHaveLength(48);
        draft.options.library = {'link-suggestions.art': false, 'link-suggestions.year': false, 'link-suggestions.status': false};
        save();
        expect(root.querySelector('.library-media-card-cover,.library-media-card-year,.library-status')).toBeNull();
        expect(root.querySelector('.library-media-card-title')?.textContent).toBe('Example');
        draft.options = {};
        draft.profiles.book.labels.Reading = 'Reading';
        save();
        expect(root.querySelectorAll('.library-media-card-cover,.library-media-card-year,.library-status')).toHaveLength(3);
        stop?.();
        draft.profiles.book.labels.Reading = 'Now';
        save();
        expect(root.querySelector('.library-status')?.textContent).toBe('Reading');
    } finally {stop?.(); dispose();}
});

it('retains the command picker filter and selected suggestion when updating a status name', () => {
    const {app, draft, save, dispose} = setup();
    const row = {value: 'Queue', get label() {return statusText('Queue', 'book', app);}, on: true};
    const picker = new NotePicker(app, 'Set status', [row], vi.fn(), update => watchMediaLabels(app, update, 'book'));
    const el = document.createElement('div');
    try {
        picker.inputEl.value = 'que';
        picker.renderSuggestion(row, el);
        el.addClass('is-selected');
        const title = el.querySelector('.suggestion-title');
        draft.profiles.book.labels.Queue = 'Weekend';
        save();
        expect(picker.inputEl.value).toBe('que');
        expect(picker.getSuggestions('Queue')).toEqual([row]);
        expect(picker.getSuggestions('week')).toEqual([row]);
        expect(el.querySelector('.suggestion-title')).toBe(title);
        expect(title?.textContent).toBe('Weekend');
        expect(el.classList.contains('is-selected')).toBe(true);
        picker.onClose();
        draft.profiles.book.labels.Queue = 'Queue';
        save();
        expect(title?.textContent).toBe('Weekend');
    } finally {dispose();}
});

it('updates the Seen filter without changing its selection and stops on leaving the done screen', () => {
    const {app, draft, save, dispose} = setup();
    const host = document.createElement('div'), leave: Array<() => void> = [], redraw = vi.fn();
    vi.spyOn(modules, 'chunkNow').mockReturnValue({});
    vi.spyOn(sheets, 'openOneAtATime').mockImplementation((_app, spec) => {
        spec.doneControls!(host, redraw, release => leave.push(release));
    });
    try {
        seenAttention({app, rows: [{file: {path: 'Example.md'}, frontmatter: {Status: 'Queue'}, title: 'Example'}],
            sorted: {keys: () => new Set()}, quickDeps: vi.fn()} as never)[0].open();
        const select = host.querySelector('select')!;
        select.value = 'Queue';
        select.dispatchEvent(new Event('change'));
        draft.profiles.movie.labels.Queue = 'Friday';
        save();
        expect(redraw).toHaveBeenCalledTimes(1);
        expect(select.value).toBe('Queue');
        expect(select.selectedOptions[0].textContent).toBe('Friday');
        leave.forEach(stop => stop());
        draft.profiles.movie.labels.Queue = 'Queue';
        save();
        expect(select.selectedOptions[0].textContent).toBe('Friday');
    } finally {dispose();}
});

it('keeps distinct v1 accents in search and Add and refuses to guess a folded alias', () => {
    const {app} = createMockApp(), config = defaultMovieCustomization();
    config.labels.Queue = 'Shelf';
    config.labels.Backlog = 'Shélf';
    config.labels.Index = 'Café';
    const release = bindMovieCustomization(app, () => config);
    try {
        const raw = new Set(['queue', 'backlog']), definition = schema('movie', app, raw);
        const search = (text: string) => parseTyped('status:"' + text + '"', definition).tokens[0].values![0];
        const add = movieAddFields(app);
        const inputs = ['Shelf', 'Shélf', 'ＳＨＥＬＦ', 'SHE\u0301LF', 'Shèlf', 'cafe'];
        const expected = ['Queue', 'Backlog', 'Queue', 'Backlog', 'Shèlf', 'Index'];
        expect.soft(inputs.map(search)).toEqual(expected);
        expect.soft(inputs.map(add.canonicalize)).toEqual(expected);
        raw.add('shelf');
        expect(search('Shélf')).toBe('Shélf');
        config.labels.Queue = 'Later';
        expect(add.canonicalize('Shelf')).toBe('Queue');
        const profile = defaultCustomizationDraft().profiles.movie;
        const changed = {...profile, labels: {...profile.labels, Queue: 'Shelf', Backlog: 'Shélf'}};
        expect(() => validateTitleProfile(changed, changed)).not.toThrow();
        expect(() => validateTitleProfile(changed, profile)).toThrow();
    } finally {release();}
});
