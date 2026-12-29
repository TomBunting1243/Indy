import {afterEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {Component, createMockApp, installObsidianDom} from './obsidian-mock';
import {mountDashboardView, type DashboardDeps} from '../src/dashboard-views';
import {bindMediaCustomization, defaultCustomizationDraft, refreshMediaCustomization, storedMediaCustomization} from '../src/media-customization';
import {setWidgetPreference, type WidgetScope, type WidgetValue} from '../src/widget-settings';
import {DEFAULT_SETTINGS} from '../src/settings';

installObsidianDom();
const owners: Component[] = [];
afterEach(() => {
    for (const owner of owners.splice(0)) owner.unload();
    document.body.replaceChildren();
});

async function fixture(medium:string, count:number) {
    const {app,addFile,opened,writes} = createMockApp(), owner = new Component();
    owners.push(owner);
    owner.load();
    const settings = structuredClone(DEFAULT_SETTINGS), draft = defaultCustomizationDraft();
    owner.register(bindMediaCustomization(app, () => settings));
    function set(kind:WidgetScope, key:string, value?:WidgetValue) {
        setWidgetPreference(draft.options, kind, key, value);
        settings.mediaCustomization = storedMediaCustomization(draft);
        refreshMediaCustomization(app);
    }
    const file = (name:string) => addFile(name+'.md','') as unknown as TFile;
    const data = Array.from({length:count+1}, (_,i) => ({
        title:'Title '+i, file:file('Title '+i), year:'1996',
        frontmatter:{Type:medium, Status:i<count?'Queue':'Index', Rating:'A', Favorite:true},
    }));
    const rows = vi.fn(() => data);
    const index = {ready:Promise.resolve(), rows, on:() => () => {}};
    const mount = async (name:string, args:object) => {
        const root = document.body.createDiv();
        await mountDashboardView(root, file(name), 'media-lens', {medium,...args}, owner as never, {app,api:{},index} as unknown as DashboardDeps);
        return root;
    };
    const hub = await mount('Collection',{hubStatus:'Queue'});
    const first = () => hub.querySelector<HTMLAnchorElement>('a.media-lens-item')!;
    return {hub, mount, first, data, rows, set, owner, opened, writes};
}

it.each(['movie','book','tv','game'])('refreshes only the %s collection details while retaining compact signals and destinations', async medium => {
    const f = await fixture(medium,2);
    const kind = medium === 'tv' ? 'tv-show' : medium as 'movie'|'book'|'game';
    const meta = () => f.first().querySelector('.media-lens-meta')!;
    expect(f.hub.querySelectorAll('.library-hub-status-list .media-lens-item')).toHaveLength(2);
    expect(meta().textContent).toContain('1996 · Queue · A');
    const stock = f.first();
    f.rows.mockClear();
    f.set('library','saved-search.year',false);
    f.set(kind,'hub-shelf.limit','4');
    f.set(kind === 'book' ? 'movie' : 'book','hub-shelf.details',false);
    expect(f.rows).not.toHaveBeenCalled();
    expect(f.first()).toBe(stock);
    f.set('all','hub-shelf.details',false);
    expect(meta().textContent).not.toContain('1996');
    expect(meta().textContent).toContain('Queue · A');
    expect(meta().querySelector('.library-row-glyph.is-favorite')).not.toBeNull();
    expect(f.hub.textContent).not.toContain('Title 2');
    f.first().click();
    expect(f.opened.at(-1)?.file).toBe(f.data[0].file);
    f.set(kind,'hub-shelf.details',true);
    expect(meta().textContent).toContain('1996');
    f.set(kind,'hub-shelf.details');
    expect(meta().textContent).not.toContain('1996');
    f.set('all','hub-shelf.details');
    expect(meta().textContent).toContain('1996');
    f.owner.unload();
    f.rows.mockClear();
    f.set(kind,'hub-shelf.details',false);
    expect(f.rows).not.toHaveBeenCalled();
    expect(f.writes).toEqual([]);
});

it('retains expanded generated posters and keeps independent saved-search defaults in the adjacent pane', async () => {
    const f = await fixture('book',14);
    const standalone = await f.mount('Standalone search',{title:'All books',layout:'list',limit:3});
    const other = standalone.querySelector('.media-lens-item');
    expect(other?.textContent).toContain('1996');
    expect(f.hub.querySelectorAll('.media-lens-posters .media-lens-item')).toHaveLength(12);
    f.hub.querySelector<HTMLButtonElement>('.library-see-all')!.click();
    const last = () => f.hub.querySelector<HTMLAnchorElement>('.media-lens-item:last-child')!;
    last().focus();
    const href = last().dataset.href;
    f.set('book','hub-shelf.details',false);
    expect(f.hub.textContent).not.toContain('1996');
    expect(f.hub.querySelectorAll('.media-lens-item:not([hidden])')).toHaveLength(14);
    expect(last().dataset.href).toBe(href);
    expect(document.activeElement).toBe(last());
    expect(last().querySelector('.library-cover-grade')?.textContent).toBe('A');
    last().click();
    expect(f.opened.at(-1)?.file.path).toBe(href);
    expect(standalone.querySelector('.media-lens-item')).toBe(other);
    const compact = f.first();
    f.set('library','saved-search.year',false);
    expect(f.first()).toBe(compact);
    expect(standalone.textContent).not.toContain('1996');
    expect(standalone.querySelectorAll('.media-lens-item')).toHaveLength(3);
    expect(f.writes).toEqual([]);
});
