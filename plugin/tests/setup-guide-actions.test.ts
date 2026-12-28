import {afterEach, beforeEach, expect, it, onTestFinished, vi} from 'vitest';
import {installObsidianDom} from './obsidian-mock';
import {mountSetupGuide} from '../src/setup-guide';
import {createPractice, guideEpisodes, type GuideMedium, type GuideVisit} from '../src/setup-guide-model';
import {guideThumbnails} from '../src/setup-guide-thumbnails';

// Render the host's fields with the shared DOM controls. Keep the real finish sheet,
// status menu, note, practice navigation and save/Undo handlers under test.
vi.mock('obsidian', async original => {
    const api = await original<typeof import('./obsidian-mock')>();
    class Text extends api.TextComponent {
        onChanged() {this.inputEl.dispatchEvent(new Event('input', {bubbles: true}));}
    }
    class Setting {
        settingEl: HTMLElement;
        controlEl: HTMLElement;
        constructor(parent: HTMLElement) {
            const row = this.settingEl = parent.createDiv('setting-item');
            row.hide = () => {row.hidden = true;};
            row.toggle = visible => {row.hidden = !visible;};
            this.controlEl = row.createDiv('setting-item-control');
        }
        setName(value: string) {this.settingEl.createDiv({cls: 'setting-item-name', text: value}); return this;}
        setDesc(value: string) {
            const desc = this.settingEl.querySelector('.setting-item-description') ?? this.settingEl.createDiv('setting-item-description');
            desc.textContent = value;
            return this;
        }
        setClass(cls: string) {this.settingEl.addClass(cls); return this;}
        addText(build: (field: Text) => void) {build(new Text(this.controlEl)); return this;}
        addTextArea(build: (field: InstanceType<typeof api.TextAreaComponent>) => void) {build(new api.TextAreaComponent(this.controlEl)); return this;}
        addDropdown(build: (field: InstanceType<typeof api.DropdownComponent>) => void) {build(new api.DropdownComponent(this.controlEl)); return this;}
        addToggle(build: (field: InstanceType<typeof api.ToggleComponent>) => void) {build(new api.ToggleComponent(this.controlEl)); return this;}
    }
    class SettingGroup {
        constructor(readonly parent: HTMLElement) {}
        addSetting(build: (setting: Setting) => void) {build(new Setting(this.parent)); return this;}
    }
    return {...api, SettingGroup, Setting};
});

installObsidianDom();
let dialog: HTMLDialogElement;
let lifetime: AbortController;
let visit: GuideVisit;
beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    for (const name of ['setItem', 'removeItem', 'clear'] as const) vi.spyOn(Storage.prototype, name).mockImplementation(() => {});
    lifetime = new AbortController();
    dialog = document.body.createEl('dialog');
    dialog.open = true;
});
afterEach(() => {
    lifetime.abort();
    dialog.remove();
    try {
        expect(fetch).not.toHaveBeenCalled();
        for (const name of ['setItem', 'removeItem', 'clear'] as const) expect(Storage.prototype[name]).not.toHaveBeenCalled();
    } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    }
});

