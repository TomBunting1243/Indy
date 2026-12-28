import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {installObsidianDom} from './obsidian-mock';
import {mountSetupGuide} from '../src/setup-guide';
import type {GuideVisit, GuideView} from '../src/setup-guide-model';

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
let controller: AbortController;
let dialog: HTMLDialogElement;
let title: HTMLElement;
let tools: HTMLElement;
let host: HTMLElement;
const request = vi.fn();
const restore: Array<() => void> = [];

function domMethod(proto: object, name: string, value: unknown) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (descriptor) return;
    Object.defineProperty(proto, name, {configurable: true, value});
    restore.push(() => {Reflect.deleteProperty(proto, name);});
}

beforeEach(() => {
    domMethod(HTMLElement.prototype, 'appendText', function (this: HTMLElement, text: string) {this.append(text);});
    domMethod(DocumentFragment.prototype, 'createSpan', HTMLElement.prototype.createSpan);
    domMethod(DocumentFragment.prototype, 'createDiv', HTMLElement.prototype.createDiv);
    vi.stubGlobal('fetch', request);
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'clear').mockImplementation(() => {});
    dialog = document.body.createEl('dialog');
    dialog.open = true;
    title = dialog.createEl('h2', {text: 'Welcome to Library', attr: {tabindex: '-1'}});
    tools = dialog.createDiv('library-guide-tools');
    host = dialog.createDiv();
    controller = new AbortController();
});

afterEach(() => {
    controller.abort();
    dialog.remove();
    for (const release of restore.splice(0)) release();
    try {
        expect(request).not.toHaveBeenCalled();
        expect(Storage.prototype.getItem).not.toHaveBeenCalled();
        expect(Storage.prototype.setItem).not.toHaveBeenCalled();
        expect(Storage.prototype.removeItem).not.toHaveBeenCalled();
        expect(Storage.prototype.clear).not.toHaveBeenCalled();
    } finally {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    }
});

function mount(visit: GuideVisit = {}) {
    controller.abort();
    host.replaceChildren();
    tools.replaceChildren();
    title.textContent = 'Welcome to Library';
    controller = new AbortController();
    mountSetupGuide(host, controller.signal, tools, false, title, visit);
}

function el<T extends HTMLElement = HTMLElement>(selector: string, parent = host) {
    const item = parent.querySelector<T>(selector);
    expect(item, selector).toBeTruthy();
    return item!;
}
function button(label: string, parent = host) {
    const match = [...parent.querySelectorAll<HTMLButtonElement>('button')].find(item =>
        !item.closest('[hidden]') && (item.textContent?.trim() === label || item.getAttribute('aria-label') === label));
    expect(match, label).toBeDefined();
    return match!;
}
const tool = (label: string) => button(label, tools);
const view = (expected: GuideView) => expect(el('.ls-workflow').dataset.view).toBe(expected);
function finishField(label: string) {
    const input = el<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('.library-finish [aria-label="' + label + '"]');
    expect(input.closest('[hidden]')).toBeNull();
    return input;
}
function enter(label: string, value: string) {
    const input = finishField(label);
    input.value = value;
    expect(input.value).toBe(value);
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', {bubbles: true}));
}

function chooseMedium(label: string) {
    el('.jp-title').click();
    const options = [...dialog.querySelectorAll<HTMLElement>('[role=menuitemradio]')];
    const option = options.find(item => item.textContent?.trim() === label);
    expect(option, label).toBeDefined();
    option!.click();
}
function pick(text: string) {
    const option = [...host.querySelectorAll<HTMLElement>('.jp-results [role=option]')]
        .find(row => row.textContent?.includes(text));
    expect(option, text).toBeDefined();
    option!.click();
}
function type(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
    input.value = text;
    input.dispatchEvent(new Event('input', {bubbles: true}));
}
const primary = () => el<HTMLButtonElement>('.jp-actions .mod-cta');
const destination = (value: string) => el('[data-value="' + value + '"]').click();
const manualTitle = () => el<HTMLInputElement>('.jp-step input[aria-label="Title"]');
const quickNote = () => el<HTMLTextAreaElement>('.jp-step textarea[aria-label="Quick note"]');
function exerciseAndReturn() {
    tool('Handbook').click();
    button('Try adding Vertigo').click();
    view('add');
    expect(el<HTMLInputElement>('.jp-input').value).toBe('Vertigo');
    tool('Back').click();
    view('handbook');
    tool('Back').click();
    view('manual');
}

