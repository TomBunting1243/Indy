import {readFileSync} from 'node:fs';
import {finishIdentity} from '../src/finish-identity';
import {finishModal} from '../src/finish-sheet';
import {TvFinishForm} from '../src/tv-sheets';
import {SeasonFlowSheet, SeasonWatchedSheet, TvDatesSheet} from '../src/tv-season-sheets';
import {afterEach, expect, it, vi} from 'vitest';
import * as obsidian from 'obsidian';
import moment from 'moment';
import {MARK_FINISHED} from '../src/display-format';
import {registerLibraryMediaCommands} from '../src/library-media-commands';
import {MediaCommandController} from '../src/media-commands';
import type {MediaFolderRevision} from '../src/media-folders';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import type {HeaderActions} from '../src/page-header';
import {ProductionEdits} from '../src/production-edits';
import {TvProductionBridge, type TvBridgeDeps} from '../src/production-bridge-tv';
import {TemplaterCompat, type MomentFactory} from '../src/templater-compat';
import {clearRecentChanges} from '../src/undo-toast';
import {bindTestProviders} from './add-provider-fixture';
import {createMockApp, installObsidianDom, TFile, TFolder} from './obsidian-mock';

// Replace host controls and storage. Keep the registered Add command, both
// finish entry points, their native handlers, and the scoped writes wired up.
vi.mock('obsidian', async importOriginal => {
    const host = await importOriginal<typeof import('./obsidian-mock')>();
    class Text extends host.TextComponent {
        onChanged() {this.inputEl.dispatchEvent(new Event('input', {bubbles: true}));}
    }
    class Setting {
        settingEl: HTMLElement;
        controlEl: HTMLElement;
        constructor(parent: HTMLElement) {
            this.settingEl = parent.createDiv('setting-item');
            this.controlEl = this.settingEl.createDiv();
        }
        setName(name: string) {this.settingEl.dataset.field = name; return this;}
        setDesc(text: string) {
            const info = this.settingEl.createDiv('setting-item-info');
            info.createDiv({cls: 'setting-item-description', text});
            this.settingEl.prepend(info);
            this.controlEl.addClass('setting-item-control');
            return this;
        }
        setClass(cls: string) {this.settingEl.addClass(cls); return this;}
        addDropdown(build: (c: InstanceType<typeof host.DropdownComponent>) => void) {
            build(new host.DropdownComponent(this.controlEl)); return this;
        }
        addTextArea(build: (c: InstanceType<typeof host.TextAreaComponent>) => void) {
            build(new host.TextAreaComponent(this.controlEl)); return this;
        }
        addText(build: (c: Text) => void) {build(new Text(this.controlEl)); return this;}
        addExtraButton(build: (control: {extraSettingsEl: HTMLElement; setIcon(icon: string): unknown; onClick(fn: () => void): unknown}) => void) {
            const extraSettingsEl = this.controlEl.createEl('button');
            const control = {extraSettingsEl, setIcon() {return control;}, onClick(fn: () => void) {extraSettingsEl.onclick = fn; return control;}};
            build(control);
            return this;
        }
        addToggle(build: (c: InstanceType<typeof host.ToggleComponent>) => void) {
            build(new host.ToggleComponent(this.controlEl)); return this;
        }
    }
    class SettingGroup {
        constructor(readonly parent: HTMLElement) {}
        addSetting(build: (s: Setting) => void) {build(new Setting(this.parent)); return this;}
    }
    class Modal {
        containerEl = document.createElement('div');
        modalEl = this.containerEl.createDiv('modal');
        titleEl = this.modalEl.createDiv('modal-title');
        contentEl = this.modalEl.createDiv('modal-content');
        scope = new host.Scope();
        constructor(readonly app: obsidian.App) {}
        setTitle(title: string) {this.titleEl.textContent = title;}
        open() {
            document.body.append(this.containerEl);
            this.modalEl.createEl('button', {cls: 'modal-close-button', text: 'Close'}).onclick = () => this.close();
            this.onOpen();
        }
        close() {this.containerEl.remove(); this.onClose();}
        onOpen() {}
        onClose() {}
    }
    class Notice {
        containerEl = document.body.createDiv('notice');
        messageEl = this.containerEl.createDiv('notice-message');
        constructor(content: string | DocumentFragment) {this.messageEl.append(content);}
        hide() {this.containerEl.remove();}
    }
    return {...host, Modal, Notice, Setting, SettingGroup, TextComponent: Text};
});

