import {afterEach, expect, it, vi} from 'vitest';
import type {App, Component, TFile} from 'obsidian';
import {Component as Scope, installObsidianDom, TFile as File} from './obsidian-mock';
import {mediaDef} from '../src/dashboard-media';
import {renderLibraryLens} from '../src/library-lens';
import type {Lens} from '../src/lens';

const review = vi.hoisted(() => vi.fn<typeof import('../src/search-playlist-entry').offerPlaylist>());
vi.mock('../src/search-playlist-entry', () => ({offerPlaylist: review}));
vi.mock('../src/dashboard-hub', () => ({beginFolio: (root: HTMLElement) => root.createDiv()}));
vi.mock('../src/library-picker', () => ({
    mountPicker(root: HTMLElement, options: {lens: Lens}) {
        return {root, lens: options.lens, items: [{}], setRows: vi.fn(), destroy: vi.fn()};
    },
}));
vi.mock('../src/mobile-sheet', () => ({
    MobileModal: class {
        modalEl = document.body.createDiv('modal');
        contentEl = this.modalEl.createDiv('modal-content');
        setTitle(text: string) {this.modalEl.createEl('h2', {text});}
        onOpen() {}
        onClose() {}
        open() {this.onOpen();}
        close() {this.onClose(); this.modalEl.remove();}
        dispose() {this.close();}
    },
}));
vi.mock('obsidian', async original => {
    const host = await original<typeof import('./obsidian-mock')>();
    class Setting {
        constructor(readonly root: HTMLElement) {}
        setName() {return this;}
        addText(build: (field: InstanceType<typeof host.TextComponent>) => void) {build(new host.TextComponent(this.root));}
        addDropdown(build: (field: InstanceType<typeof host.DropdownComponent>) => void) {build(new host.DropdownComponent(this.root));}
    }
    class SettingGroup {
        constructor(readonly parent: HTMLElement) {}
        addSetting(build: (setting: Setting) => void) {build(new Setting(this.parent));}
    }
    return {...host, SettingGroup};
});

afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    review.mockClear();
});

function open(playlist = true) {
    installObsidianDom();
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal('navigator', {clipboard: {writeText}});
    const save = vi.fn(async (_name: string, _lens: string) => {});
    const existing: Array<{name: string; lens: string}> = [];
    const scope = new Scope(), source = {folder: 'Library/Movies' as string | null, revision: 1, pending: false};
    let refresh!: () => void;
    const root = document.body.createDiv();
    const picker = renderLibraryLens(root, new File('Find.md') as unknown as TFile, mediaDef('movie'), {build: true, lens: '-runtime:<120'}, {
        app: {} as App, scope: scope as unknown as Component, rows: () => [], cover: () => '', runtimeText: String, premise: async () => '',
        saved: {list: () => existing, save, remove: vi.fn()}, folder: () => source.folder, folderRevision: () => source.revision,
        pending: () => source.pending, watchRows: fn => {refresh = fn;}, read: playlist ? () => ({revision: 1, selection: undefined}) : undefined,
    });
    const modal = document.querySelector<HTMLElement>('.library-lens-builder-modal')!;
    const segment = (id: string) => modal.querySelector<HTMLButtonElement>(`[data-fd-value="${id}"]`)!;
    const submit = modal.querySelector<HTMLButtonElement>('[data-fd-control="lens-submit"]')!;
    const name = modal.querySelector<HTMLInputElement>('[aria-label="Name"]')!;
    const format = modal.querySelector<HTMLSelectElement>('[aria-label="Show as"]')!;
    const limit = modal.querySelector<HTMLSelectElement>('[aria-label="Show up to"]')!;
    const consent = modal.querySelector<HTMLInputElement>('.library-lens-confirm input')!;
    return {modal, source, segment, submit, name, format, limit, consent, refresh, writeText, save, picker, existing};
}

function set(field: HTMLInputElement | HTMLSelectElement, value: string) {
    field.value = value;
    field.dispatchEvent(new Event(field instanceof HTMLInputElement ? 'input' : 'change'));
}