it('restores independent manual drafts after an exercise and switching media', () => {
    mount();
    chooseMedium('Books');
    button('Add without lookup').click();
    type(manualTitle(), 'The Left Hand of Darkness');
    button('Reading').click();
    exerciseAndReturn();
    expect(manualTitle().value).toBe('The Left Hand of Darkness');
    expect(button('Reading').getAttribute('aria-checked')).toBe('true');
    button('Back to search').click();
    chooseMedium('Movies');
    button('Add without lookup').click();
    expect(manualTitle().value).not.toBe('The Left Hand of Darkness');
    type(manualTitle(), 'The Third Man');
    type(quickNote(), 'Vienna at night');
    exerciseAndReturn();
    expect(manualTitle().value).toBe('The Third Man');
    expect(quickNote().value).toBe('Vienna at night');
    button('Back to search').click();
    chooseMedium('Books');
    button('Add without lookup').click();
    expect(manualTitle().value).toBe('The Left Hand of Darkness');
    expect(button('Reading').getAttribute('aria-checked')).toBe('true');
    expect(host.querySelector('[aria-label="Quick note"]')).toBeNull();
    button('Back to search').click();
    chooseMedium('Movies');
    button('Add without lookup').click();
    expect(manualTitle().value).toBe('The Third Man');
    expect(quickNote().value).toBe('Vienna at night');
});

it.each(['Library only', 'Library and Index'])('keeps a manual movie draft submittable after a nested Add switches to %s', change => {
    mount();
    button('Add without lookup').click();
    const title = 'The Red Shoes';
    const note = 'Recommended for the ballet sequence';
    type(manualTitle(), title);
    type(quickNote(), note);
    button('Backlog').click();

    tool('Search').click();
    view('search');
    tool('Add').click();
    view('add');
    button('Library', el('.jp-seg-source')).click();
    expect(button('Library', el('.jp-seg-source')).getAttribute('aria-pressed')).toBe('true');
    if (change === 'Library and Index') {
        destination('Index');
        expect(el('[data-value=Index]').getAttribute('aria-pressed')).toBe('true');
    }
    tool('Back').click();
    view('search');
    tool('Back').click();
    view('manual');
    expect(manualTitle().value).toBe(title);
    expect(quickNote().value).toBe(note);
    expect(button('Backlog').getAttribute('aria-checked')).toBe('true');
    expect(primary().disabled).toBe(false);
    primary().click();
    expect(el('.ls-add__receipt').textContent).toContain('Backlog');
    button('Open', el('.ls-add__receipt')).click();
    view('note');
    expect(el('h1').textContent).toBe(title);
    expect(el('.ls-note').textContent).toContain(note);
    tool('Back').click();
    button('Undo', el('.ls-add__receipt')).click();
    view('manual');
    expect(manualTitle().value).toBe(title);
    expect(quickNote().value).toBe(note);
    expect(primary().disabled).toBe(false);
    button('Back to search').click();
    view('add');
    expect(button('TMDB', el('.jp-seg-source')).getAttribute('aria-pressed')).toBe('true');
    expect(el('[data-value=Backlog]').getAttribute('aria-pressed')).toBe('true');
});