function el<T extends HTMLElement = HTMLElement>(selector: string) {
    const node = dialog.querySelector<T>(selector);
    expect(node, selector).not.toBeNull();
    return node!;
}
function note(id: GuideMedium, episode?: number) {
    const practice = createPractice();
    practice.view = 'note';
    practice.id = id;
    const initial = practice.items.find(item => item.id === id)!;
    initial.inLibrary = true;
    if (episode !== undefined) initial.episode = episode;
    visit = {practice};
    mount();
    expect(el('.ls-note h1').textContent).toContain(initial.title);
    return () => visit.practice!.items.find(item => item.id === id)!;
}
function mount() {
    const title = dialog.createEl('h2', {text: 'Library'});
    const tools = dialog.createDiv();
    mountSetupGuide(dialog.createDiv(), lifetime.signal, tools, false, title, visit);
}
function undoAndReopen() {
    click('Undo');
    expect(el('.ls-workflow__notice').hidden).toBe(true);
    // The shell exports its active state to the visit when a screen unmounts.
    lifetime.abort();
    dialog.replaceChildren();
    lifetime = new AbortController();
    mount();
}
function button(label: string) {
    const found = [...dialog.querySelectorAll('button')].find(node => !node.closest('[hidden]') &&
        (node.getAttribute('aria-label') === label || node.textContent?.trim() === label));
    expect(found, label).toBeDefined();
    return found!;
}
function click(label: string) {
    const target = button(label);
    expect(target.disabled, label).toBe(false);
    target.click();
}
function enter(label: string, value: string) {
    const input = el<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('.library-finish [aria-label="' + label + '"]');
    expect(input.closest('[hidden]')).toBeNull();
    input.value = value;
    expect(input.value).toBe(value);
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', {bubbles: true}));
}
function move(from: string, to: string) {
    const anchor = el<HTMLButtonElement>('[data-fd-control="guide-status"]');
    // Dated chips append the activity date to their accessible name.
    expect(anchor.getAttribute('aria-label')?.split(',')[0]).toBe('Status ' + from);
    anchor.click();
    expect(el('[role="menuitemradio"][aria-checked="true"]').textContent?.trim()).toBe(from);
    click(to);
}
function embeddedImages() {
    const images = [...dialog.querySelectorAll('img')];
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) {
        expect(image.src).toMatch(/^data:image\/(?:jpeg|png|webp);base64,/);
        expect(image.hasAttribute('srcset')).toBe(false);
    }
}
function gallery() {
    embeddedImages();
    return [...dialog.querySelectorAll<HTMLImageElement>('.ls-note-gallery img')].map(image => image.src);
}

it('moves a show from its note status menu and restores the episode position on Undo', () => {
    const show = note('tv');
    move('Watching', 'Queue');
    expect(show()).toMatchObject({status: 'Queue', episode: 7});
    expect(button('Status Queue').getAttribute('aria-expanded')).toBe('false');
    expect(dialog.querySelector('[role="menu"]')).toBeNull();
    undoAndReopen();
    expect(show()).toMatchObject({status: 'Watching', episode: 7});
    expect(button('Status Watching')).toBeDefined();
    expect(el('.ls-note').textContent).toContain(guideEpisodes[7]);
});

it('returns a finished series to its note from the Handbook until the viewer resumes Watching', () => {
    const show = note('tv');
    move('Watching', 'Finished');
    click('Mark finished');
    expect(show()).toMatchObject({status: 'Finished', episode: 7});
    const history = [...show().log];
    click('Handbook');
    click('Log an episode');
    click('Try logging an episode');
    expect(el('.ls-note h1').textContent).toContain('The Twilight Zone');
    expect(dialog.querySelector('.library-header-primary, .library-finish')).toBeNull();
    expect(show()).toMatchObject({status: 'Finished', episode: 7, log: history});
    move('Finished', 'Watching');
    click('Mark S1 E8 watched');
    click('Mark watched');
    expect(show()).toMatchObject({status: 'Watching', episode: 8});
    expect(show().log.slice(1)).toEqual(history);
});

it('records the selected watch date, advances one episode and undoes only the latest watch', () => {
    const show = note('tv');
    click('Mark S1 E8 watched');
    expect(el('.library-finish').textContent).toContain('Time Enough at Last');
    enter('Watched', '2099-01-01');
    expect(button('Mark watched').disabled).toBe(true);
    click('On release');
    expect(el<HTMLInputElement>('input[aria-label="Watched"]').value).toBe('1959-11-20');
    click('Mark watched');
    expect(show()).toMatchObject({episode: 8, status: 'Watching'});
    expect(el('.title-reading').textContent).toContain('20 Nov 1959');
    expect(el('.title-reading').textContent).toContain('Time Enough at Last');
    const first = [...show().log];
    click('Mark S1 E9 watched');
    click('Mark watched');
    expect(show().episode).toBe(9);
    undoAndReopen();
    expect(show()).toMatchObject({episode: 8, log: first});
    expect(button('Mark S1 E9 watched')).toBeDefined();
});

it('marks the season finale without finishing the series and restores it on Undo', () => {
    const show = note('tv', guideEpisodes.length - 1);
    const action = 'Mark S1 E' + guideEpisodes.length + ' watched';
    click(action);
    click('Mark watched');
    expect(show()).toMatchObject({status: 'Watching', episode: guideEpisodes.length});
    expect(el('.title-reading').textContent).toContain(guideEpisodes.at(-1));
    expect(dialog.querySelector('.library-header-primary')).toBeNull();
    undoAndReopen();
    expect(button(action)).toBeDefined();
    expect(show().episode).toBe(guideEpisodes.length - 1);
});