const root = 'Library/TV';
const today = '2026-05-07';
const release = '2026-01-15';
const title = 'Blue Kite';
const otherTitle = 'Soft Rain';
const finish = '.library-tv-native.library-finish-modal';
const picker = '.jp-modal';
const cleanup: Array<() => void> = [];
afterEach(() => {
    document.querySelector<HTMLButtonElement>(finish + ' .modal-close-button')?.click();
    document.querySelector<HTMLButtonElement>(picker + ' .modal-close-button')?.click();
    while (cleanup.length) cleanup.pop()!();
    clearRecentChanges();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

function fixture(otherRelease = '2026-05-08') {
    installObsidianDom();
    vi.setSystemTime(new Date(2026, 4, 7, 12));
    const proto = DocumentFragment.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, 'createDiv');
    Object.defineProperty(proto, 'createDiv', {value: HTMLElement.prototype.createDiv, configurable: true});
    cleanup.push(() => {
        if (original) Object.defineProperty(proto, 'createDiv', original);
        else Reflect.deleteProperty(proto, 'createDiv');
    });
    const f = createMockApp(), vault = f.raw.vault;
    const folder = new TFolder(root);
    f.files.set(root, folder);
    const note = (name: string, id: number, aired: string) => {
        const fm = {Type: 'TV', Title: name, Status: 'Queue', tmdb_id: id, 'First Aired': aired};
        const file = f.addFile(root + '/' + name + '.md', '---\n' + obsidian.stringifyYaml(fm) + '---\nMy notes.\n');
        folder.children.push(file);
        return file;
    };
    const first = note(title, 31, release), second = note(otherTitle, 32, otherRelease);
    const fm = (file: TFile) => splitMediaFrontmatter(f.texts.get(file.path)!).fm;
    const read = (): MediaFolderRevision => ({revision: 1, selection: {version: 1, paths: {tv: root}}});
    Object.assign(vault, {
        configDir: '.obsidian',
        getFolderByPath: (path: string) => f.files.get(path) instanceof TFolder ? f.files.get(path) : null,
        readBinary: async (file: TFile) => new TextEncoder().encode(await vault.adapter.read(file.path)).buffer,
    });
    Object.assign(vault.adapter, {stat: async (path: string) => {
        const file = f.files.get(path);
        return file instanceof TFile ? {type: 'file', ...file.stat} : null;
    }});
    Object.assign(f.raw.metadataCache, {
        on: vault.on, offref: vault.offref, getFileCache: (file: TFile) => ({frontmatter: fm(file)}),
    });
    return {...f, first, second, fm, read};
}

async function openAdd(f: ReturnType<typeof fixture>) {
    const transport = vi.fn(() => {throw new Error('Unexpected network');});
    vi.stubGlobal('fetch', transport);
    vi.stubGlobal('requestUrl', transport);
    vi.stubGlobal('app', f.app);
    vi.stubGlobal('moment', moment);
    let run!: NonNullable<obsidian.Command['checkCallback']>;
    class Host extends obsidian.Plugin {
        addCommand(command: obsidian.Command) {
            if (command.id === 'add-tv') run = command.checkCallback!;
            return command;
        }
    }
    const plugin = new Host(f.app, {} as never);
    Object.assign(f.raw, {secretStorage: {getSecret: () => null}, plugins: {getPlugin: (id: string) => id === 'jack-library' ? plugin : null}});
    const compat = new TemplaterCompat(f.app, {...obsidian, requestUrl: transport},
        moment as MomentFactory, f.read, f.read, f.read, f.read);
    bindTestProviders(compat, () => ({tmdb: {request: transport}}));
    const controller = new MediaCommandController({app: f.app, compat, ready: async () => true});
    cleanup.push(() => {controller.dispose(); compat.disposeAddMedia(); plugin.unload();});
    const failed = vi.fn();
    registerLibraryMediaCommands(plugin, () => controller, () => true, async () => {}, failed);
    expect(run(true)).toBe(true);
    expect(run(false)).toBe(true);
    await vi.waitFor(() => expect(controller.canRun('add-tv')).toBe(true), {timeout: 4000});
    expect(failed).not.toHaveBeenCalled();
    return transport;
}

function field<T extends HTMLElement>(selector: string): T {
    const element = document.querySelector<T>(selector);
    expect(element, selector + '\n' + document.body.textContent).not.toBeNull();
    return element!;
}
function button(scope: string, label: string) {
    return [...document.querySelectorAll<HTMLButtonElement>(scope + ' button')]
        .find(el => el.textContent?.trim() === label);
}
const date = () => field<HTMLInputElement>(finish + ' input[type=date]');
const preset = (label: string) => button(finish + ' .library-quick-dates', label);
const select = () => button(finish, 'Select')!;
function input(control: HTMLInputElement | HTMLSelectElement, value: string) {
    control.value = value;
    control.dispatchEvent(new Event(control.tagName === 'SELECT' ? 'change' : 'input', {bubbles: true}));
}
function setGrade(value: string) {input(field<HTMLSelectElement>(finish + ' select'), value);}
function checkDate(value: string) {
    expect(date().value).toBe(value);
    expect(date().parentElement?.querySelector('time')?.getAttribute('datetime')).toBe(value);
}
function controls() {
    return [...document.querySelectorAll<HTMLElement>(finish + ' .library-finish-group [data-field]')]
        .map(el => el.dataset.field);
}
function row(name: string) {
    return [...document.querySelectorAll<HTMLButtonElement>('.jp-results button[role=option]')]
        .find(el => el.querySelector('.jp-name')?.textContent === name);
}
async function showPrompt(name: string) {
    await vi.waitFor(() => expect(document.querySelector(finish + ' h3')?.textContent, document.body.textContent ?? '')
        .toContain(name), {timeout: 3000});
}

async function promptFor(f: ReturnType<typeof fixture>, ...names: string[]) {
    const transport = await openAdd(f);
    button(picker, 'Library')!.click();
    field<HTMLButtonElement>('.jp-actions .jp-seg button[data-value=Completed]').click();
    for (const name of names) {
        await vi.waitFor(() => expect(row(name), document.body.textContent ?? '').toBeDefined(), {timeout: 3000});
        row(name)!.click();
    }
    field<HTMLButtonElement>('.jp-actions .mod-cta').click();
    await showPrompt(names[0]);
    return transport;
}
const phraseField = () => field<HTMLInputElement>(finish + ' .library-tv-date-phrase input');
function acceptPhrase(control: HTMLInputElement) {
    control.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
}

it('confirms only approved shows with a fresh date and grade for every TV Add Finished prompt', async () => {
    const f = fixture();
    const transport = await promptFor(f, title, otherTitle);

    expect(controls()).toEqual(['Finished', 'Grade', 'Date phrase']);
    expect(document.querySelector(finish + ' textarea')).toBeNull();
    expect(date().max).toBe(today);
    expect([...field<HTMLSelectElement>(finish + ' select').options].map(option => option.value))
        .toEqual(['', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D', 'F']);
    checkDate(today);
    expect(select().disabled).toBe(true);
    preset('On release')!.click();
    checkDate(release);
    expect(preset('On release')?.getAttribute('aria-pressed')).toBe('true');
    preset('A day later')!.click();
    checkDate('2026-01-16');

    const datePhrase = phraseField();
    setGrade('B+');
    expect(select().disabled).toBe(false);
    input(datePhrase, '3 days ago');
    expect(select().disabled).toBe(true);
    acceptPhrase(datePhrase);
    checkDate('2026-05-04');
    expect(select().disabled).toBe(false);
    input(date(), '2026-05-08');
    expect(select().disabled).toBe(true);
    input(date(), '2026-02-19');
    checkDate('2026-02-19');
    expect(f.writes).toEqual([]);
    select().click();

    await showPrompt(otherTitle);
    checkDate(today);
    expect(preset('On release')).toBeUndefined();
    expect(field<HTMLSelectElement>(finish + ' select').value).toBe('');
    expect(select().disabled).toBe(true);
    expect(f.writes).toEqual([]);
    button(finish, 'Cancel')!.click();
    await vi.waitFor(() => expect(f.fm(f.first)).toMatchObject({Status: 'Completed', Rating: 'B+', 'Date Completed': '2026-02-19'}));
    await expectReceipt(title + ' → Finished');
    expect(f.fm(f.second)).toMatchObject({Status: 'Queue'});
    expect(f.writes.map(w => w.path)).toEqual([f.first.path]);
    expect(f.texts.get(f.first.path)).toContain('My notes.');
    expect(transport).not.toHaveBeenCalled();
});

async function expectReceipt(label: string) {
    await vi.waitFor(() => expect([...document.querySelectorAll('.jp-toast > span')]
        .some(message => message.textContent === label)).toBe(true));
}

it('reports Finished for a batch and stores Completed on every approved show', async () => {
    const f = fixture();
    await promptFor(f, title, otherTitle);
    setGrade('A');
    select().click();
    await showPrompt(otherTitle);
    setGrade('B');
    select().click();

    await expectReceipt('2 items → Finished');
    expect(f.fm(f.first)).toMatchObject({Status: 'Completed', Rating: 'A'});
    expect(f.fm(f.second)).toMatchObject({Status: 'Completed', Rating: 'B'});
    expect(f.writes.map(w => w.path)).toEqual([f.first.path, f.second.path]);
});

it('previews past month names and refuses impossible or future phrases', async () => {
    const f = fixture();
    await promptFor(f, title);
    setGrade('A');
    const phrase = phraseField();
    for (const [text, day] of [['December 22', '2025-12-22'], ['March 14', '2026-03-14'], ['February 29', '2024-02-29']]) {
        input(phrase, text);
        expect(select().disabled).toBe(true);
        acceptPhrase(phrase);
        checkDate(day);
        expect(select().disabled).toBe(false);
    }
    for (const [text, status] of [['Feb 30 2024', 'Not recognized'], ['June 2 2026', 'Choose today or earlier'], ['tomorrow', 'Choose today or earlier']]) {
        input(phrase, text);
        expect(phrase.closest('.library-tv-date-phrase')?.textContent).toContain(status);
        acceptPhrase(phrase);
        checkDate('2024-02-29');
        expect(select().disabled).toBe(true);
    }
    preset('Last week')!.click();
    checkDate('2026-04-30');
    expect(phrase.value).toBe('');
    expect(select().disabled).toBe(false);
    button(finish, 'Cancel')!.click();
    await vi.waitFor(() => expect(document.querySelector(finish)).toBeNull());
    expect(f.writes).toEqual([]);
});

it('dismisses the TV Add finish modal and drops its date and grade when the picker closes', async () => {
    const f = fixture();
    await promptFor(f, title);
    input(date(), '2026-02-19');
    setGrade('B+');
    expect(select().disabled).toBe(false);
    field<HTMLButtonElement>(picker + ' .modal-close-button').click();
    await vi.waitFor(() => expect(document.querySelector(finish)).toBeNull());
    expect(f.writes).toEqual([]);
});

it.each([
    {aired: release, offered: true},
    {aired: '2026-01', offered: false},
    {aired: '2026-05-06', offered: false},
])('offers distinct eligible release dates in the TV note finish sheet ($aired)', async ({aired, offered}) => {
    const f = fixture(aired);
    const bridge = new TvProductionBridge({
        app: f.app, edits: new ProductionEdits(f.app), kindOf: () => 'tv-show', seasonsOf: () => [],
    } as unknown as TvBridgeDeps);
    const file = f.second as unknown as obsidian.TFile;
    const actions = bridge.actions({} as HeaderActions, file);
    const result = actions.setStatus(file, 'Completed');
    await showPrompt(otherTitle);
    expect(controls().slice(0, 2)).toEqual(['Finished', 'Grade']);
    checkDate(today);
    expect(Boolean(preset('On release'))).toBe(offered);
    if (offered) {
        preset('On release')!.click();
        checkDate(aired);
    } else {
        preset('Yesterday')!.click();
        checkDate('2026-05-06');
    }
    button(finish, MARK_FINISHED)!.click();
    await result;
    expect(f.fm(f.second)).toMatchObject({Status: 'Completed', 'Date Completed': offered ? aired : '2026-05-06'});
    expect(f.writes.map(w => w.path)).toEqual([f.second.path]);
});

it.each(['film', 'book-open', 'gamepad-2'])('uses the %s finish icon for missing or failed art without replacing a newer cover', icon => {
    installObsidianDom();
    const root = document.body.createDiv();
    const image = 'app://local/cover.jpg';
    const mount = (src?: string) => {
        root.empty();
        finishIdentity(root, {title, icon, image: src, primaryText: 'Save'});
        return root.querySelector<HTMLElement>('.library-finish-art')!;
    };
    expect(mount().dataset.icon).toBe(icon);
    const art = mount(image);
    const cover = art.querySelector('img')!;
    expect(cover.alt).toBe('');
    expect(cover.getAttribute('src')).toBe(image);
    cover.dispatchEvent(new Event('load'));
    expect(art.querySelector('img')).toBe(cover);
    const replacement = document.createElement('img');
    cover.replaceWith(replacement);
    cover.dispatchEvent(new Event('error'));
    expect(art.firstElementChild).toBe(replacement);
    expect(art.classList.contains('is-empty')).toBe(false);
    const offline = mount(image);
    offline.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(offline.querySelector('img')).toBeNull();
    expect(offline.classList.contains('is-empty')).toBe(true);
    expect(offline.dataset.icon).toBe(icon);
});

it('keeps the season Grade picker clear of both Skip explanations on mobile only', () => {
    installObsidianDom();
    const sheet = new SeasonFlowSheet({} as obsidian.App, {title: 'Rate seasons', completesShow: true,
        steps: [1, 2].map(n => ({season: {} as obsidian.TFile, title: 'Season ' + n, subtitle: title, grade: '', favorite: false})),
        episodes: async () => [], rate: vi.fn(), favorite: vi.fn(), review: vi.fn(), done: vi.fn()});
    document.body.append(sheet.containerEl);
    sheet.onOpen();
    const style = document.createElement('style');
    style.textContent = readFileSync('src/tv-sheets.css', 'utf8');
    document.head.append(style);
    const mobile = document.body.classList.contains('is-mobile');
    cleanup.push(() => {style.remove(); document.body.classList.toggle('is-mobile', mobile);});
    const grade = () => sheet.contentEl.querySelector<HTMLElement>('[data-field="Grade"]')!;
    document.body.classList.remove('is-mobile');
    expect(getComputedStyle(grade()).display).not.toBe('grid');
    document.body.classList.add('is-mobile');
    const verify = (message: string) => {
        const row = grade();
        expect(sheet.contentEl.querySelectorAll('.library-season-grade')).toHaveLength(1);
        expect(row.querySelector('.setting-item-description')?.textContent).toBe(message);
        expect(getComputedStyle(row).display).toBe('grid');
        expect(getComputedStyle(row).gridTemplateColumns).toMatch(/minmax\(0(?:px)?,\s*1fr\) auto/u);
        expect(getComputedStyle(row).columnGap).toBe('12px');
        expect(getComputedStyle(row.querySelector('.setting-item-control')!).minInlineSize).toBe('max-content');
        expect(getComputedStyle(row.querySelector('.setting-item-info')!).minInlineSize).toBe('0px');
        expect(getComputedStyle(row.querySelector('.setting-item-description')!).whiteSpace).toBe('normal');
        expect(document.activeElement).toBe(row.querySelector('select'));
        expect(sheet.modalEl.querySelector<HTMLButtonElement>('.mod-cta')!.disabled).toBe(true);
    };
    verify('Skip to leave this season unrated.');
    [...sheet.modalEl.querySelectorAll('button')].find(button => button.textContent === 'Skip')!.click();
    verify('Skip to finish the show without rating this season.');
});

it.each(['dates', 'watched', 'flow'])('keeps the TV identity and handles missing, offline and valid %s posters', kind => {
    installObsidianDom();
    const app = {} as obsidian.App;
    const mount = (image?: string) => {
        const options = {itemTitle: title, subtitle: 'Series', image, latest: '', remaining: 1,
            value: {started: '', finished: today, grade: ''}, save: vi.fn()};
        const sheet = kind === 'dates' ? new TvDatesSheet(app, options)
            : kind === 'watched' ? new SeasonWatchedSheet(app, options)
            : new SeasonFlowSheet(app, {title: 'Finish season', completesShow: false,
                steps: [{season: {} as obsidian.TFile, title, subtitle: 'Series', image, grade: '', favorite: false}],
                episodes: async () => [], rate: vi.fn(), favorite: vi.fn(), review: vi.fn(), done: vi.fn()});
        sheet.onOpen();
        return sheet.contentEl.querySelector<HTMLElement>('.library-finish-art')!;
    };
    const fallback = (art: HTMLElement) => {
        expect(art.querySelector('img')).toBeNull();
        expect(art.dataset.icon).toBe('tv');
        expect(art.classList.contains('is-empty')).toBe(true);
        expect(art.parentElement?.querySelector('h3')?.textContent).toBe(title);
    };
    fallback(mount());
    const offline = mount('https://image.tmdb.org/t/p/w500/offline.jpg');
    offline.querySelector('img')!.dispatchEvent(new Event('error'));
    fallback(offline);
    const valid = mount('app://local/poster.jpg');
    const poster = valid.querySelector('img')!;
    poster.dispatchEvent(new Event('load'));
    expect(valid.querySelector('img')).toBe(poster);
    expect(poster.getAttribute('src')).toBe('app://local/poster.jpg');
    expect(valid.dataset.icon).toBeUndefined();
});

it('keeps the TV finish artwork guard and clears only the failed cover’s glow', () => {
    installObsidianDom();
    const modal = document.body.createDiv('modal');
    const root = modal.createDiv();
    const mount = (image?: string) => {
        new TvFinishForm(root, {title: MARK_FINISHED, itemTitle: title, subtitle: 'Series',
            required: false, primary: 'Save', image, save: async () => {}}, () => {}).mount();
        return root.querySelector<HTMLElement>('.library-finish-art')!;
    };
    for (const image of [undefined, 'https://other.example/unapproved.jpg']) {
        const empty = mount(image);
        expect(empty.dataset.icon).toBe('tv');
        expect(empty.querySelector('img')).toBeNull();
    }
    const old = mount('app://local/old.jpg').querySelector('img')!;
    const art = mount('https://image.tmdb.org/t/p/w500/current.jpg');
    const current = art.querySelector('img')!;
    old.dispatchEvent(new Event('error'));
    expect(art.querySelector('img')).toBe(current);
    expect(modal.classList.contains('has-art-glow')).toBe(true);
    expect(modal.style.getPropertyValue('--library-art-glow')).toContain('current.jpg');
    current.dispatchEvent(new Event('error'));
    expect(art.querySelector('img')).toBeNull();
    expect(art.dataset.icon).toBe('tv');
    expect(art.classList.contains('is-empty')).toBe(true);
    expect(modal.classList.contains('has-art-glow')).toBe(false);
    expect(modal.style.getPropertyValue('--library-art-glow')).toBe('none');
});

function mobileSeasons(episodes = vi.fn(async () => [{n: 1, label: 'Pilot', grade: '', favorite: false}])) {
    installObsidianDom();
    const steps = ['One', 'Two'].map(name => ({
        season: new TFile(name) as unknown as obsidian.TFile, title: name, subtitle: title, grade: '', favorite: false,
    }));
    const done = vi.fn();
    const sheet = new SeasonFlowSheet({} as obsidian.App, {steps, title: 'Rate seasons', completesShow: true,
        episodes, rate: vi.fn(), favorite: vi.fn(), review: vi.fn(), done});
    sheet.modalEl.addClass('library-mobile-sheet');
    sheet.open();
    cleanup.push(() => sheet.dispose());
    const body = sheet.contentEl, footer = body.querySelector<HTMLElement>('.library-finish-actions')!;
    sheet.modalEl.append(footer);
    const disclosure = body.querySelector('details')!;
    const toggle = (open: boolean) => {disclosure.open = open; disclosure.dispatchEvent(new Event('toggle'));};
    return {sheet, body, steps, done, footer, toggle, disclosure, episodes};
}

it('gives mobile finish prose and inline Quick notes a recessed fill without changing other editors', () => {
    const {body} = mobileSeasons();
    const fixture = document.body.createDiv('modal library-mobile-sheet library-ui library-tv-native library-finish-modal');
    const reviews = [body.querySelector('textarea')!];
    for (const episode of [false, true]) {
        const content = fixture.createDiv('modal-content');
        new TvFinishForm(content, {title: MARK_FINISHED, itemTitle: title, subtitle: 'Series',
            episode, withReview: !episode, required: false, primary: 'Save', save: async () => {}}, () => {}).mount();
        reviews.push(content.querySelector('textarea')!);
    }
    for (const names of [['Review', 'Notes'], ['Review', 'Viewing notes'], ['Note']]) {
        const shared = new obsidian.Modal({} as obsidian.App);
        shared.modalEl.addClass('library-mobile-sheet', 'library-ui');
        document.body.append(shared.containerEl);
        finishModal(shared, {}, {heading: 'Finish', primaryText: 'Save', review: names.map(name =>
            ({key: name, name, value: name === 'Review' ? '' : 'Earlier thoughts'}))});
        const fields = [...shared.contentEl.querySelectorAll('textarea')];
        expect(fields.map(field => field.getAttribute('aria-label'))).toEqual(names);
        reviews.push(...fields);
    }
    for (const surface of ['library-quick-sheet', 'library-seen']) {
        const modal = document.body.createDiv('modal library-mobile-sheet library-ui library-finish-modal ' + surface);
        const row = modal.createDiv('setting-item library-qs-note');
        reviews.push(row.createEl('textarea', {cls: 'library-quick-note-input'}));
    }
    const other = document.body.createDiv();
    other.innerHTML = '<div class="modal library-mobile-sheet library-ui library-finish-modal library-quick-note-modal">' +
        '<div class="modal-content"><textarea class="library-quick-note-input"></textarea></div></div>' +
        '<div class="modal library-mobile-sheet library-ui library-finish-modal library-seen">' +
        '<div class="setting-item library-qs-review"><div class="setting-item-control"><textarea></textarea></div></div></div>' +
        '<div class="modal library-mobile-sheet library-ui library-finish-modal library-book-highlight">' +
        '<div class="modal-content library-finish"><div class="library-finish-group"><textarea></textarea></div></div></div>' +
        '<div class="modal library-mobile-sheet library-ui library-add-sheet jp-sheet"><div class="jp-step-body library-finish">' +
        '<div class="library-finish-group is-review"><div class="library-tv-review"><textarea></textarea></div></div></div></div>';
    const mobile = document.body.classList.contains('is-mobile');
    cleanup.push(() => document.body.classList.toggle('is-mobile', mobile));
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/tv-sheets.css', 'utf8'));
    const fill = [...sheet.cssRules].filter((rule): rule is CSSStyleRule => 'selectorText' in rule)
        .find(rule => rule.selectorText.includes('textarea') && rule.style.backgroundColor.includes('--fd-surface-sunk'));
    expect(fill).toBeDefined();
    expect(fill!.style.length).toBe(1);
    document.body.classList.add('is-mobile');
    for (const field of reviews) {
        expect(field.placeholder).toBe('');
        expect(field.matches(fill!.selectorText)).toBe(true);
        field.focus();
        expect(field.matches(fill!.selectorText)).toBe(true);
        field.value = 'An earlier note';
        field.blur();
        expect(field.matches(fill!.selectorText)).toBe(true);
    }
    for (const field of other.querySelectorAll('textarea')) expect(field.matches(fill!.selectorText)).toBe(false);
    document.body.classList.remove('is-mobile');
    expect(reviews.some(field => field.matches(fill!.selectorText))).toBe(false);
});

it('reuses the mobile editor and footer with isolated draft values and top-of-step Grade focus', () => {
    const {sheet, body, steps, done, footer} = mobileSeasons();
    const review = body.querySelector('textarea')!;
    const grade = () => body.querySelector<HTMLSelectElement>('.library-season-grade select')!;
    const write = (letter: string, text: string) => {
        const field = grade();
        field.value = letter;
        field.dispatchEvent(new Event('change'));
        review.value = text;
        review.dispatchEvent(new Event('input'));
        footer.querySelector<HTMLButtonElement>('.mod-cta')!.click();
    };
    expect([...footer.querySelectorAll('button')].map(b => b.textContent)).toEqual(['Cancel', 'Skip', 'Next: Two']);
    body.scrollTop = 92;
    const focus = vi.spyOn(HTMLSelectElement.prototype, 'focus');
    try {
        write('A', 'First season');
        expect(focus).toHaveBeenCalledWith({preventScroll: true});
        expect(document.activeElement).toBe(grade());
        expect(body.scrollTop).toBe(0);
        expect(body.querySelector('textarea')).toBe(review);
        expect(review.value).toBe('');
        expect(review.getAttribute('aria-label')).toBe('Review');
        expect(body.querySelector('.library-finish-meta')?.textContent).toContain('2 of 2');
        expect(sheet.modalEl.querySelector('.library-finish-actions')).toBe(footer);
        expect(footer.querySelector('.mod-cta')?.textContent).toBe('Save');
        write('B', 'Second season');
        const answers = done.mock.calls[0][0];
        expect(answers.get(steps[0].season)).toMatchObject({grade: 'A', review: 'First season'});
        expect(answers.get(steps[1].season)).toMatchObject({grade: 'B', review: 'Second season'});
    } finally {focus.mockRestore();}
});

it('reveals a newly mounted episode and a cached row on reopen without taking focus', async () => {
    const {body, toggle, disclosure, episodes} = mobileSeasons();
    const summary = disclosure.querySelector('summary')!;
    summary.focus();
    const geometry = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this === body) return new DOMRect(0, 60, 700, 240);
        return this === summary ? new DOMRect(0, 235, 700, 44) : new DOMRect(0, 279, 700, 60);
    });
    try {
        toggle(true);
        await Promise.resolve();
        expect(body.scrollTop).toBe(39);
        expect(document.activeElement).toBe(summary);
        toggle(false);
        body.scrollTop = 10;
        toggle(true);
        expect(body.scrollTop).toBe(49);
        expect(episodes).toHaveBeenCalledTimes(1);
    } finally {geometry.mockRestore();}
});