it('resumes a cancelled manual watch for the same movie but starts clean when the title changes', () => {
    const visit: GuideVisit = {};
    mount(visit);
    button('Add without lookup').click();
    type(manualTitle(), 'The Red Shoes');
    type(quickNote(), 'Ballet recommendation');
    button('Watched').click();
    button('Continue').click();
    view('activity');
    enter('Review', 'Loved the ballet sequence');
    enter('Viewing notes', 'Restored print');
    enter('Watched on', 'Service or format');
    enter('Name', 'Blu-ray');
    enter('Grade', 'A');
    enter('Watched', '2020-02-01');
    button('Cancel').click();

    view('manual');
    expect(manualTitle().value).toBe('The Red Shoes');
    type(manualTitle(), '');
    type(manualTitle(), '  The Red Shoes  ');
    button('Continue').click();
    expect(finishField('Review').value).toBe('Loved the ballet sequence');
    expect(finishField('Viewing notes').value).toBe('Restored print');
    expect(finishField('Watched on').value).toBe('Service or format');
    expect(finishField('Name').value).toBe('Blu-ray');
    expect(finishField('Grade').value).toBe('A');
    expect(finishField('Watched').value).toBe('2020-02-01');
    button('Cancel').click();

    type(manualTitle(), 'The Third Man');
    expect(quickNote().closest('[hidden]')).toBeNull();
    expect(quickNote().value).toBe('Ballet recommendation');
    type(quickNote(), 'Film noir recommendation');
    button('Continue').click();
    view('activity');
    expect(finishField('Review').value).toBe('');
    expect(finishField('Viewing notes').value).toBe('');
    expect(finishField('Watched on').value).toBe('');
    enter('Watched on', 'Service or format');
    expect(finishField('Name').value).toBe('');
    enter('Watched on', '');
    expect(finishField('Grade').value).toBe('');
    expect(finishField('Watched').value).not.toBe('2020-02-01');
    enter('Watched', '2021-03-02');
    enter('Review', 'Vienna at night');
    button('Log watch').click();
    button('Open', el('.ls-add__receipt')).click();
    view('note');
    expect(el('h1').textContent).toBe('The Third Man');
    expect(el('.ls-note').textContent).toContain('Vienna at night');
    expect(el('.ls-note').textContent?.match(/Film noir recommendation/g)).toHaveLength(1);
    expect(el('.ls-note').textContent).not.toContain('Ballet recommendation');
    controller.abort();
    const library = visit.practice!.items.filter(row => row.inLibrary);
    expect(library.some(row => row.title.trim() === 'The Red Shoes')).toBe(false);
    expect(library.filter(row => row.manual)).toMatchObject([
        {title: 'The Third Man', status: 'Watched', note: 'Film noir recommendation',
            log: ['2021-03-02 · Watched · Vienna at night']},
    ]);
});

function returnToOuterManual() {
    button('Back to search').click();
    view('add');
    tool('Back').click();
    view('search');
    tool('Back').click();
    view('manual');
}

function pendingWatchAfterUndo(visit: GuideVisit = {}, firstStatus: 'Queue' | 'Watched' = 'Queue', nested = false) {
    mount(visit);
    button('Add without lookup').click();
    if (nested) {
        tool('Search').click();
        tool('Add').click();
        button('Add without lookup').click();
    }
    type(manualTitle(), 'Brief Encounter');
    button(firstStatus).click();
    if (firstStatus === 'Watched') {
        button('Continue').click();
        button('Log watch').click();
    } else primary().click();
    if (nested) returnToOuterManual();
    type(manualTitle(), 'The Red Shoes');
    button('Watched').click();
    button('Continue').click();
    enter('Review', 'Loved the ballet sequence');
    button('Cancel').click();
    expect(el('.ls-add__receipt').textContent).toContain('Brief Encounter');
    button('Undo', el('.ls-add__receipt')).click();
    if (nested) {
        expect(manualTitle().value).toBe('Brief Encounter');
        returnToOuterManual();
    }
    expect(manualTitle().value).toBe('The Red Shoes');
}

it.each(['The Red Shoes', 'The Third Man'])('keeps a pending manual watch tied to its title after Undo and continuing with %s', title => {
    pendingWatchAfterUndo();
    if (title !== 'The Red Shoes') type(manualTitle(), title);
    button('Continue').click();
    expect(finishField('Review').value).toBe(title === 'The Red Shoes' ? 'Loved the ballet sequence' : '');
});

it.each(['outer', 'nested'])('preserves a nested manual Add when saving a pending watch after Undo of the %s Add', origin => {
    const visit: GuideVisit = {};
    pendingWatchAfterUndo(visit, 'Watched', origin === 'nested');
    tool('Search').click();
    tool('Add').click();
    button('Add without lookup').click();
    type(manualTitle(), 'The Third Man');
    type(quickNote(), 'Vienna at night');
    button('Queue').click();
    primary().click();
    expect(el('.ls-add__receipt').textContent).toContain('The Third Man');
    returnToOuterManual();
    expect(manualTitle().value).toBe('The Red Shoes');
    button('Continue').click();
    expect(finishField('Review').value).toBe('Loved the ballet sequence');
    enter('Watched', '2021-03-02');
    button('Log watch').click();
    controller.abort();
    const movies = visit.practice!.items.filter(row => row.manual && row.inLibrary);
    expect(movies).toHaveLength(2);
    expect(movies.find(row => row.title === 'The Third Man')).toMatchObject({status: 'Queue', note: 'Vienna at night', log: []});
    expect(movies.find(row => row.title === 'The Red Shoes')).toMatchObject({
        status: 'Watched', log: ['2021-03-02 · Watched · Loved the ballet sequence'],
    });
});