it('validates page numbers, saves progress and keeps the first log when finishing is undone', () => {
    const book = note('book');
    click('Update progress…');
    const page = el<HTMLInputElement>('input[aria-label="Current page"]');
    expect(page.value).toBe('84');
    for (const value of ['', '-1', '1.5', '321']) {
        enter('Current page', value);
        expect(page.getAttribute('aria-invalid')).toBe('true');
        expect(button('Save').disabled).toBe(true);
        expect(book()).toMatchObject({page: 84, log: []});
    }
    enter('Current page', '160');
    expect(el('.setting-item-description').textContent).toContain('50%');
    enter('Note', 'At the halfway point');
    click('Save');
    expect(book()).toMatchObject({page: 160, status: 'Reading'});
    expect(el('.ls-note').textContent).toContain('Page 160 of 320');
    expect(el('.title-reading').textContent).toContain('At the halfway point');
    const first = [...book().log];
    click('Update progress…');
    enter('Current page', '320');
    click('Save');
    expect(book()).toMatchObject({page: 320, status: 'Finished'});
    expect(book().log).toHaveLength(2);
    expect(button('Read again…')).toBeDefined();
    undoAndReopen();
    expect(book()).toMatchObject({page: 160, status: 'Reading', log: first});
    expect(button('Update progress…')).toBeDefined();
});

it('keeps a finished reading log across requeue, restart and Undo', () => {
    const book = note('book');
    click('Update progress…');
    enter('Current page', '320');
    click('Save');
    const finished = [...book().log];
    move('Finished', 'Queue');
    expect(book()).toMatchObject({page: 320, status: 'Queue', log: finished});
    move('Queue', 'Reading');
    expect(book()).toMatchObject({page: 0, status: 'Reading', log: finished});
    undoAndReopen();
    expect(book()).toMatchObject({page: 320, status: 'Queue', log: finished});
});

function readFromLibrary(action: 'Move to reading' | 'Update', title = 'The Hobbit') {
    // The picker renders result metadata with Obsidian's appendText helper.
    if (!Object.hasOwn(HTMLElement.prototype, 'appendText')) {
        Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value: HTMLElement.prototype.append});
        onTestFinished(() => { Reflect.deleteProperty(HTMLElement.prototype, 'appendText'); });
    }
    click('Add');
    el('.jp-title').click();
    click('Books');
    click('Library');
    const row = [...dialog.querySelectorAll<HTMLElement>('.jp-results [role=option]')]
        .find(option => option.textContent?.includes(title));
    expect(row, title).toBeDefined();
    row!.click();
    el('[data-value=Reading]').click();
    click(action);
    expect(el('.ls-add__receipt').textContent).toContain(title);
}

it.each(['Finished', 'Queue'])('restarts a completed book from %s via Add and restores the prior read on Undo', status => {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date(2026, 0, 2, 12));
    const book = note('book');
    click('Update progress…');
    enter('Started', '2025-12-01');
    enter('Current page', '320');
    click('Save');
    if (status === 'Queue') move('Finished', 'Queue');
    const prior = {...book(), log: [...book().log]};
    expect(prior).toMatchObject({status, page: 320, started: '2025-12-01', lastFinished: '2026-01-02'});
    expect(prior.log).toHaveLength(1);

    vi.setSystemTime(new Date(2026, 0, 3, 12));
    readFromLibrary('Move to reading');
    expect(book()).toMatchObject({...prior, status: 'Reading', page: 0, started: '2026-01-03'});
    click('Open');
    click('Update progress…');
    expect(el<HTMLInputElement>('input[aria-label="Current page"]').value).toBe('0');
    expect(el('.setting-item-description').textContent).toContain('of 320');
    expect(el<HTMLInputElement>('input[aria-label="Started"]').value).toBe('2026-01-03');
    click('Cancel');
    click('Back');
    undoAndReopen();
    expect(book()).toEqual(prior);
});

it('keeps partial progress and the original start date when updating Reading via Add', () => {
    const book = note('book');
    click('Update progress…');
    enter('Started', '2022-09-01');
    enter('Current page', '160');
    click('Save');
    const log = [...book().log];
    readFromLibrary('Update');
    expect(book()).toMatchObject({status: 'Reading', page: 160, started: '2022-09-01', log});
});

