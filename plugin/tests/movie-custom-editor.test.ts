import {beforeEach, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {customizationDraft, type TitleKind} from '../src/media-customization';
import {bindMovieCustomization, defaultMovieCustomization} from '../src/movie-customization';
import * as customActions from '../src/media-custom-actions';
import {mediaReviewContext} from '../src/media-custom-actions';
import {openMovieCustomization, type MovieArea} from '../src/movie-custom-editor';

const save = vi.hoisted(() => vi.fn());
const host = vi.hoisted(() => ({label: true, cancelDefault: false}));
vi.mock('obsidian', async original => {
    const actual = await original<Record<string, unknown>>();
    class ToggleComponent {
        toggleEl: HTMLElement;
        private change?: (value: boolean) => void;
        constructor(row: HTMLElement) {
            this.toggleEl = row.createEl(host.label ? 'label' : 'div', {cls: 'checkbox-container', attr: {tabindex: '0'}});
            const control = host.label ? this.toggleEl.createEl('input', {attr: {type: 'checkbox', tabindex: '-1'}}) : this.toggleEl;
            control.onclick = e => {
                if (host.cancelDefault) e.preventDefault();
                const next = !this.toggleEl.classList.contains('is-enabled');
                this.setValue(next);
                this.change?.(next);
            };
            // Simulate the host/browser keyboard activation missing from jsdom.
            control.onkeydown = e => {
                if (e.key === ' ') {e.preventDefault(); control.click();}
            };
        }
        setValue(on: boolean) {
            // 1.16.2 paints the outer label but leaves the inner input unchecked.
            this.toggleEl.classList.toggle('is-enabled', on);
            return this;
        }
        onChange(change: (value: boolean) => void) {this.change = change; return this;}
    }
    return {...actual, ToggleComponent};
});
vi.mock('../src/media-custom-actions', async importOriginal => ({
    ...await importOriginal<typeof import('../src/media-custom-actions')>(), saveCustomizationDraft: save,
}));
vi.mock('../src/mobile-sheet', () => ({
    bindOwnedRoot: vi.fn(),
    MobileTaskModal: class {
        modalEl = document.body.createDiv();
        contentEl = this.modalEl.createDiv({cls: 'modal-content'});
        constructor(readonly app: unknown) {}
        setTitle(title: string) {this.modalEl.createEl('h2', {text: title});}
        open() {
            this.modalEl.addEventListener('dismiss', () => this.close());
            this.modalEl.addEventListener('keydown', event => {
                if (event.key === 'Escape' && !event.defaultPrevented) this.close();
            });
            this.onOpen();
        }
        close() {this.modalEl.remove(); this.onClose();}
        dispose() {this.close();}
        onOpen() {}
        onClose() {}
    },
}));

const control = (name: string) => document.querySelector<HTMLInputElement>('[data-fd-control="' + name + '"]')!;
const click = (name: string) => control(name).click();
const checked = (name: string) => control(name).querySelector<HTMLInputElement>('input[type=checkbox]')!.checked;
const text = (selector: string) => document.querySelector(selector)!.textContent!;
function fill(name: string, value: string) {
    const el = control(name);
    el.value = value;
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input'));
}
const tab = (name: string) => document.querySelector<HTMLButtonElement>('[data-fd-value="' + name + '"]')!.click();

beforeEach(() => {
    installObsidianDom();
    document.body.replaceChildren();
    host.label = true;
    host.cancelDefault = false;
    save.mockReset().mockResolvedValue(undefined);
});

function setup(area: MovieArea = 'template', plainMarkdown = false, kind:TitleKind = 'movie', widgetId?:string, saved = defaultMovieCustomization()) {
    const {app, writes} = createMockApp();
    let cleanup = () => {};
    const plugin = {app, runtimeReady: true, settings: {plainMarkdown, markdownOnlyNewNotes: false, productionHeader: true, renderBlocks: true}, register: (fn: () => void) => {cleanup = fn;}};
    bindMovieCustomization(app as never, () => saved);
    openMovieCustomization(plugin as never, area, null, kind, widgetId);
    return {plugin, saved, writes, dispose: () => cleanup()};
}

it('keeps the Friday night example in a draft until save, then uses the exact reverse settings for Undo', async () => {
    const {plugin, saved, writes} = setup();
    expect(text('.mc-issue')).toBe('');
    expect(text('.mc-title')).toContain('The Last Ferry');
    expect(text('.mc-title')).toContain('2024');
    fill('writing', '## Friday night\nWho picked ?');
    const cursor = control('writing').value.length - 1;
    control('writing').setSelectionRange(cursor, cursor);
    click('insert');
    click('insert-title');
    expect(control('writing').value).toContain('Who picked {{ title }}?');
    fill('after', 'history');
    click('area-status');
    fill('label-Queue', 'Up next');
    await vi.waitFor(() => expect(text('.mc-badge')).toBe('Up next'));
    tab('markdown');
    expect(text('.mc-sample')).toMatch(/Status: ['"]?Queue/);
    tab('note');
    click('area-properties');
    fill('new-key', 'Watched with');
    click('add-field');
    fill('sample-0', 'Sam');
    click('area-template');
    fill('writing', control('writing').value + '\n{{#if field.watched_with}}\nWatched with {{ field.watched_with }}.\n{{/if}}');
    await vi.waitFor(() => expect(text('.mc-sample')).toContain('Watched with Sam.'));
    click('area-widgets');
    click('stills');
    expect(control('runtime').value).toBe('default');
    expect(text('.mc-title')).toContain('1h 42m');
    expect(text('.mc-title')).toContain('Mira Chen');
    expect(text('.mc-section dl')).toContain('Runtime (minutes)102');
    fill('runtime', 'show');
    expect(text('.mc-section dl').split('Runtime (minutes)102')).toHaveLength(2);
    expect(text('.mc-title')).toContain('1h 42m');
    fill('director', 'show');
    expect(text('.mc-shortcuts')).not.toContain('Stills');
    expect(text('.mc-shortcuts')).toContain('Page actions');
    expect(text('.mc-section dl')).toContain('Mira Chen');
    click('review');
    expect(text('.mc-confirm')).toContain('Shown in Movie views');
    expect(text('.mc-confirm')).toContain('Written to new Movie notes');
    expect(save).not.toHaveBeenCalled();
    expect(saved).toEqual(defaultMovieCustomization());
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    const next = save.mock.calls[0][2];
    const context = mediaReviewContext(plugin as never);
    const expected = customizationDraft(plugin.app as never);
    expect(save).toHaveBeenCalledWith(plugin, expected, next, context);
    expect(next.profiles.movie.after).toBe('history');
    expect(next.profiles.movie.fields).toEqual([{key: 'Watched with', id: 'watched_with', type: 'text', ask: true, show: true}]);
    expect(JSON.stringify(next)).not.toContain('Sam');
    click('undo');
    await vi.waitFor(() => expect(save).toHaveBeenLastCalledWith(plugin, next, expected, context));
    expect(writes).toEqual([]);
});

it('retains stable field identity, false values and invalid inputs without unsafe markup', async () => {
    setup('properties');
    fill('new-key', 'Movie night');
    click('add-field');
    fill('key-0', 'Party');
    fill('type-0', 'checkbox');
    fill('sample-0', 'false');
    expect(text('.mc-sample')).toContain('false');
    fill('sample-0', '');
    expect(text('.mc-sample')).not.toContain('Party');
    fill('type-0', 'number');
    fill('sample-0', 'abc');
    await vi.waitFor(() => expect(text('.mc-issue')).toContain('number'));
    fill('sample-0', '0');
    click('area-template');
    fill('writing', '<em>Friday</em> {{ field.movie_night }}');
    await vi.waitFor(() => expect(text('.mc-issue')).toContain('HTML'));
    expect(document.querySelector('.mc-sample em')).toBeNull();
    fill('writing', 'Friday {{ field.movie_night }}');
    await vi.waitFor(() => expect(text('.mc-issue')).toBe(''));
    expect(text('.mc-sample')).toContain('Friday 0');
    click('area-properties');
    click('remove-0');
    click('confirm-change');
    click('review');
    expect(text('.mc-issue')).not.toBe('');
    expect(save).not.toHaveBeenCalled();
});

it('preserves work on area reset, cancelled close and failed save, then closes on explicit discard', async () => {
    setup('status', true);
    fill('label-Queue', 'Up next');
    fill('section', 'widgets');
    click('stills');
    click('restore');
    click('confirm-change');
    expect(checked('stills')).toBe(true);
    expect(text('.mc-sample')).toContain('Plain view');
    expect(document.querySelector('.mc-shortcuts')).toBeNull();
    document.querySelector('.library-movie-editor')!.dispatchEvent(new Event('dismiss'));
    click('back');
    click('area-status');
    expect(control('label-Queue').value).toBe('Up next');
    save.mockRejectedValueOnce(new Error('private adapter failure'));
    click('review');
    click('save');
    await vi.waitFor(() => expect(text('.mc-issue')).toContain('Could not confirm'));
    expect(text('.mc-issue')).not.toContain('private');
    click('back');
    expect(control('label-Queue').value).toBe('Up next');
    document.querySelector('.library-movie-editor')!.dispatchEvent(new Event('dismiss'));
    click('discard');
    expect(document.querySelector('.library-movie-editor')).toBeNull();
    expect(save).toHaveBeenCalledTimes(1);
});

it('blocks reserved property keys and exits without writing on unload', () => {
    const {dispose} = setup('properties');
    fill('new-key', 'Status');
    click('add-field');
    click('review');
    expect(text('.mc-issue')).toContain('reserved');
    dispose();
    expect(document.querySelector('.library-movie-editor')).toBeNull();
    expect(save).not.toHaveBeenCalled();
});

it('omits samples for properties skipped on Add and restores them when asked again', async () => {
    setup('properties');
    fill('new-key', 'Watched with');
    click('add-field');
    fill('sample-0', 'Sam');
    click('area-template');
    fill('writing', '{{#if field.watched_with}}\nFriend {{ field.watched_with }}.\n{{/if}}');
    expect(text('.mc-sample')).toContain('Approximate preview');
    await vi.waitFor(() => expect(text('.mc-sample')).toContain('Friend Sam.'));
    click('area-properties');
    click('ask-0');
    expect(control('sample-0').disabled).toBe(true);
    expect(text('.mc-sample')).not.toContain('Friend Sam.');
    tab('markdown');
    expect(text('.mc-sample')).not.toContain('Watched with:');
    expect(text('.mc-sample')).not.toContain('Friend Sam.');
    click('ask-0');
    expect(control('sample-0').disabled).toBe(false);
    expect(control('sample-0').value).toBe('Sam');
    await vi.waitFor(() => expect(text('.mc-sample')).toContain('Friend Sam.'));
    fill('type-0', 'number');
    fill('sample-0', 'oops');
    await vi.waitFor(() => expect(text('.mc-issue')).toContain('number'));
    click('ask-0');
    expect(text('.mc-issue')).toBe('');
});

it('rejects changes to the reviewed Markdown context at both Save and Undo', async () => {
    const {plugin, writes} = setup();
    const actual = await vi.importActual<typeof import('../src/media-custom-actions')>('../src/media-custom-actions');
    const context = mediaReviewContext(plugin as never);
    fill('writing', 'Who picked {{ title }}?');
    click('review');
    plugin.settings.markdownOnlyNewNotes = true;
    save.mockImplementationOnce(actual.saveCustomizationDraft);
    click('save');
    await vi.waitFor(() => expect(text('.mc-issue')).toContain('Library settings changed'));
    expect(document.activeElement).toBe(document.querySelector('.mc-issue'));
    expect(control('save').disabled).toBe(true);
    expect(save.mock.calls[0][3]).toBe(context);
    plugin.settings.markdownOnlyNewNotes = false;
    click('back');
    expect(control('writing').value).toBe('Who picked {{ title }}?');
    click('review');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    plugin.settings.markdownOnlyNewNotes = true;
    save.mockImplementationOnce(actual.saveCustomizationDraft);
    click('undo');
    await vi.waitFor(() => expect(text('.mc-issue')).toContain('Library settings changed'));
    expect(save.mock.calls[2][3]).toBe(context);
    expect(control('undo').hidden).toBe(true);
    expect(text('.mc-footer')).toContain('Undo not confirmed');
    expect(text('.mc-footer')).not.toContain('Changes saved');
    tab('markdown');
    click('area-status');
    click('area-template');
    expect(control('undo').hidden).toBe(true);
    expect(text('.mc-footer')).toContain('Undo not confirmed');
    expect(text('.mc-issue')).toContain('Library settings changed');
    click('undo');
    expect(save).toHaveBeenCalledTimes(3);
    expect(control('writing').value).toBe('Who picked {{ title }}?');
    expect(writes).toEqual([]);
});

it('dismisses the picker and review before asking to discard the draft', () => {
    setup();
    const dismiss = () => document.querySelector('.library-movie-editor')!.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    click('starter');
    click('insert');
    dismiss();
    expect(document.activeElement).toBe(control('insert'));
    expect(control('insert').getAttribute('aria-expanded')).toBe('false');
    click('review');
    dismiss();
    expect(document.activeElement).toBe(control('review'));
    dismiss();
    expect(document.activeElement).toBe(control('back'));
    dismiss();
    expect(control('writing').value).toContain('Friday night');
    expect(save).not.toHaveBeenCalled();
});

it('protects unsaved writing and placement on reset and only resets the confirmed area', () => {
    setup('status');
    fill('label-Queue', 'Later');
    click('area-template');
    fill('writing', '## My own writing\nKeep this.');
    fill('after', 'history');
    click('restore');
    expect(text('.mc-confirm')).toContain('clears your draft writing');
    expect(document.activeElement).toBe(control('back'));
    document.querySelector('.library-movie-editor')!.dispatchEvent(new Event('dismiss'));
    expect(document.activeElement).toBe(control('restore'));
    expect(control('writing').value).toBe('## My own writing\nKeep this.');
    expect(control('after').value).toBe('history');
    click('restore');
    click('confirm-change');
    expect(control('writing').value).toBe('');
    expect(control('after').value).toBe('summary');
    click('area-status');
    expect(control('label-Queue').value).toBe('Later');
    expect(save).not.toHaveBeenCalled();
});

it('keeps property edits, pending keys and sample answers intact when removal or reset is cancelled', () => {
    setup('properties');
    fill('new-key', 'Guest');
    click('add-field');
    fill('key-0', 'Companion');
    fill('sample-0', 'Jo');
    click('ask-0');
    fill('new-key', 'Next field');
    click('remove-0');
    expect(text('.mc-confirm')).toContain('Companion');
    click('back');
    expect(document.activeElement).toBe(control('remove-0'));
    click('restore');
    expect(text('.mc-confirm')).toContain('sample answer');
    click('back');
    expect(control('new-key').value).toBe('Next field');
    expect(control('key-0').value).toBe('Companion');
    expect(checked('ask-0')).toBe(false);
    click('ask-0');
    expect(control('sample-0').value).toBe('Jo');
    click('restore');
    click('confirm-change');
    expect(control('key-0')).toBeNull();
    expect(control('new-key').value).toBe('');
    expect(save).not.toHaveBeenCalled();
});

it('scopes the original sample artwork per editor without external references', () => {
    setup();
    setup();
    const banners = [...document.querySelectorAll('.mc-coast')];
    expect(banners).toHaveLength(2);
    const ids = banners.map(banner => banner.querySelector('defs g')!.id);
    expect(new Set(ids).size).toBe(2);
    for (const [i, note] of [...document.querySelectorAll('.mc-note')].entries()) {
        const links = [...note.querySelectorAll('svg use')].map(use => use.getAttribute('href'));
        expect(links).toEqual(['#' + ids[i], '#' + ids[i]]);
        expect(note.querySelector('image,foreignObject,script')).toBeNull();
    }
});

it('uses one accessible native switch and updates only the current draft once per activation', async () => {
    const {saved} = setup('properties');
    fill('new-key', 'Guest');
    click('add-field');
    for (const [key, title] of [['ask-0', 'Ask on Add'], ['show-0', 'Show in Details']]) {
        const el = control(key);
        expect(el.classList.contains('checkbox-container')).toBe(true);
        expect(el.tagName).toBe('LABEL');
        expect(el.tabIndex).toBe(-1);
        expect(el.hasAttribute('aria-label')).toBe(false);
        expect(el.hasAttribute('role')).toBe(false);
        expect(el.hasAttribute('aria-checked')).toBe(false);
        const input = el.querySelector('input')!;
        expect(input.tabIndex).toBe(0);
        expect(input.getAttribute('role')).toBe('switch');
        expect(input.getAttribute('aria-label')).toBe(title + ' · Guest');
        expect(checked(key)).toBe(true);
    }
    fill('key-0', 'Companion');
    expect(control('ask-0').querySelector('input')?.getAttribute('aria-label')).toBe('Ask on Add · Companion');
    expect(control('show-0').querySelector('input')?.getAttribute('aria-label')).toBe('Show in Details · Companion');
    const ask = control('ask-0').querySelector('input')!;
    host.cancelDefault = true;
    ask.focus();
    ask.dispatchEvent(new KeyboardEvent('keydown', {key: ' ', bubbles: true, cancelable: true}));
    await Promise.resolve();
    expect(checked('ask-0')).toBe(false);
    expect(control('sample-0').disabled).toBe(true);
    click('area-widgets');
    ask.click();
    expect(control('stills').querySelector('input')?.getAttribute('aria-label')).toBe('Stills');
    click('stills');
    await Promise.resolve();
    expect(checked('stills')).toBe(false);
    expect(text('.mc-shortcuts')).not.toContain('Stills');
    click('area-properties');
    expect(checked('ask-0')).toBe(false);
    expect(saved).toEqual(defaultMovieCustomization());
    expect(save).not.toHaveBeenCalled();
});

it('restores focus to the original settings area after a repaint and a section change', () => {
    const {app} = createMockApp();
    const plugin = {app, runtimeReady: true, settings: {}, register: vi.fn()};
    const opener = document.body.createEl('button', {attr: {'data-fd-control': 'customize-movie-status'}});
    opener.focus();
    openMovieCustomization(plugin as never, 'status', opener);
    click('area-template');
    opener.remove();
    const replacement = document.body.createEl('button', {attr: {'data-fd-control': 'customize-movie-status'}});
    document.body.createEl('button', {attr: {'data-fd-control': 'customize-movie-template'}});
    control('writing').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    expect(document.activeElement).toBe(replacement);
    expect(document.querySelector('.library-movie-editor')).toBeNull();
});

it('names and synchronizes the keyboard target on a host without an inner checkbox', () => {
    host.label = false;
    setup('widgets');
    const controlEl = control('stills');
    expect(controlEl.getAttribute('role')).toBe('switch');
    expect(controlEl.tabIndex).toBe(0);
    expect(controlEl.getAttribute('aria-label')).toBe('Stills');
    expect(controlEl.getAttribute('aria-checked')).toBe('true');
    click('stills');
    expect(controlEl.getAttribute('aria-checked')).toBe('false');
    expect(text('.mc-shortcuts')).not.toContain('Stills');
    expect(save).not.toHaveBeenCalled();
});

it('keeps an unconfirmed Undo private and retired across repaint, then allows independent new work', async () => {
    setup();
    click('starter');
    click('review');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    save.mockRejectedValueOnce(new Error('PRIVATE failure'));
    click('undo');
    await vi.waitFor(() => expect(text('.mc-footer')).toContain('Undo not confirmed'));
    tab('markdown');
    expect(control('undo').hidden).toBe(true);
    expect(text('.mc-issue')).toContain('Could not confirm Undo');
    expect(text('.mc-issue')).not.toContain('PRIVATE');
    expect(control('writing').value).toContain('Friday night');
    fill('writing', 'Fresh writing');
    expect(text('.mc-footer')).toContain('Unsaved changes');
    click('review');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    expect(text('.mc-footer')).toContain('Changes saved');
    expect(text('.mc-issue')).toBe('');
});

it('keeps header facts separate from the three native Details modes and reviews exact transitions', async () => {
    const {saved} = setup('widgets');
    const header = text('.mc-title');
    expect(header).toContain('1h 42m');
    expect(header).toContain('Mira Chen');
    expect(text('.mc-editor')).toContain('Only plain rows');
    expect(document.querySelectorAll('.mc-editor > .mc-switch')).toHaveLength(4);
    for (const [key, name] of [['director', 'Director'], ['runtime', 'Runtime']]) {
        const menu = control(key);
        expect(menu.tagName).toBe('SELECT');
        expect(menu.getAttribute('aria-label')).toBe(name + ' in Details');
        expect(Array.from(menu.querySelectorAll('option'), option => option.text)).toEqual(['Default', 'Show', 'Hide']);
        expect(menu.value).toBe('default');
        expect(text('.mc-section dl').includes(name)).toBe(key === 'runtime');
        fill(key, 'show');
        expect(text('.mc-section dl').split(name)).toHaveLength(2);
        expect(text('.mc-title')).toBe(header);
        fill(key, 'hide');
        expect(text('.mc-section dl')).not.toContain(name);
        expect(text('.mc-title')).toBe(header);
    }
    click('review');
    expect(text('.mc-confirm')).toContain('Runtime in Details · Default → Hide');
    expect(text('.mc-confirm')).toContain('Director in Details · Default → Hide');
    click('back');
    click('restore');
    click('back');
    expect(control('runtime').value).toBe('hide');
    click('restore');
    click('confirm-change');
    expect(control('director').value).toBe('default');
    expect(control('runtime').value).toBe('default');
    expect(control('review').disabled).toBe(true);
    expect(save).not.toHaveBeenCalled();
    fill('director', 'show');
    click('review');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    fill('director', 'default');
    click('review');
    expect(text('.mc-confirm')).toContain('Director in Details · Show → Default');
    click('back');
    document.querySelector('.library-movie-editor')!.dispatchEvent(new Event('dismiss'));
    click('discard');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][2].profiles.movie.widgets).toEqual({...saved.widgets, director: 'show'});
});

it.each([
    [true, true, true, 'New notes use Markdown only. These settings still apply to matching Details tables.'],
    [true, false, false, 'Interactive Library blocks are off. These settings still apply to matching Markdown tables.'],
    [true, false, true, 'New notes use Markdown only and interactive Library blocks are off. These settings still apply to matching Details tables.'],
    [false, true, false, 'Automatic headers and widgets are off. Only Details blocks use these settings.'],
    [false, false, true, 'Automatic headers and widgets are off. Interactive Library blocks are also off.'],
] as const)('distinguishes table and block settings with headers %s, blocks %s and Markdown only %s', (productionHeader, renderBlocks, markdownOnlyNewNotes, hint) => {
    const {plugin} = setup();
    Object.assign(plugin.settings, {productionHeader, renderBlocks, markdownOnlyNewNotes});
    click('area-widgets');
    const conditional = [...document.querySelectorAll('.mc-editor h3 + .mc-hint')].map(el => el.textContent);
    expect(conditional).toContain(hint);
    expect(text('.mc-editor')).not.toContain('Details requires');
    expect(text('.mc-issue')).toBe('');
    expect(Boolean(document.querySelector('.mc-shortcuts'))).toBe(productionHeader);
    expect(Boolean(document.querySelector('.mc-section dl'))).toBe(productionHeader);
    if (!renderBlocks) expect(text('.mc-sample')).toContain('Interactive Library blocks are off.');
    else if (!productionHeader) expect(text('.mc-sample')).toContain('This sample has no Details block.');
    if (productionHeader) {
        expect(text('.mc-section dl')).toContain('Runtime (minutes)102');
        fill('runtime', 'hide');
        fill('director', 'show');
        expect(text('.mc-section dl')).not.toContain('Runtime');
        expect(text('.mc-section dl')).toContain('Mira Chen');
    }
    tab('markdown');
    expect(text('.mc-sample')).toContain('| Runtime (minutes) | 102 |');
    expect(text('.mc-sample')).not.toContain(hint);
    plugin.settings.plainMarkdown = true;
    tab('note');
    click('area-widgets');
    expect(text('.mc-editor')).toContain('Plain view hides headers and widgets.');
    expect(text('.mc-editor')).not.toContain(hint);
    expect(text('.mc-sample')).toContain('Plain view hides headers and widgets.');
    expect(text('.mc-sample')).not.toContain('Interactive Library blocks are off.');
    expect(document.querySelector('.mc-section dl')).toBeNull();
});

it('previews an explicit Details block without automatic headers and suppresses it when block rendering is off', () => {
    const {plugin} = setup();
    plugin.settings.productionHeader = false;
    const preview = customActions.previewTitleCustomization;
    const spy = vi.spyOn(customActions, 'previewTitleCustomization').mockImplementation((...args) => {
        const result = preview(...args);
        result.content = result.content.replace(/## Details\n\n(?:\|[^\n]*\n)+/u, '```library\nview document-block {"block":"details"}\n```\n');
        return result;
    });
    try {
        click('area-widgets');
        expect(document.querySelector('.mc-shortcuts')).toBeNull();
        expect(text('.mc-section dl')).not.toContain('Runtime');
        fill('runtime', 'show');
        expect(text('.mc-section dl')).toContain('102 min');
        tab('markdown');
        expect(text('.mc-sample')).toContain('view document-block {"block":"details"}');
        plugin.settings.renderBlocks = false;
        tab('note');
        expect(document.querySelector('.mc-section dl')).toBeNull();
        expect(text('.mc-sample')).toContain('Interactive Library blocks are off.');
    } finally {spy.mockRestore();}
});

it('prefixes the status key only when it differs from the old display name', async () => {
    setup('status');
    fill('label-Queue', 'Up next');
    fill('label-Completed', 'Seen');
    click('review');
    const lines = () => [...document.querySelectorAll('.mc-confirm li')].map(el => el.textContent);
    expect(lines()).toEqual(['Queue → Up next', 'Completed · Watched → Seen']);
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    fill('label-Queue', 'Tonight');
    click('review');
    expect(lines()).toEqual(['Queue · Up next → Tonight']);
    click('back');
    tab('markdown');
    expect(text('.mc-sample')).toMatch(/Status: ['"]?Queue/u);
});

it('coalesces a burst while preserving focus, selection, dirty state and unchanged announcements', () => {
    setup();
    vi.useFakeTimers();
    const compile = vi.spyOn(customActions, 'previewTitleCustomization');
    const writing = control('writing');
    writing.focus();
    try {
        fill('writing', 'Line 0');
        expect(control('review').disabled).toBe(false);
        expect(text('.mc-footer')).toContain('Unsaved changes');
        const status = document.querySelector('.mc-footer [role=status]')!.firstChild;
        for (let i = 1; i < 20; i++) fill('writing', 'Line ' + i);
        writing.setSelectionRange(2, 4);
        vi.advanceTimersByTime(250);
        expect(compile).toHaveBeenCalledTimes(1);
        expect(document.querySelector('.mc-footer [role=status]')!.firstChild).toBe(status);
        expect(text('.mc-sample')).toContain('Line 19');
        expect(document.activeElement).toBe(writing);
        expect([writing.selectionStart, writing.selectionEnd]).toEqual([2, 4]);
        fill('writing', '{{ missing }}');
        vi.advanceTimersByTime(250);
        const error = document.querySelector('.mc-issue')!.firstChild;
        expect(error?.textContent).toContain('Unknown Movie field');
        fill('writing', '{{ missing_again }}');
        vi.advanceTimersByTime(250);
        expect(document.querySelector('.mc-issue')!.firstChild).toBe(error);
    } finally {vi.useRealTimers();}
});

it('validates the latest draft synchronously on Review, including corrections before the timer fires', async () => {
    setup();
    fill('writing', 'Valid');
    fill('writing', '{{ missing }}');
    click('review');
    expect(text('.mc-issue')).toContain('Unknown Movie field');
    expect(control('save')).toBeNull();
    fill('writing', '{{ another_missing }}');
    fill('writing', 'Last correction');
    click('review');
    expect(text('.mc-confirm')).toContain('Last correction');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    expect(save.mock.calls[0][2].profiles.movie.template).toBe('Last correction');
});

it('keeps the hidden phone preview empty and flushes the latest draft on Preview, format and widening', () => {
    const media = Object.assign(new EventTarget(), {matches: true});
    vi.stubGlobal('matchMedia', () => media);
    vi.useFakeTimers();
    try {
        setup();
        const compile = vi.spyOn(customActions, 'previewTitleCustomization');
        for (let i = 0; i < 20; i++) fill('writing', 'Phone ' + i);
        vi.advanceTimersByTime(250);
        expect(compile).toHaveBeenCalledTimes(1);
        expect(text('.mc-sample')).toBe('');
        fill('writing', 'Phone {{ title }}');
        tab('preview');
        expect(text('.mc-sample')).toContain('Phone The Last Ferry');
        tab('edit');
        fill('writing', 'Wide window');
        media.matches = false;
        media.dispatchEvent(new Event('change'));
        expect(text('.mc-note')).toContain('Wide window');
        fill('writing', 'Final text');
        tab('markdown');
        expect(text('.mc-sample pre')).toContain('Final text');
        vi.advanceTimersByTime(250);
        expect(compile).toHaveBeenCalledTimes(4);
    } finally {vi.useRealTimers(); vi.unstubAllGlobals();}
});

it('retires scheduled preview work on area change, Escape, discard and unload', () => {
    vi.useFakeTimers();
    try {
        setup();
        const compile = vi.spyOn(customActions, 'previewTitleCustomization');
        fill('writing', 'First');
        click('area-status');
        vi.advanceTimersByTime(250);
        expect(compile).toHaveBeenCalledTimes(1);
        fill('label-Queue', 'Soon');
        control('label-Queue').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        expect(text('.mc-confirm')).toContain('Discard unsaved changes');
        vi.advanceTimersByTime(250);
        expect(compile).toHaveBeenCalledTimes(1);
        click('back');
        expect(text('.mc-badge')).toBe('Soon');
        fill('label-Queue', 'Tomorrow');
        document.querySelector('.library-movie-editor')!.dispatchEvent(new Event('dismiss'));
        click('discard');
        const {dispose} = setup();
        compile.mockClear();
        fill('writing', 'Closed');
        dispose();
        vi.advanceTimersByTime(250);
        expect(compile).not.toHaveBeenCalled();
        expect(document.querySelector('.library-movie-editor')).toBeNull();
    } finally {vi.useRealTimers();}
});

it('bounds large Note writing while keeping Details and the full Markdown sample', () => {
    setup();
    vi.useFakeTimers();
    try {
        const lines = Array.from({length: 2000}, (_, i) => 'Line ' + i).join('\n');
        fill('writing', lines);
        vi.advanceTimersByTime(250);
        expect(document.querySelectorAll('.mc-section p:not(.mc-hint)').length).toBe(200);
        expect(text('.mc-note')).toContain('Line 199');
        expect(text('.mc-note')).not.toContain('Line 200');
        expect(text('.mc-note')).toContain('Details');
        expect(text('.mc-note')).toContain('Showing part of the writing.');
        tab('markdown');
        expect(text('.mc-sample pre')).toContain(lines);
    } finally {vi.useRealTimers();}
});

it.each(['remove-0', 'restore'])('keeps retired IDs after %s from silently rebinding old writing', async action => {
    const {dispose} = setup('properties');
    fill('new-key', '映画館');
    click('add-field');
    click('area-template');
    fill('writing', '{{ field.field }}');
    click('area-properties');
    click(action);
    click('back');
    expect(control('key-0').value).toBe('映画館');
    click(action);
    click('confirm-change');
    fill('new-key', '同伴者');
    click('add-field');
    fill('sample-0', 'Sam');
    click('review');
    expect(text('.mc-issue')).toContain('Unknown Movie field');
    expect(control('save')).toBeNull();
    click('area-template');
    fill('writing', '{{ field.field_2 }}');
    click('review');
    expect(text('.mc-confirm')).toContain('field.field_2');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    expect(save.mock.calls[0][2].profiles.movie.fields[0].id).toBe('field_2');
    click('undo');
    await vi.waitFor(() => expect(control('writing').value).toBe(''));
    dispose();
    setup('properties');
    fill('new-key', '映画館');
    click('add-field');
    click('area-template');
    expect(control('insert-field.field')).toBeTruthy();
});

it('names property groups as keys change and guards both Add and Enter at 32', () => {
    setup('properties');
    for (let i = 1; i <= 32; i++) {
        fill('new-key', 'Guest ' + i);
        click('add-field');
    }
    const group = control('key-1').closest('[role=group]');
    expect(group?.getAttribute('aria-label')).toContain('Guest 2');
    fill('key-1', 'Companion');
    expect(group?.getAttribute('aria-label')).toContain('Companion');
    expect(text('.mc-editor')).toContain('32 properties added. Remove one to add another.');
    expect(control('new-key').disabled).toBe(true);
    click('open-personal');
    expect(document.activeElement).toBe(control('my-properties'));
    fill('new-key', 'Extra');
    expect(control('add-field').disabled).toBe(true);
    click('add-field');
    control('new-key').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    expect(control('key-32')).toBeNull();
    click('remove-0');
    click('confirm-change');
    expect(control('new-key').disabled).toBe(false);
    fill('new-key', 'Replacement');
    click('add-field');
    expect(control('key-31').value).toBe('Replacement');
    expect(control('key-0').value).toBe('Companion');
    click('review');
    expect(control('save')).toBeTruthy();
});

it('counts code points in Note excerpts and preserves exact boundaries', () => {
    setup();
    vi.useFakeTimers();
    try {
        const limit = 'a'.repeat(16383) + '🎥';
        fill('writing', limit);
        vi.advanceTimersByTime(250);
        expect(text('.mc-issue')).toBe('');
        expect(text('.mc-note')).toContain(limit);
        expect(text('.mc-note')).not.toContain('Showing part');
        fill('writing', limit + 'end');
        vi.advanceTimersByTime(250);
        expect(text('.mc-section p:not(.mc-hint)')).toBe(limit);
        expect(text('.mc-note')).toContain('Showing part');
        click('review');
        expect(text('.mc-confirm')).toContain(limit + 'end');
    } finally {vi.useRealTimers();}
});

it('previews exactly 65,536 bytes of camera emoji and blocks one more even on immediate Review', async () => {
    setup();
    const limit = '🎥'.repeat(16384);
    expect(new TextEncoder().encode(limit)).toHaveLength(65536);
    vi.useFakeTimers();
    try {
        fill('writing', limit);
        vi.advanceTimersByTime(250);
        expect(text('.mc-issue')).toBe('');
        expect(text('.mc-section p:not(.mc-hint)')).toBe(limit);
        expect(text('.mc-note')).not.toContain('Showing part');
        for (const suffix of ['x', '🎥']) {
            fill('writing', limit + suffix);
            click('review');
            expect(text('.mc-issue')).toContain('64 KB');
            expect(control('save')).toBeNull();
            expect(save).not.toHaveBeenCalled();
        }
        fill('writing', limit);
        click('review');
        expect(text('.mc-confirm')).toContain(limit);
        vi.advanceTimersByTime(250);
        expect(text('.mc-issue')).toBe('');
    } finally {vi.useRealTimers();}
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][2].profiles.movie.template).toBe(limit);
});

it.each(['remove-0', 'restore'])('keeps IDs safe after %s, Save in the same editor and Undo', async action => {
    setup('properties');
    fill('new-key', '映画館');
    click('add-field');
    click('area-template');
    fill('writing', '{{ field.field }}');
    click('review');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    click('area-properties');
    click(action);
    click('confirm-change');
    click('area-template');
    fill('writing', '');
    click('review');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    expect(save.mock.calls[1][2].profiles.movie.fields).toEqual([]);
    click('area-properties');
    fill('new-key', '同伴者');
    click('add-field');
    click('area-template');
    expect(control('insert-field.field_2')).toBeTruthy();
    expect(control('insert-field.field')).toBeNull();
    fill('writing', '{{ field.field }}');
    click('review');
    expect(text('.mc-issue')).toContain('Unknown Movie field');
    expect(control('save')).toBeNull();
    fill('writing', '');
    click('area-properties');
    click('remove-0');
    click('confirm-change');
    expect(control('undo').hidden).toBe(false);
    click('undo');
    await vi.waitFor(() => expect(control('key-0')?.value).toBe('映画館'));
    click('area-template');
    expect(control('writing').value).toBe('{{ field.field }}');
    expect(control('insert-field.field')).toBeTruthy();
    expect(text('.mc-issue')).toBe('');
    expect(save.mock.calls[2][2]).toEqual(save.mock.calls[0][2]);
});

// jsdom has no layout. Model the alert taking space from this pane, not the textarea.
function alertGeometry(key: string, top: number, height: number, reducedBottom = 399) {
    const editor = document.querySelector<HTMLElement>('.mc-editor')!;
    const field = control(key);
    field.focus();
    editor.scrollTop = 40;
    const paneBounds = vi.spyOn(editor, 'getBoundingClientRect').mockImplementation(() =>
        new DOMRect(0, 118, 390, (text('.mc-issue') ? reducedBottom : 457) - 118));
    const fieldBounds = vi.spyOn(field, 'getBoundingClientRect').mockImplementation(() =>
        new DOMRect(16, top + 40 - editor.scrollTop, 358, height));
    return {editor, field, paneBounds, fieldBounds};
}

it('keeps the last line visible when a delayed error shrinks the pane after a paste', () => {
    setup();
    vi.useFakeTimers();
    try {
        const {editor, field, paneBounds, fieldBounds} = alertGeometry('writing', 308, 152);
        const preview = document.querySelector<HTMLElement>('.mc-preview')!;
        const outer = document.querySelector<HTMLElement>('.modal-content')!;
        preview.scrollTop = 12;
        outer.scrollTop = 18;
        fill('writing', 'Scene 1');
        fill('writing', 'Scene\n'.repeat(247) + '{{ missing }}');
        field.setSelectionRange(field.value.length - 3, field.value.length);
        field.scrollTop = 5500;
        expect(paneBounds).not.toHaveBeenCalled();
        expect(fieldBounds).not.toHaveBeenCalled();
        vi.advanceTimersByTime(250);
        expect(text('.mc-issue')).toContain('Unknown Movie field');
        expect(editor.scrollTop).toBe(109);
        expect(document.activeElement).toBe(field);
        expect([field.selectionStart, field.selectionEnd]).toEqual([field.value.length - 3, field.value.length]);
        expect([field.scrollTop, preview.scrollTop, outer.scrollTop]).toEqual([5500, 12, 18]);
        paneBounds.mockClear();
        fieldBounds.mockClear();
        fill('writing', 'Scene\n'.repeat(247) + '{{ missing_again }}');
        vi.advanceTimersByTime(250);
        expect(paneBounds).not.toHaveBeenCalled();
        expect(fieldBounds).not.toHaveBeenCalled();
        fill('writing', 'Fixed');
        vi.advanceTimersByTime(250);
        expect(editor.scrollTop).toBe(109);
    } finally {vi.useRealTimers();}
});

it.each([
    ['newly clipped', 400, 399, 93],
    ['still visible', 300, 399, 40],
    ['already scrolled out', 470, 399, 40],
    ['already clipped', 430, 399, 40],
    ['unchanged pane', 416, 457, 40],
    ['moved focus', 400, 399, 40],
] as const)('respects field visibility and focus when validating a status (%s)', (scenario, top, bottom, scroll) => {
    setup('status');
    vi.useFakeTimers();
    try {
        const {editor} = alertGeometry('label-Queue', top, 44, bottom);
        fill('label-Queue', '');
        if (scenario === 'moved focus') control('label-Backlog').focus();
        vi.advanceTimersByTime(250);
        expect(text('.mc-issue')).not.toBe('');
        expect(editor.scrollTop).toBe(scroll);
    } finally {vi.useRealTimers();}
});

it('inserts a formatted Book author at the saved selection and keeps profile-specific choices through Review and Undo', async () => {
    const {writes} = setup('template', false, 'book');
    expect(control('kind').value).toBe('book');
    fill('writing', 'What did … leave unsaid?');
    control('writing').setSelectionRange(9, 10);
    click('area-properties');
    expect(control('new-key')).toBeNull();
    fill('property-search', 'Authors');
    expect(control('property-author').parentElement?.hidden).toBe(false);
    expect(control('property-pages').parentElement?.hidden).toBe(true);
    click('property-author');
    expect(text('.mc-property:not([hidden])')).toContain('Key in the note · Author');
    fill('format-author', 'first');
    click('detail-author');
    click('write-author');
    expect(control('writing').value).toBe('What did {{ author | first }} leave unsaid?');
    expect(document.activeElement).toBe(control('writing'));
    expect(text('.mc-issue')).toBe('');
    expect(text('.mc-note')).toContain('Author');
    fill('scenario', 'sparse');
    fill('kind', 'game');
    expect(control('writing').value).toBe('');
    expect(control('scenario').value).toBe('typical');
    fill('writing', 'Playing on {{ primary_platform }}');
    fill('destination', 'book:properties');
    expect(control('property-search').value).toBe('Authors');
    expect(control('property-author').getAttribute('aria-expanded')).toBe('true');
    expect(control('scenario').value).toBe('sparse');
    expect(checked('detail-author')).toBe(true);
    fill('property-search', '');
    click('property-pages');
    click('detail-pages');
    click('up-pages');
    click('changed-only');
    expect(control('property-title').parentElement?.hidden).toBe(true);
    expect(control('property-author').parentElement?.hidden).toBe(false);
    expect(control('property-pages').parentElement?.hidden).toBe(false);
    click('review');
    expect(text('.mc-confirm')).toContain('Pages, Author');
    expect(text('.mc-confirm')).toContain('Written to new Book notes');
    expect(text('.mc-confirm')).toContain('Written to new Game notes');
    expect(save).not.toHaveBeenCalled();
    click('back');
    click('remove-fact-pages');
    click('review');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    const {profiles} = save.mock.calls[0][2];
    expect(profiles.book.template).toContain('{{ author | first }}');
    expect(profiles.book.facts).toEqual(['author']);
    expect(profiles.game.template).toContain('primary_platform');
    expect(profiles.movie.template).toBe('');
    click('undo');
    await vi.waitFor(() => expect(text('.mc-footer')).toContain('Changes undone'));
    expect(save.mock.calls[1][2]).toEqual(save.mock.calls[0][1]);
    expect(writes).toEqual([]);
});

it('uses one shared TV status set and limits the confirmed reset to those names', () => {
    setup('status', false, 'tv-episode');
    fill('label-Watching', 'Following');
    fill('phone-kind', 'tv-season');
    expect(control('label-Watching').value).toBe('Following');
    fill('destination', 'game:status');
    fill('label-In Progress', 'Playing now');
    fill('destination', 'tv-show:status');
    expect(control('label-Watching').value).toBe('Following');
    click('review');
    expect(text('.mc-confirm')).toContain('TV shows, TV seasons and TV episodes');
    expect(text('.mc-confirm').match(/Following/g)).toHaveLength(1);
    click('back');
    click('restore');
    expect(text('.mc-confirm')).toContain('TV shows, TV seasons and TV episodes');
    click('confirm-change');
    fill('kind', 'tv-episode');
    expect(control('label-Watching').value).toBe('Watching');
    click('review');
    expect(text('.mc-confirm')).not.toContain('Following');
    expect(text('.mc-confirm')).toContain('Playing now');
    expect(save).not.toHaveBeenCalled();
});

it('keeps hidden invalid writing and unfinished Movie keys from bypassing multi-kind Review', () => {
    setup('template', false, 'game');
    fill('writing', '{{ missing }}');
    fill('kind', 'book');
    fill('writing', 'A good book');
    click('review');
    expect(control('kind').value).toBe('game');
    expect(text('.mc-issue')).toContain('Game');
    expect(control('save')).toBeNull();
    fill('writing', 'Fixed');
    fill('destination', 'movie:properties');
    click('open-personal');
    expect(document.activeElement).toBe(control('new-key'));
    fill('new-key', 'Companion');
    fill('destination', 'book:template');
    click('review');
    expect(control('kind').value).toBe('movie');
    expect(document.activeElement).toBe(control('new-key'));
    expect(text('.mc-issue')).toContain('clear its key');
    expect(save).not.toHaveBeenCalled();
});

it('routes Movie facts to their existing owner while preserving separate Library and personal property choices', () => {
    setup('properties');
    click('property-director');
    expect(control('detail-director')).toBeNull();
    click('widget-link-director');
    expect(document.activeElement).toBe(control('director'));
    fill('director', 'hide');
    click('area-properties');
    click('changed-only');
    expect(control('property-director').parentElement?.hidden).toBe(false);
    click('open-personal');
    fill('new-key', 'Guest');
    click('add-field');
    fill('kind', 'book');
    click('property-author');
    click('detail-author');
    click('restore');
    expect(text('.mc-confirm')).not.toContain('personal property');
    click('confirm-change');
    fill('kind', 'movie');
    expect(control('key-0').value).toBe('Guest');
    click('review');
    expect(text('.mc-confirm')).toContain('Director in Details · Default → Hide');
    expect(text('.mc-confirm')).not.toContain('Author');
});

it('opens the requested widget and reviews sparse inherited and per-title options together', async () => {
    setup('widgets', false, 'book', 'header');
    expect(control('widget-header').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(control('widget-header'));
    fill('widget-scope', 'all');
    click('header.cover');
    fill('widget-scope', 'book');
    expect(checked('header.cover')).toBe(false);
    click('header.cover');
    fill('kind', 'movie');
    expect(document.querySelector('.mc-poster')).toBeNull();
    click('stills');
    click('restore');
    click('confirm-change');
    click('review');
    expect(text('.mc-confirm')).toContain('Shared · Header and navigation · Cover');
    expect(text('.mc-confirm')).toContain('Book · Header and navigation · Cover');
    expect(text('.mc-confirm')).not.toContain('Stills');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    expect(save.mock.calls[0][2].options).toEqual({all:{'header.cover':false}, book:{'header.cover':true}});
    click('undo');
    await vi.waitFor(() => expect(text('.mc-footer')).toContain('Changes undone'));
    expect(document.querySelector('.mc-poster')).not.toBeNull();
});

it.each([
    ['movie','director'], ['book','author'], ['game','primary_platform'],
    ['tv-show','network'], ['tv-season','season'], ['tv-episode','code'],
] as const)('inserts a real %s property through the searchable writing picker', (kind, id) => {
    setup('template', false, kind);
    click('insert');
    fill('insert-search', id);
    expect(control('insert-' + id).hidden).toBe(false);
    click('insert-' + id);
    expect(control('writing').value).toBe('{{ ' + id + ' }}');
    expect(text('.mc-issue')).toBe('');
    tab('markdown');
    expect(text('.mc-sample')).not.toContain('{{ ' + id + ' }}');
    expect(text('.mc-sample')).toContain('---');
});

it('shows a false personal answer alongside a Library detail with both keys preserved', () => {
    setup('properties');
    click('open-personal');
    fill('new-key', 'Double feature');
    click('add-field');
    fill('type-0', 'checkbox');
    fill('sample-0', 'false');
    click('property-title');
    click('detail-title');
    expect(text('.mc-section dl')).toContain('Double featurefalse');
    expect(text('.mc-section dl')).toContain('TitleThe Last Ferry');
    tab('markdown');
    expect(text('.mc-sample pre')).toContain('Double feature: false');
    expect(text('.mc-sample pre')).toContain('Title: The Last Ferry');
    expect(save).not.toHaveBeenCalled();
});

it('retains legacy Movie aliases and writing through an unrelated Book save and checks only renamed statuses', async () => {
    const legacy = defaultMovieCustomization();
    legacy.template = 'At the cinema · {{ status.label }}';
    legacy.labels = {...legacy.labels, Queue:'Planning', Backlog:'Waiting', Index:'Not started'};
    setup('template', false, 'movie', undefined, legacy);
    expect(text('.mc-issue')).toBe('');
    expect(text('.mc-note')).toContain('At the cinema · Planning');
    fill('destination', 'book:properties');
    click('property-author');
    click('detail-author');
    click('review');
    click('save');
    await vi.waitFor(() => expect(control('undo')?.hidden).toBe(false));
    expect(save.mock.calls[0][2].profiles.movie).toMatchObject(legacy);
    fill('destination', 'movie:status');
    expect(control('label-Backlog').value).toBe('Waiting');
    fill('label-Backlog', 'Dropped');
    click('review');
    expect(text('.mc-issue')).toContain('distinct name');
    expect(control('save')).toBeNull();
    fill('label-Backlog', 'For later');
    click('review');
    click('save');
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][2].profiles.movie.labels).toEqual({...legacy.labels, Backlog:'For later'});
});

it('keeps native Details in the Book Markdown table in place and orders additions around it', () => {
    setup('properties', false, 'book');
    const labels = () => Array.from(document.querySelectorAll('.mc-note dt'), node => node.textContent);
    const original = labels();
    expect(original).toEqual(['Author', 'Publisher', 'Publication date', 'Pages']);
    for (const id of ['pages', 'author', 'release_date', 'genres']) {
        click('property-' + id);
        const hints = document.querySelectorAll('.mc-property:not([hidden]) .mc-hint:not([hidden])');
        expect([...hints].some(hint => hint.textContent?.includes('Already shown by default'))).toBe(id !== 'genres');
        click('detail-' + id);
    }
    expect(labels()).toEqual([...original, 'Genres']);
    click('area-widgets');
    click('widget-details');
    click('details.first');
    expect(labels()).toEqual(['Genres', ...original]);
});

it('recognizes the Episode air date by field identity in hints and ordered Details', () => {
    setup('properties', false, 'tv-episode');
    click('property-date_aired');
    expect([...document.querySelectorAll('.mc-property:not([hidden]) .mc-hint:not([hidden])')].some(node => node.textContent?.includes('Already shown by default'))).toBe(true);
    click('detail-date_aired');
    click('area-widgets');
    click('widget-details');
    click('details.keys');
    click('details.first');
    const labels = Array.from(document.querySelectorAll('.mc-note dt'), node => node.textContent);
    expect(labels[0]).toBe('Air date');
    expect(labels).not.toContain('Date Aired');
});

it('orders native Details generated without a Markdown table without duplicating or losing units', () => {
    const preview = customActions.previewTitleCustomization;
    const spy = vi.spyOn(customActions, 'previewTitleCustomization').mockImplementation((...args) => {
        const result = preview(...args);
        return {...result, content:result.content.split('## Details')[0]};
    });
    try {
        setup('properties', false, 'book');
        const labels = () => Array.from(document.querySelectorAll('.mc-note dt'), node => node.textContent);
        expect(labels()).toContain('Author');
        click('property-author');
        expect(text('.mc-property:not([hidden])')).toContain('Already shown by default');
        click('detail-author');
        click('property-pages');
        click('detail-pages');
        expect(labels().filter(label => label === 'Author')).toHaveLength(1);
        expect(labels().indexOf('Length')).toBeLessThan(labels().indexOf('Author'));
        click('area-widgets');
        click('widget-details');
        click('details.first');
        expect(labels().slice(0,2)).toEqual(['Author', 'Length']);
        expect(labels()).toContain('Publisher');
        expect(labels()).not.toContain('Pages');
        expect(text('.mc-note dl')).toContain('328 pages');
        expect(text('.mc-note dl')).toContain('Lena Park, Eli West');
        expect(document.querySelector('.mc-note a')).toBeNull();
        click('area-properties');
        click('up-pages');
        expect(labels().slice(0,2)).toEqual(['Length', 'Author']);
    } finally {spy.mockRestore();}
});

it.each([['game','Owned platforms'], ['tv-show','First aired'], ['tv-episode','Position']] as const)(
    'includes native Details before selecting any %s additions', (kind, label) => {
        setup('properties', false, kind);
        expect(text('.mc-note')).toContain(label);
    });

it('uses only the selected surface sample for shared widgets before returning to the title', () => {
    setup('widgets', false, 'book', 'continue');
    expect(document.querySelector('.mc-widget-sample')).not.toBeNull();
    expect(document.querySelector('.mc-note')).toBeNull();
    click('widget-header');
    expect(text('.mc-note')).toContain('A Map of the Sound');
});

it('avoids repeating Game and copy rows and stock credits in the selected Details', () => {
    setup('properties', false, 'game');
    for (const id of ['owned_platforms', 'developer']) {
        click('property-' + id);
        click('detail-' + id);
    }
    const labels = Array.from(document.querySelectorAll('.mc-note dt'), node => node.textContent);
    expect(labels.filter(label => label === 'Owned platforms')).toHaveLength(1);
    expect(labels).not.toContain('Developer');
});