it('requires a dated start and prevents moving an active game out through either Add source', () => {
    const visit: GuideVisit = {};
    mount(visit);
    chooseMedium('Games');
    pick('A Short Hike');
    expect(primary().disabled).toBe(true);
    destination('In Progress');
    pick('A Short Hike');
    expect(primary().textContent).toContain('Start playing');
    primary().click();
    view('activity');
    enter('Started', '');
    expect(button('Start').disabled).toBe(true);
    enter('Started', '2022-03-04');
    button('Start').click();
    view('note');
    tool('Back').click();
    view('add');
    destination('Queue');
    pick('A Short Hike');
    expect(primary().disabled).toBe(true);
    button('Library', el('.jp-seg-source')).click();
    pick('A Short Hike');
    expect(primary().disabled).toBe(true);
    controller.abort();
    expect(visit.practice!.items.find(row => row.id === 'game')).toMatchObject({
        status: 'In progress', started: '2022-03-04',
    });
});

it('finishes an existing series with a date and grade only through lookup', () => {
    const visit: GuideVisit = {};
    mount(visit);
    chooseMedium('TV');
    button('Add without lookup').click();
    expect(el('.jp-step').textContent).not.toContain('Finished');
    button('Back to search').click();
    destination('Completed');
    expect(host.querySelector('[aria-label="Add without lookup"]:not([hidden])')).toBeNull();
    pick('The Twilight Zone');
    primary().click();
    view('finish');
    enter('Finished', '2099-01-01');
    expect(button('Mark finished').disabled).toBe(true);
    enter('Finished', '2021-01-02');
    enter('Grade', 'A');
    button('Mark finished').click();
    view('add');
    expect(button('Open', el('.ls-add__receipt')).disabled).toBe(false);
    expect(button('Undo', el('.ls-add__receipt')).disabled).toBe(false);
    controller.abort();
    expect(visit.practice!.items.find(row => row.id === 'tv')).toMatchObject({
        status: 'Finished', grade: 'A', lastFinished: '2021-01-02', episode: 7,
    });
});

it('consumes a quick note exactly once when logging a watch from an existing movie', () => {
    const visit: GuideVisit = {};
    mount(visit);
    pick('1958');
    primary().click();
    expect(el('.ls-add__receipt').textContent).toContain('Queue');
    destination('Completed');
    pick('1958');
    button('Details…').click();
    type(quickNote(), 'Restored print');
    el('.jp-step .mod-cta').click();
    enter('Watched', '2020-02-01');
    button('Log watch', el('.jp-step')).click();
    view('add');
    const receipt = el('.ls-add__receipt');
    expect(button('Undo', receipt).disabled).toBe(false);
    button('Open', receipt).click();
    expect(el('.ls-note').textContent?.match(/Restored print/g)).toHaveLength(1);
    tool('Back').click();
    pick('1958');
    button('Details…').click();
    expect(quickNote().value).toBe('');
    el('.jp-step .mod-cta').click();
    enter('Watched', '2021-02-01');
    button('Log rewatch', el('.jp-step')).click();
    controller.abort();
    const movie = visit.practice!.items.find(row => row.id === 'movie')!;
    expect(movie.log).toHaveLength(2);
    expect(movie.note).toBe('Restored print');
});

it('keeps the picker layout on a note round trip but isolates a fresh visit', () => {
    mount();
    const layout = (name: string) => button(name, el('.jp-view'));
    expect(layout('Posters').getAttribute('aria-pressed')).toBe('true');
    layout('List').click();
    pick('1958');
    primary().click();
    button('Open', el('.ls-add__receipt')).click();
    view('note');
    tool('Back').click();
    expect(layout('List').getAttribute('aria-pressed')).toBe('true');
    mount();
    expect(layout('Posters').getAttribute('aria-pressed')).toBe('true');
});