function queuedManualFinish() {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date(2026, 0, 3, 12));
    const practice = createPractice();
    practice.view = 'note';
    practice.id = 'manual-1';
    practice.items.push({...practice.items.find(item => item.id === 'book')!, id: practice.id, manual: true,
        title: 'Sample book', creator: '', year: 0, poster: '', page: 48, started: '2025-12-01'});
    visit = {practice};
    mount();
    const book = () => visit.practice!.items.find(item => item.id === 'manual-1')!;
    move('Reading', 'Finished');
    enter('Finished', '2026-01-02');
    click('Save');
    move('Finished', 'Queue');
    expect(book()).toMatchObject({status: 'Queue', page: 48, lastFinished: '2026-01-02'});
    expect(book().started).toBeUndefined();
    expect(book().log).toHaveLength(1);
    return book;
}

it.each(['Add', 'status'])('resumes a requeued manual reread with no start date via %s', route => {
    const book = queuedManualFinish();
    const finish = book().log[0];
    click('Update progress…');
    enter('Current page', '17');
    click('Save');
    move('Reading', 'Queue');
    const prior = {...book(), log: [...book().log]};
    expect(prior).toMatchObject({status: 'Queue', page: 17, started: '', lastFinished: '2026-01-02'});
    expect(prior.log).toEqual([expect.stringContaining('Page 17'), finish]);
    if (route === 'Add') readFromLibrary('Move to reading', prior.title);
    else move('Queue', 'Reading');
    expect(book()).toEqual({...prior, status: 'Reading'});
    undoAndReopen();
    expect(book()).toEqual(prior);
});

it('starts a fresh read via Add when a requeued manual book has no progress since finishing', () => {
    const book = queuedManualFinish();
    const prior = {...book(), log: [...book().log]};
    readFromLibrary('Move to reading', prior.title);
    expect(book()).toMatchObject({status: 'Reading', page: 0, started: '2026-01-03',
        lastFinished: prior.lastFinished, log: prior.log});
    undoAndReopen();
    expect(book()).toEqual(prior);
});

it('requires confirmation before finishing a book through the status menu', () => {
    const book = note('book');
    move('Reading', 'Finished');
    expect(book()).toMatchObject({page: 84, status: 'Reading'});
    click('Cancel');
    expect(book()).toMatchObject({page: 84, status: 'Reading', log: []});
    move('Reading', 'Finished');
    enter('Finished', '2022-09-01');
    enter('Review', 'Worth a second read');
    click('Save');
    expect(book()).toMatchObject({page: 320, status: 'Finished'});
    expect(el('.title-reading').textContent).toContain('Worth a second read');
    undoAndReopen();
    expect(book()).toMatchObject({page: 84, status: 'Reading', log: []});
});

it('keeps the title grade and latest date when logging an earlier rewatch, then undoes only that event', () => {
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date(2026, 0, 2, 12));
    const movie = note('movie');
    click('Log watch…');
    click('Today');
    enter('Grade', 'A');
    enter('Viewing notes', 'Balcony');
    click('Save');
    expect(movie()).toMatchObject({status: 'Watched', grade: 'A'});
    expect(el('.title-reading time').getAttribute('datetime')).toBe('2026-01-02');
    expect(el('.title-reading').textContent).toContain('Balcony');
    const first = [...movie().log];
    move('Watched', 'Queue');
    click('Log rewatch…');
    click('Yesterday');
    enter('Grade', 'B');
    click('Save');
    expect(movie()).toMatchObject({status: 'Watched', grade: 'A'});
    expect(el('.library-header-chip.is-grade').textContent).toBe('A');
    expect(el('.lh-chip-date').textContent).toBe('2 Jan 2026');
    const history = [...dialog.querySelectorAll('.title-reading')];
    expect(history.map(row => row.querySelector('time')?.getAttribute('datetime')))
        .toEqual(['2026-01-02', '2026-01-01']);
    expect(history[0].textContent).toContain('Watched · A');
    expect(history[1].textContent).toContain('Rewatched · B');
    undoAndReopen();
    expect(movie()).toMatchObject({status: 'Queue', grade: 'A', log: first});
    expect(dialog.querySelectorAll('.title-reading')).toHaveLength(1);
    expect(el('.title-reading time').getAttribute('datetime')).toBe('2026-01-02');
    expect(button('Log rewatch…')).toBeDefined();
});