it.each(['collapse','advance','scroll','close'])('guards a pending episode reveal after %s', async action => {
    const {sheet, body, toggle, footer} = mobileSeasons();
    const box = vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 60, 700, 240));
    toggle(true);
    if (action === 'collapse') toggle(false);
    if (action === 'scroll') body.scrollTop = 23;
    if (action === 'advance') footer.querySelectorAll('button')[1].click();
    if (action === 'close') sheet.close();
    await Promise.resolve();
    expect(box).not.toHaveBeenCalled();
    expect(body.querySelectorAll('.library-season-flow-episode')).toHaveLength(action === 'scroll' ? 1 : 0);
    expect(body.scrollTop).toBe(action === 'scroll' ? 23 : 0);
});

it('shares the pending episode read on reopen and refuses a replacement of the displayed episode', async () => {
    const f = fixture();
    const season = f.app.vault.getFileByPath(f.first.path)!;
    const note = f.app.vault.getFileByPath(f.second.path)!;
    const shown = {n: 1, title: 'Pilot', code: 'S01E01', note, watched: true};
    const replacement = {...shown, title: 'Replacement', note: season};
    let release!: (rows: typeof shown[]) => void;
    const delayed = new Promise<typeof shown[]>(resolve => {release = resolve;});
    // An overlapping second request would finish first with different targets.
    let current = replacement;
    const episodesOf = vi.fn(async () => [current]).mockReturnValueOnce(delayed);
    const edits = new ProductionEdits(f.app);
    const edit = vi.spyOn(edits, 'edit').mockResolvedValue(async () => {});
    const bridge = new TvProductionBridge({app: f.app, edits, episodesOf, kindOf: () => 'tv-season',
        showOf: () => null, seasonNumber: () => 1, isAired: () => true} as unknown as TvBridgeDeps);
    const pending = bridge.actions({} as HeaderActions, season).tv('season-finish', season);
    const details = field<HTMLDetailsElement>('.library-season-flow-episodes');
    const toggle = (open: boolean) => {details.open = open; details.dispatchEvent(new Event('toggle'));};
    toggle(true);
    toggle(false);
    toggle(true);
    await Promise.resolve();
    expect(episodesOf).toHaveBeenCalledTimes(1);
    expect(details.querySelector('.library-season-flow-episode')).toBeNull();
    current = shown;
    release([shown]);
    await vi.waitFor(() => expect(details.querySelector<HTMLElement>('.library-season-flow-episode')?.dataset.field).toBe('1. Pilot'));
    const favourite = field<HTMLButtonElement>('.library-season-flow-episode [aria-label="Add to favourites"]');
    favourite.click();
    await vi.waitFor(() => expect(edit).toHaveBeenCalledWith(note, {Favorite: true}, 'Added to favourites'));
    current = replacement;
    favourite.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('the episode changed'));
    expect(edit).toHaveBeenCalledTimes(1);
    expect(favourite.getAttribute('aria-pressed')).toBe('true');
    field<HTMLButtonElement>(finish + ' .modal-close-button').click();
    await pending;
});

it('allows an episode read to retry after rejection and discards a result received while collapsed', async () => {
    const {episodes, toggle, body} = mobileSeasons();
    episodes.mockRejectedValueOnce(new Error('Read failed'));
    toggle(true);
    await Promise.resolve();
    expect(document.body.textContent).toContain('Read failed');
    toggle(false);
    toggle(true);
    toggle(false);
    await Promise.resolve();
    expect(body.querySelector('.library-season-flow-episode')).toBeNull();
    toggle(true);
    await Promise.resolve();
    expect(body.querySelectorAll('.library-season-flow-episode')).toHaveLength(1);
    expect(episodes).toHaveBeenCalledTimes(3);
});