it('keeps one draft across keyboard and pointer choices, with only one explicit action', () => {
    const {modal, segment, submit, name, format, save, writeText} = open();
    expect(modal.querySelectorAll('.fd-btn--primary')).toHaveLength(1);
    expect(submit.textContent).toBe('Save search');
    expect(format.closest('[hidden]')).toBeTruthy();
    set(name, 'Weekend films');
    segment('search').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
    expect(document.activeElement).toBe(segment('playlist'));
    expect(submit.textContent).toBe('Create playlist…');
    expect(review).not.toHaveBeenCalled();
    submit.click();
    expect(review).toHaveBeenCalledOnce();
    expect(review.mock.calls[0][0].name).toBe('Weekend films');
    segment('note').click();
    expect(review.mock.calls[0][0].current()).toBe(false);
    expect(format.closest('[hidden]')).toBeNull();
    expect(name.value).toBe('Weekend films');
    expect(submit.textContent).toBe('Copy Markdown');
    expect(writeText).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    segment('search').click();
    submit.click();
    expect(save).toHaveBeenCalledWith('Weekend films', '-runtime:<120');
    expect(submit.disabled).toBe(true);
});

it('keeps Base options but requires fresh consent after limit, destination or folder changes', () => {
    const {modal, source, segment, format, limit, submit, consent, writeText, save} = open(false);
    expect(modal.querySelectorAll('[role="radio"]')).toHaveLength(2);
    segment('note').click();
    set(format, 'table');
    expect(modal.querySelector('.library-lens-builder-warning')?.textContent).toContain('Runtime');
    expect(submit.disabled).toBe(true);
    consent.click();
    expect(submit.disabled).toBe(false);
    set(limit, '24');
    expect(consent.checked).toBe(false);
    consent.click();
    segment('search').click();
    segment('note').click();
    expect([format.value, limit.value, consent.checked, submit.disabled]).toEqual(['table', '24', false, true]);
    consent.click();
    source.revision++;
    submit.click();
    expect(writeText).not.toHaveBeenCalled();
    expect(submit.disabled).toBe(true);
    consent.click();
    submit.click();
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toContain('type: table');
    expect(save).not.toHaveBeenCalled();
});

it('reports incomplete results and keeps widgets available when a Base cannot use its folder', () => {
    const {modal, source, refresh, segment, format, submit} = open();
    const count = modal.querySelector('.library-modal-context')!;
    source.pending = true;
    refresh();
    expect(count.textContent).toContain('1 movie so far');
    source.folder = null;
    refresh();
    expect(count.textContent).toBe('Folder unavailable');
    segment('note').click();
    set(format, 'cards');
    expect(submit.disabled).toBe(true);
    set(format, 'list');
    expect(submit.disabled).toBe(false);
});

it('retains the name through a duplicate and a failed save even with zero current matches', async () => {
    const {modal, existing, name, submit, picker, refresh, save} = open();
    picker.items.length = 0;
    refresh();
    expect(modal.querySelector('.library-modal-context')?.textContent).toBe('Search found 0 movies.');
    existing.push({name: 'Weekend', lens: 'Gerwig'});
    set(name, 'Weekend');
    submit.click();
    expect(save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(name);
    save.mockRejectedValueOnce(new Error('Offline'));
    set(name, 'Another weekend');
    submit.click();
    await vi.waitFor(() => expect(submit.disabled).toBe(false));
    expect(name.value).toBe('Another weekend');
    submit.click();
    expect(save).toHaveBeenCalledTimes(2);
});

it('revokes consent when the underlying search changes and allows its exact widget export', () => {
    const {segment, format, consent, picker, refresh, writeText, submit} = open();
    segment('note').click();
    set(format, 'table');
    consent.click();
    picker.lens.text = 'Gerwig';
    refresh();
    expect(consent.checked).toBe(false);
    expect(submit.disabled).toBe(true);
    set(format, 'posters');
    expect(submit.disabled).toBe(false);
    submit.click();
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toContain('view media-lens');
    expect(writeText.mock.calls[0][0]).toContain('Gerwig');
});