it('starts a game, totals sessions and confirms before abandoning a running playthrough', () => {
    const game = note('game');
    click('Start playing…');
    enter('Started', '2021-02-01');
    click('Start');
    expect(game()).toMatchObject({status: 'In progress', started: '2021-02-01', minutes: 0});
    for (const [hours, total] of [['0.5', 30], ['1.25', 105]] as const) {
        click('Log session…');
        expect(button('Save').disabled).toBe(true);
        enter('Hours', hours);
        enter('Played', '2021-01-31');
        expect(button('Save').disabled).toBe(true);
        enter('Played', '2021-02-02');
        click('Save');
        expect(game().minutes).toBe(total);
        expect(el('.title-reading').textContent).toContain(hours + ' h');
    }
    const history = [...game().log];
    move('In progress', 'Queue');
    expect(el('[role="alertdialog"]').textContent).toContain('Abandoned');
    click('Cancel');
    expect(game()).toMatchObject({status: 'In progress', minutes: 105, log: history});
    move('In progress', 'Queue');
    button('Log session…').focus();
    expect(dialog.querySelector('[role="alertdialog"]')).toBeNull();
    expect(game()).toMatchObject({status: 'In progress', minutes: 105, log: history});
    move('In progress', 'Queue');
    // WebKit can focus the containing dialog between the press and click.
    const confirm = button('End and move');
    const label = confirm.querySelector<HTMLElement>('.fd-btn__label')!;
    label.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, pointerType: 'mouse', buttons: 1}));
    dialog.dispatchEvent(new FocusEvent('focusin', {bubbles: true, relatedTarget: document.activeElement}));
    expect(confirm.isConnected).toBe(true);
    confirm.click();
    expect(game()).toMatchObject({status: 'Queue', minutes: 105});
    expect(game().log[0]).toContain('Abandoned');
    expect(game().log.slice(1)).toEqual(history);
    undoAndReopen();
    expect(game()).toMatchObject({status: 'In progress', minutes: 105, log: history});
});

function screenshots() {
    click('More actions for A Short Hike');
    click('Choose screenshots…');
    embeddedImages();
    expect(el('.library-document-path').textContent).toContain('Library/Video Games/Screenshots');
    expect(button('Use screenshots').disabled).toBe(true);
    for (const name of ['Screenshot 1', 'Screenshot 2']) expect(button(name).getAttribute('aria-pressed')).toBe('false');
}

it('discards screenshot picks on Cancel, saves both in selection order and clears previews on Undo', () => {
    const game = note('game');
    screenshots();
    click('Screenshot 1');
    const stale = button('Use 1 screenshot');
    click('Cancel');
    stale.click();
    expect(game().images).toEqual([]);
    expect(gallery()).toEqual([]);
    screenshots();
    click('Screenshot 2');
    click('Screenshot 1');
    expect(button('Screenshot 2').querySelector('.library-shot-order')?.textContent).toBe('1');
    expect(button('Screenshot 1').querySelector('.library-shot-order')?.textContent).toBe('2');
    click('Use 2 screenshots');
    expect(game()).toMatchObject({images: ['right', 'left'], local: false});
    expect(el('.ls-workflow__notice').textContent).toContain('Library/Video Games/Screenshots');
    expect(gallery()).toEqual([guideThumbnails.game2, guideThumbnails.game1]);
    undoAndReopen();
    expect(game().images).toEqual([]);
    expect(gallery()).toEqual([]);
});

it('shows the simulated poster path beside the game note and undoes the local copy', () => {
    const game = note('game');
    click('More actions for A Short Hike');
    click('Change poster…');
    embeddedImages();
    expect(button('Use this poster').disabled).toBe(true);
    click('Download current poster');
    expect(el('.ls-workflow__notice').textContent).toContain('Library/Video Games/Artwork/A Short Hike (2019) - poster 1.jpg');
    expect(game()).toMatchObject({local: true, images: []});
    undoAndReopen();
    expect(game().local).toBe(false);
    click('More actions for A Short Hike');
    click('Change poster…');
    expect(button('Download current poster').disabled).toBe(false);
});

