import {MobileTaskModal} from '../src/mobile-sheet';
import {beforeEach, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom,TFolder} from './obsidian-mock';
import type {TitleKind} from '../src/media-customization';
import {bindMovieCustomization,defaultMovieCustomization} from '../src/movie-customization';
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
vi.mock('../src/mobile-sheet', async original => ({
    ...await original<typeof import('../src/mobile-sheet')>(),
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
beforeEach(() => {
    installObsidianDom();
    document.body.replaceChildren();
    host.label = true;
    host.cancelDefault = false;
    save.mockReset().mockResolvedValue(undefined);
});

function setup(area: MovieArea = 'status', plainMarkdown = false, kind:TitleKind = 'movie', widgetId?:string, saved = defaultMovieCustomization(), layout?:string) {
    const mock = createMockApp();
    const {app, writes} = mock;
    let cleanup = () => {};
    const plugin = {app, runtimeReady: true, settings: {plainMarkdown, documentTemplates: layout !== undefined ? {[kind]:{version:1,revision:layout ? 1 : 0,body:layout}} : undefined, markdownOnlyNewNotes: false, productionHeader: true, renderBlocks: true}, register: (fn: () => void) => {cleanup = fn;}};
    bindMovieCustomization(app as never, () => saved);
    openMovieCustomization(plugin as never, area, null, kind, widgetId);
    return {plugin, saved, writes, mock, dispose: () => cleanup()};
}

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
    click('area-properties');
    opener.remove();
    const replacement = document.body.createEl('button', {attr: {'data-fd-control': 'customize-movie-status'}});
    document.body.createEl('button', {attr: {'data-fd-control': 'customize-movie-properties'}});
    control('new-key').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    expect(document.activeElement).toBe(replacement);
    expect(document.querySelector('.library-movie-editor')).toBeNull();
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

it('returns focus to Changed only when restoring Director hides the originating property', () => {
    setup('properties');
    click('property-director');
    click('widget-link-director');
    fill('director', 'hide');
    click('area-properties');
    click('changed-only');
    expect(control('widget-link-director').closest('[hidden]')).toBeNull();
    click('widget-link-director');
    fill('director', 'default');
    control('jump-back').focus();
    click('jump-back');
    expect(control('property-director').parentElement?.hidden).toBe(true);
    expect(document.activeElement).toBe(control('changed-only'));
});

it('routes Movie facts to their existing owner while preserving separate Library and personal property choices', () => {
    setup('properties');
    click('property-director');
    expect(control('detail-director')).toBeNull();
    click('widget-link-director');
    expect(document.activeElement).toBe(control('director'));
    control('jump-back').focus();
    click('jump-back');
    expect(document.activeElement).toBe(control('widget-link-director'));
    click('widget-link-director');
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

function discoveryEditor(kind:TitleKind) {
    const result = setup('properties',false,kind);
    const {plugin,mock} = result;
    const fields:Record<string,Record<string,unknown>> = {
        'Library/Books':{Type:'book','Book club':'Private club',Conflict:3},
        'Library/Video Games':{Type:'game',Status:'Queue','Book club':'Private game'},
        'Library/Movies':{Type:'movie',minutes:102},
    };
    for (const path of Object.keys(fields)) {
        mock.files.set(path,new TFolder(path));
        mock.addFile(path+'/One.md','Untouched');
    }
    Object.assign(plugin,{readMediaFolderRevision:()=>({revision:0}),index:{isReady:true,isMediaPending:()=>false}});
    Object.assign(mock.raw.vault,{configDir:'.obsidian',getFolderByPath:(path:string)=>mock.files.get(path)});
    const cache = vi.fn((file:{parent:{path:string}})=>({frontmatter:fields[file.parent.path]}));
    Object.assign(mock.raw.metadataCache,{getFileCache:cache});
    return {...result,cache,fields};
}

it('shares one explicitly approved singleton with another eligible kind', async () => {
    const {cache,writes} = discoveryEditor('book');
    fill('property-search','Book club');
    expect(cache).not.toHaveBeenCalled();
    click('find-properties');
    expect(text('.mc-editor')).toContain('Checked 1 book note');
    expect(control('discover-Book club').textContent).toContain('1 of 1 note');
    expect(text('.mc-editor')).not.toContain('Private club');
    const calls = cache.mock.calls.length;
    fill('property-search','club');
    expect(cache).toHaveBeenCalledTimes(calls);
    click('discover-Book club');
    click('include-game');
    click('use-property');
    expect(document.activeElement).toBe(control('property-property.book_club'));
    click('detail-property.book_club');
    click('review');
    expect(text('.mc-confirm')).toContain('Read Book club as its own field on books');
    expect(text('.mc-confirm')).toContain('Read Book club as its own field on games');
    expect(text('.mc-confirm')).not.toContain('Private');
    click('save');
    await vi.waitFor(() => expect(control('undo').hidden).toBe(false));
    const saved = save.mock.calls[0][2];
    const read = {id:'book_club',propertyName:'Book club',type:'text'};
    expect(saved.profiles.book.reads).toEqual([read]);
    expect(saved.profiles.game.reads).toEqual([read]);
    expect(saved.profiles.movie.reads).toBeUndefined();
    expect(saved.profiles.book.facts).toEqual(['property.book_club']);
    expect(saved.profiles.game.facts).toEqual([]);
    expect(JSON.stringify(saved)).not.toContain('Private');
    expect(writes).toEqual([]);
});

it('maps a numeric Runtime alias without changing its widget, then removes only the mapping and undoes', async () => {
    const {writes} = discoveryEditor('movie');
    click('find-properties');
    click('discover-minutes');
    fill('use-for','runtime');
    click('use-property');
    expect(document.activeElement).toBe(control('property-runtime'));

    expect(text('.mc-note')).toContain('1h 42m');
    click('review');
    expect(text('.mc-confirm')).toContain('Read minutes as Runtime on movies');
    click('save');
    await vi.waitFor(() => expect(control('undo').hidden).toBe(false));
    const previous = save.mock.calls[0][2];
    expect(previous.profiles.movie.widgets.runtime).toBe('default');
    expect(previous.profiles.movie.fields).toEqual([]);
    click('area-properties');
    click('remove-read-minutes');
    click('confirm-change');
    click('review');
    click('save');
    await vi.waitFor(() => expect(control('undo').hidden).toBe(false));
    expect(save.mock.calls[1][2].profiles.movie.reads).toBeUndefined();
    click('undo');
    await vi.waitFor(() => expect(save.mock.calls[2][2]).toEqual(previous));
    expect(writes).toEqual([]);
});

it('refuses an entire multi-kind approval after one cached type changes', () => {
    const {fields} = discoveryEditor('book');
    click('find-properties');
    click('discover-Book club');
    click('include-game');
    fields['Library/Video Games']['Book club'] = false;
    click('use-property');
    expect(text('.mc-property:not([hidden])')).toContain('Scan again');
    expect(control('review').disabled).toBe(true);
    expect(control('property-property.book_club')).toBeNull();
});

it('keeps pending property keys and filters while searching and returns focus on Escape',()=>{
    const {cache}=discoveryEditor('movie');
    fill('new-key','Guest');
    fill('property-search','Genres');
    click('find');
    fill('customization-search','book properties current page');
    const enter=()=>control('customization-search').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    enter();
    expect(control('kind').value).toBe('book');
    expect(document.activeElement?.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.textContent).toContain('Current page');
    control('jump-back').focus();
    click('jump-back');
    expect(document.activeElement).toBe(control('find'));
    expect(control('new-key').value).toBe('Guest');
    expect(control('property-search').value).toBe('Genres');
    click('find');
    expect(control('customization-search').value).toContain('current page');
    control('customization-search').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    expect(document.activeElement).toBe(control('find'));
    expect(cache).not.toHaveBeenCalled();
    click('review');
    expect(control('save')).toBeNull();
    expect(document.activeElement).toBe(control('new-key'));
});

const confirmSave=async()=>{
    click('review');
    expect(text('.mc-issue')).toBe('');
    click('save');
    await vi.waitFor(()=>expect(control('undo')?.hidden).toBe(false));
    return save.mock.calls.at(-1)![2];
};
const preset=(name:string)=>{
    click('presets');
    click('preset-make');
    fill('preset-name',name);
    click('preset-submit');
};

it('captures only reviewed settings, previews removals, restores a draft and saves Previous setup with exact Undo',async()=>{
    const {writes}=setup();
    preset('Travel');
    expect(text('.mc-editor')).toContain('Pending');
    click('area-status');
    fill('label-Queue','On the train');
    click('review');
    expect(text('.mc-confirm')).toContain('Make Travel');
    click('back');
    fill('label-Queue','On the bus');
    const a=await confirmSave();
    const item=a.shelf.items[0];
    expect(item.image.movie.labels.Queue).toBe('On the bus');
    click('area-properties');
    fill('new-key','Guest');
    click('add-field');
    fill('sample-0','Private sample');
    fill('destination','tv-show:status');
    fill('label-Watching','Following');
    const b=await confirmSave();
    expect(JSON.stringify(b)).not.toContain('Private sample');
    expect(b.shelf).toEqual(a.shelf);
    fill('label-Watching','More');
    const use=()=>{
        click('preset-preview-'+item.id);
        expect(text('.mc-editor')).toContain('Stop adding Guest');
        expect(text('.mc-editor')).toContain('More → Watching');
        click('preset-use');
        click('confirm-change');
    };
    click('presets');
    use();
    click('preset-return');
    click('confirm-change');
    use();
    const c=await confirmSave();
    expect(c.shelf.previous.movie.fields[0].propertyName).toBe('Guest');
    expect(c.shelf.previous.media.titles['tv-show'].labels.Watching).toBe('Following');
    expect(c.profiles.movie.fields).toEqual([]);
    expect(c.profiles['tv-episode'].labels).toBe(c.profiles['tv-show'].labels);
    click('undo');
    await vi.waitFor(()=>expect(save.mock.calls.at(-1)![2]).toEqual(b));
    expect(writes).toEqual([]);
});

it('protects pending names and captures, refuses duplicate names and confirms preset deletion',async()=>{
    setup();
    preset('Café');
    click('preset-cancel');
    expect(control('review').disabled).toBe(true);
    preset('Café');
    const a=await confirmSave();
    const id=a.shelf.items[0].id;
    preset('Cafe');
    expect(text('.mc-issue')).toContain('distinct');
    click('area-properties');
    expect(document.activeElement).toBe(control('preset-name'));
    click('preset-back');
    click('preset-rename-'+id);
    fill('preset-name','Evening');
    click('preset-submit');
    click('preset-delete-'+id);
    expect(text('.mc-confirm')).toContain('Evening');
    click('back');
    expect(text('.mc-editor')).toContain('Evening');
    click('preset-delete-'+id);
    click('confirm-change');
    const next=await confirmSave();
    expect(next.shelf).toBeUndefined();
    expect(a.shelf.items[0].name).toBe('Café');
});

it('uses one scoped saved image, invalidates stale results and never saves preview values',async()=>{
    const {mock}=discoveryEditor('book');
    const saved='---\nType: book\nTitle: One\nAuthor: [Lena, Ethan]\nPages: 328\nCurrent Page: 96\nPrivate: confidential\n---\n## Notes\nDo not copy.';
    const file=mock.addFile('Library/Books/One.md',saved);
    const binary=vi.fn(async()=>new TextEncoder().encode(saved).buffer);
    Object.assign(mock.raw.vault,{readBinary:binary});
    Object.assign(mock.raw.metadataCache,{on:mock.raw.vault.on,offref:mock.raw.vault.offref});
    click('property-remaining_pages');
    click('detail-remaining_pages');
    fill('scenario','choose');
    expect(binary).not.toHaveBeenCalled();
    click('note-choice-0');
    await vi.waitFor(()=>expect(text('.mc-sample')).toContain('232'));
    expect(text('.mc-sample')).not.toMatch(/confidential|Do not copy/u);
    expect(binary).toHaveBeenCalledTimes(1);
    mock.emit('modify',file);
    expect(text('.mc-sample')).toContain('The note changed');
    expect(text('.mc-sample')).not.toContain('232');
    click('reload-note');
    await vi.waitFor(()=>expect(text('.mc-sample')).toContain('232'));
    expect(binary).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(await confirmSave())).not.toMatch(/Lena|One.md/u);
    expect(mock.writes).toEqual([]);
});

it('reviews explicit mobile choices and applies a named setup and Previous setup through the same review',async()=>{
    setup('widgets');
    fill('widget-device','mobile');
    expect(control('review').disabled).toBe(true);
    fill('runtime','hide');
    preset('Small screen');
    click('review');
    expect(text('.mc-confirm')).toContain('Mobile');
    expect(text('.mc-confirm')).toContain('Movie · Runtime · Default (All devices) → Hide');
    click('back');
    const first=await confirmSave();
    click('area-widgets');
    fill('runtime','default');
    const second=await confirmSave();
    expect(second.devices.mobile.movie.runtime).toBe('default');
    click('presets');
    click('preset-preview-'+first.shelf.items[0].id);
    expect(text('.mc-editor')).toContain('Default → Hide');
    click('preset-use');
    click('confirm-change');
    const third=await confirmSave();
    expect(third.devices.mobile.movie.runtime).toBe('hide');
    click('preset-previous');
    click('preset-use');
    click('confirm-change');
    const restored=await confirmSave();
    expect(restored.devices.mobile.movie.runtime).toBe('default');
    expect(restored.shelf.previous.media.devices.mobile.movie.runtime).toBe('hide');
});

it('refuses to switch over pending work or a changed review context and keeps unsaved changes on a failed save',async()=>{
    const {plugin}=setup();
    preset('Starting point');
    const item=(await confirmSave()).shelf.items[0];
    click('area-properties');
    fill('new-key','Guest');
    click('presets');
    click('preset-preview-'+item.id);
    expect(control('preset-use')).toBeNull();
    expect(text('.mc-issue')).toContain('new property');
    click('area-properties');
    expect(control('new-key').value).toBe('Guest');
    click('add-field');
    plugin.settings.markdownOnlyNewNotes=true;
    click('review');
    expect(text('.mc-issue')).toContain('settings changed');
    plugin.settings.markdownOnlyNewNotes=false;
    click('review');
    save.mockRejectedValueOnce(new Error('private'));
    click('save');
    await vi.waitFor(()=>expect(control('save').disabled).toBe(true));
    expect(text('.mc-issue')).not.toContain('private');
    click('back');
    expect(control('key-0').value).toBe('Guest');
    expect(control('undo').hidden).toBe(true);
});

it.each(['restore','phone','presets','key','pointer','input','repaint','covered','changed focus','close','ordinary'])(
    'keeps native Settings destination focus through first-selector autofocus (%s)',async scenario=>{
        const {app}=createMockApp();
        const plugin={app,runtimeReady:true,register:vi.fn(),settings:{productionHeader:true,renderBlocks:true}};
        const destination=scenario==='presets'?{kind:'book',area:'widgets',presets:true} as const
            :{kind:'book',area:'status',focus:'label-Queue'} as const;
        const original=MobileTaskModal.prototype.open;
        const picker=scenario==='phone'?'phone-kind':'kind';
        let first:Element|null=null;
        const native=vi.spyOn(MobileTaskModal.prototype,'open').mockImplementation(function(this:MobileTaskModal) {
            this.modalEl.addClass('modal');
            document.body.createDiv({cls:'modal-container'}).append(this.modalEl);
            original.call(this);
            first=document.activeElement;
            control(picker).focus();
        });
        try {
            openMovieCustomization(plugin as never,destination.area,null,'book',scenario==='ordinary'?undefined:destination);
            const target=control(scenario==='presets'?'panel-back':'label-Queue');
            if(scenario!=='ordinary') expect(first).toBe(target);
            expect(document.activeElement).toBe(control(picker));
            if(scenario==='key') control(picker).dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));
            if(scenario==='pointer') control(picker).dispatchEvent(new Event('pointerdown',{bubbles:true}));
            if(scenario==='input') control(picker).dispatchEvent(new Event('input',{bubbles:true}));
            if(scenario==='repaint') {click('area-widgets');click('area-status');control('kind').focus();}
            if(scenario==='covered') document.body.createDiv({cls:'modal-container'}).createDiv({cls:'modal'});
            if(scenario==='changed focus') control('find').focus();
            if(scenario==='close') document.querySelector('.library-movie-editor')!.dispatchEvent(new Event('dismiss'));
            const prior=document.activeElement;
            await new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
            expect(document.activeElement).toBe(['restore','phone','presets'].includes(scenario)?target:prior);
            control('kind')?.focus();
            await new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
            if(scenario!=='close') expect(document.activeElement).toBe(control('kind'));
        } finally {native.mockRestore();}
    });