it('adds the second movie still as an online reference using only embedded previews', () => {
    const movie = note('movie');
    click('Stills');
    embeddedImages();
    expect(button('Add stills').disabled).toBe(true);
    click('Still 2');
    click('Add stills');
    expect(movie()).toMatchObject({local: false, images: ['right']});
    expect(el('.ls-workflow__notice').textContent).toContain('Online');
    expect(gallery()).toEqual([guideThumbnails.movie2]);
    undoAndReopen();
    expect(movie().images).toEqual([]);
    expect(gallery()).toEqual([]);
});

it('offers Grade after a watch, keeps an existing grade in Queue and undoes changes and clearing', () => {
    const movie = note('movie');
    const selector = '[data-fd-control="guide-grade"]';
    expect(dialog.querySelector(selector)).toBeNull();
    click('Log watch…');
    click('Save');
    const log = [...movie().log];
    click('Grade');
    expect(dialog.querySelector('[data-fd-control="grade-clear"]')).toBeNull();
    click('B');
    expect(movie().grade).toBe('B');
    click('Grade B');
    expect(el('[role="menuitemradio"][aria-checked="true"]').textContent?.trim()).toBe('B');
    click('A');
    expect(movie().grade).toBe('A');
    undoAndReopen();
    expect(movie()).toMatchObject({grade: 'B', log});
    move('Watched', 'Queue');
    click('Grade B');
    click('Clear grade');
    expect(movie().grade).toBeUndefined();
    expect(dialog.querySelector(selector)).toBeNull();
    undoAndReopen();
    expect(movie()).toMatchObject({grade: 'B', status: 'Queue', log});
    expect(button('Grade B')).toBeDefined();
});

it('shows the prior finish as a read-only date in the status menu after restarting a book', () => {
    const book = note('book');
    move('Reading', 'Finished');
    enter('Finished', '2022-09-01');
    click('Save');
    move('Finished', 'Reading');
    el<HTMLButtonElement>('[data-fd-control="guide-status"]').click();
    const date = button('Last finished 1 Sep 2022');
    expect(date.disabled).toBe(true);
    date.click();
    expect(book()).toMatchObject({page: 0, status: 'Reading'});
    expect(el('[role="menuitemradio"][aria-checked="true"]').textContent?.trim()).toBe('Reading');
});

function quickNote() {
    click('Quick note');
    return el<HTMLTextAreaElement>('textarea[aria-label="Quick note"]');
}
function draft(field: HTMLTextAreaElement, value: string) {
    field.value = value;
    field.dispatchEvent(new Event('input', {bubbles: true}));
}

it('allows multiline Quick notes, commits with Cmd+Enter and discards edits on Cancel', () => {
    const book = note('book');
    const field = quickNote();
    draft(field, 'First line');
    expect(field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}))).toBe(true);
    expect(book().note).toBeUndefined();
    const text = 'First line\nSecond line';
    draft(field, text);
    field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', metaKey: true, bubbles: true, cancelable: true}));
    expect(el('.ls-note-writing').textContent).toBe(text);
    expect(book().note).toBe(text);
    const edit = quickNote();
    expect(edit.value).toBe(text);
    draft(edit, 'Discard this change');
    click('Cancel');
    expect(el('.ls-note-writing').textContent).toBe(text);
    expect(book().note).toBe(text);
});

it('prefills a manual title’s Quick note, validates Save and restores cleared text on Undo', () => {
    const practice = createPractice();
    practice.view = 'note';
    practice.id = 'manual-1';
    practice.items.push({...practice.items[0], id: practice.id, title: 'Sample title', creator: '', year: 0,
        manual: true, inLibrary: true, note: 'Original'});
    visit = {practice};
    mount();
    const field = quickNote();
    expect(field.value).toBe('Original');
    draft(field, '## Invalid heading');
    button('Save').click();
    expect(dialog.textContent).toContain('Use smaller headings within Quick note.');
    draft(field, 'Revised');
    click('Save');
    expect(el('.ls-note-writing').textContent).toBe('Revised');
    draft(quickNote(), '');
    click('Save');
    expect(dialog.querySelector('.ls-note-writing')).toBeNull();
    undoAndReopen();
    expect(el('.ls-note-writing').textContent).toBe('Revised');
});
