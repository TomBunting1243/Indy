import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {ToggleComponent} from 'obsidian';
import {installObsidianDom} from './obsidian-mock';
import {paintWidgetEditor, paintWidgetSample, type WidgetEditorState} from '../src/widget-custom-editor';
import {setWidgetPreference, widgetSpecs, type WidgetSettings} from '../src/widget-settings';
import type {TitleKind} from '../src/media-customization';

beforeEach(() => installObsidianDom());
afterEach(() => document.body.replaceChildren());

function open(kind: TitleKind = 'book', settings: WidgetSettings = {}, state: WidgetEditorState = {}) {
    const editor = document.body.createDiv(), sample = document.body.createDiv(), host = new AbortController();
    const preview = vi.fn(() => {sample.empty(); paintWidgetSample(sample,kind,settings,state);});
    let confirm: (() => void) | undefined;
    paintWidgetEditor(editor,kind,settings,state,host.signal,preview,(parent,label,key,value,change) => {
        const toggle = new ToggleComponent(parent).setValue(value).onChange(next => {change(next); preview();});
        toggle.toggleEl.dataset.fdControl = key;
        toggle.toggleEl.tabIndex = 0;
        return context => toggle.toggleEl.setAttribute('aria-label', [label, context].join(' · '));
    }, (_opener,_title,_message,_action,apply) => {confirm = apply;});
    preview();
    const lookup = (key: string) => editor.querySelector<HTMLElement>('[data-fd-control="' + key + '"]');
    const click = (key:string) => lookup(key)!.click();
    const select = (key:string,value:string) => {
        const el = lookup(key) as HTMLSelectElement;
        el.value = value;
        el.dispatchEvent(new Event('change'));
    };
    const search = (text:string) => {
        const input = lookup('widget-search') as HTMLInputElement;
        input.focus();
        input.value = text;
        input.dispatchEvent(new Event('input'));
        expect(document.activeElement).toBe(input);
    };
    return {editor,sample,settings,state,host,lookup,click,select,search,confirm:() => confirm!()};
}

it('finds groups and everyday terms without crossing the selected title scope', () => {
    const {search,lookup,editor,state,click} = open();
    expect(lookup('widget-game-progress')).toBeNull();
    for (const [term,id] of [['highlights','book-highlights'],['home','continue'],['Sidebar','now'],
        ['Bases calendar','library-year-calendar'],['search creator','search-results'],['rating','review'],
        ['collections','hub-counts'],['playlists','playlist-members']]) {
        search(term);
        expect(lookup('widget-' + id),term).toBeTruthy();
    }
    click('widget-playlist-members');
    expect(state.selected).toBe('playlist-members');
    search('no-such-control');
    expect(editor.textContent).toContain('No matching widgets');
    expect(state.selected).toBeUndefined();
    search('');
    expect(lookup('widget-reading-log')).toBeTruthy();
});

it('keeps inherited and local switches distinct, restores focus and honors Changed only', () => {
    const {editor,settings,lookup,click,select} = open('book');
    click('widget-header');
    select('widget-scope','all');
    click('header.cover');
    expect(settings).toEqual({all:{'header.cover':false}});
    expect(document.activeElement).toBe(lookup('header.cover'));
    select('widget-scope','book');
    expect(lookup('header.cover')?.getAttribute('aria-label')).toContain('Header and navigation · Books');
    expect(editor.textContent).toContain('Off · All supported types');
    click('widget-changed');
    expect(lookup('widget-header')).toBeTruthy();
    expect(lookup('widget-continue')).toBeNull();
    click('header.cover');
    expect(settings.book).toEqual({'header.cover':true});
    editor.querySelector<HTMLButtonElement>('[aria-label^="Use shared choice for Cover"]')!.click();
    expect(settings).toEqual({all:{'header.cover':false}});
    expect(document.activeElement).toBe(lookup('header.cover'));
    expect(editor.textContent).toContain('Off · All supported types');
});

it('confirms a scoped widget reset without disturbing siblings, then restores the draft after remount', () => {
    const settings: WidgetSettings = {book:{'header.cover':false,'header.facts':false,'review.grade':false},all:{'header.cover':true}};
    const f = open('book',settings,{selected:'header',query:'cover'});
    f.editor.querySelector<HTMLButtonElement>('.mc-box .fd-btn--secondary')!.click();
    expect(settings.book?.['header.cover']).toBe(false);
    f.confirm();
    expect(settings).toEqual({book:{'review.grade':false},all:{'header.cover':true}});
    expect(document.activeElement).toBe(f.lookup('widget-header'));
    f.host.abort();
    const next = open('book', settings, f.state);
    expect((next.lookup('widget-search') as HTMLInputElement).value).toBe('cover');
    expect(next.lookup('widget-header')?.getAttribute('aria-expanded')).toBe('true');
    expect(next.editor.textContent).toContain('On · All supported types');
});

it('previews actual draft limits and excerpts in inert text and refuses stale input', () => {
    const f = open('game',{}, {selected:'continue'});
    f.select('widget-example','long');
    f.select('continue.limit','4');
    expect(f.sample.textContent).toContain('Up to 4 shown initially');
    expect(f.settings).toEqual({library:{'continue.limit':'4'}});
    const stale = f.lookup('continue.limit') as HTMLSelectElement;
    f.click('widget-quick-note');
    f.select('quick-note.excerpt','120');
    expect(f.sample.querySelector('p')!.textContent).toHaveLength(121);
    f.select('widget-example','sparse');
    expect(f.sample.textContent).toContain('Some details are missing');
    f.select('widget-example','empty');
    expect(f.sample.textContent).toContain('Nothing to show');
    expect(f.sample.querySelector('button,input,select,a,img')).toBeNull();
    stale.value = '8';
    stale.dispatchEvent(new Event('change'));
    expect(f.settings.library?.['continue.limit']).toBe('4');
    f.host.abort();
    f.select('quick-note.excerpt','300');
    expect(f.settings.game?.['quick-note.excerpt']).toBe('120');
});

it('shows each eligible registry row once and opens no controls for other types', () => {
    for (const kind of ['movie','book','game','tv-show','tv-season','tv-episode'] as const) {
        const {editor,settings} = open(kind);
        const ids = [...editor.querySelectorAll<HTMLElement>('.mc-widget-open')].map(row => row.dataset.fdControl);
        expect(ids.sort()).toEqual(widgetSpecs.filter(spec => spec.kinds.some(item => item === kind || item === 'library' || item === 'playlist'))
            .map(spec => 'widget-' + spec.id).sort());
        expect(settings).toEqual({});
    }
});

it('retains the same directory buttons during filtering and distinguishes explicit default values from inheritance', () => {
    const f = open('book', {all:{'quick-note.excerpt':'120'}});
    const opener = f.lookup('widget-quick-note');
    f.search('quick note');
    expect(f.lookup('widget-quick-note')).toBe(opener);
    f.click('widget-quick-note');
    const selected = () => (f.lookup('quick-note.excerpt') as HTMLSelectElement).value;
    expect(selected()).toBe('');
    expect(f.editor.textContent).toContain('120 characters · All supported types');
    f.select('quick-note.excerpt','all');
    expect(selected()).toBe('all');
    expect(f.settings.book).toEqual({'quick-note.excerpt':'all'});
    f.select('quick-note.excerpt','');
    expect(f.settings).toEqual({all:{'quick-note.excerpt':'120'}});
    expect(f.editor.textContent).toContain('120 characters · All supported types');
});

it.each(['movie','book','game','tv-show','tv-season','tv-episode'] as const)('can edit and reset each registered widget in its first eligible scope via %s', kind => {
    const f = open(kind);
    for (const spec of widgetSpecs) {
        const scope = spec.kinds[0];
        if (scope !== kind && !(kind === 'movie' && (scope === 'library' || scope === 'playlist'))) continue;
        f.search(spec.id);
        f.click('widget-' + spec.id);
        expect(f.sample.textContent).toContain(spec.label);
        for (const option of spec.options) {
            const key = spec.id + '.' + option.id;
            const value = typeof option.default === 'boolean' ? !option.default
                : Object.keys(option.choices!).find(choice => choice !== option.default)!;
            if (typeof value === 'boolean') f.click(key);
            else f.select(key,value);
            expect(f.settings[scope]?.[key],key).toBe(value);
        }
        f.editor.querySelector<HTMLButtonElement>('.mc-box .fd-btn--secondary')!.click();
        f.confirm();
        expect(f.settings).toEqual({});
    }
});

function example(selected: string, kind: TitleKind, settings: WidgetSettings = {}) {
    const parent = document.createElement('div');
    const standalone = paintWidgetSample(parent,kind,settings,{selected,example:'long'},'Saved');
    for (const row of parent.querySelectorAll('.mc-between')) row.remove();
    return {standalone,parent,lines:[...parent.querySelectorAll('p')].map(p => p.textContent)};
}

it('changes the actual example or image size for each option without relying on its value readout', () => {
    for (const spec of widgetSpecs) {
        const scope = spec.kinds[0];
        const kind = scope === 'library' || scope === 'playlist' ? 'movie' : scope;
        const original = example(spec.id,kind);
        expect(original.standalone,spec.id).toBe(scope === 'library' || scope === 'playlist' || spec.id.startsWith('hub-'));
        expect(original.parent.querySelector('a,img,button,select,input'),spec.id).toBeNull();
        for (const option of spec.options) {
            const key = spec.id + '.' + option.id, settings: WidgetSettings = {};
            const other = typeof option.default === 'boolean' ? !option.default
                : Object.keys(option.choices!).find(value => value !== option.default)!;
            setWidgetPreference(settings,scope,key,other);
            expect(example(spec.id,kind,settings).parent.innerHTML,key).not.toBe(original.parent.innerHTML);
        }
    }
});

it('moves the named action to More, removes cover art and respects a custom queue label', () => {
    const f = open('movie',{}, {selected:'header-actions'});
    f.click('header-actions.primary');
    f.click('header-actions.reverse');
    expect([...f.sample.querySelectorAll('p')].map(p => p.textContent)).toEqual(['Playlist · Note','More › Log watch…']);
    f.click('widget-header');
    expect(f.sample.querySelector('.mc-widget-cover')).toBeTruthy();
    f.click('header.cover');
    expect(f.sample.querySelector('.mc-widget-cover')).toBeNull();
    expect(example('title-badges','movie').lines[0]).toContain('Saved');
});

it('shows real activities, dates and grade placement and honours reversed history', () => {
    expect(example('history','movie').lines).toEqual(['Dec 12 · Rewatched','Dec 1 · Watched · A−']);
    expect(example('history','movie',{movie:{'history.grade':false,'history.reverse':true}}).lines)
        .toEqual(['Dec 1 · Watched','Dec 12 · Rewatched']);
    expect(example('reading-log','book',{book:{'reading-log.progress':true}}).lines)
        .toEqual(['Dec 12 · Finished reading · A−','Dec 5 · Read to page 82','Dec 1 · Started']);
    expect(example('history','tv-episode').lines).toEqual(['Dec 12 · S01E02 · A−']);
});

it('uses cast roles for screens and other games for a studio and separates shared views from a title', () => {
    const credits = example('credits','movie',{movie:{'credits.names':'3'}}).lines;
    expect(credits[0]).toBe('Ari Bell (Captain) · Jo Tan (Passenger) · Ian Cole (Pilot)');
    const games = example('game-credits','game',{game:{'game-credits.limit':'3'}}).lines;
    expect(games[0]).toContain('Harbour Studio · Developer');
    expect(games[1]).toBe('Windward · High Tide · Hollow Bay');
    expect(example('library-year-calendar','book').lines.join(' ')).toContain('Bases view take priority');
    expect(example('library-posters','book').parent.textContent).not.toContain('Paper Boats');
    expect(example('collection-search','book').lines[0]).toContain('on this device take priority');
});

it('limits saved search grades to Posters across layout and status changes', () => {
    const f = open('movie',{}, {selected:'saved-search'});
    const result = () => [...f.sample.querySelectorAll('p')].find(p => p.textContent?.includes('The Last Ferry'))!.textContent!;
    expect(result()).toContain('A−');
    f.select('saved-search.layout','list');
    expect(result()).not.toContain('A−');
    expect(result()).toContain('Queue');
    f.click('saved-search.status');
    expect(result()).not.toContain('Queue');
    expect(result()).not.toContain('A−');
    f.click('saved-search.grade');
    expect(result()).not.toContain('A−');
    f.click('saved-search.grade');
    f.select('saved-search.layout','auto');
    expect(result()).toContain('A−');
    expect(result()).not.toContain('Queue');
    f.click('saved-search.grade');
    f.click('saved-search.status');
    expect(result()).not.toContain('A−');
    expect(result()).toContain('Queue');
    expect(f.lookup('saved-search.grade')?.getAttribute('aria-label')).toContain('Show grade on posters');
    expect(f.editor.textContent).toContain('Applies to Posters. List rows omit grades.');
    expect(f.sample.textContent).toContain('Options in the embed take priority.');
});

it('identifies Collection Search as the graded result independently of status', () => {
    const f = open('movie',{}, {selected:'search-results'});
    const result = () => [...f.sample.querySelectorAll('p')].map(p => p.textContent).join(' ');
    expect(result()).toContain('Collection Search');
    expect(result()).toContain('A−');
    expect(f.lookup('search-results.grade')?.getAttribute('aria-label')).toContain('Show grade in Collection Search');
    f.click('search-results.status');
    expect(result()).not.toContain('Queue');
    expect(result()).toContain('A−');
    f.click('search-results.grade');
    f.click('search-results.status');
    expect(result()).toContain('Queue');
    expect(result()).not.toContain('A−');
});

it('keeps dormant episode history overrides out of Changed only and the episode reset', () => {
    const dormant = {'history.reverse':true,'history.rows':'3'};
    const f = open('tv-episode',{'tv-episode':{...dormant}},{selected:'history'});
    expect(f.lookup('history.reverse')).toBeNull();
    expect(f.lookup('history.rows')).toBeNull();
    expect(f.lookup('history.grade')?.getAttribute('aria-label')).toContain('Show grade');
    expect(f.sample.querySelectorAll('p')).toHaveLength(1);
    expect(f.sample.querySelectorAll('.mc-between')).toHaveLength(1);
    expect(f.editor.querySelector('.mc-box .fd-btn--secondary')).toBeNull();
    f.click('widget-changed');
    expect(f.lookup('widget-history')).toBeNull();
    f.click('widget-changed');
    f.click('widget-history');
    f.click('history.grade');
    f.editor.querySelector<HTMLButtonElement>('.mc-box .fd-btn--secondary')!.click();
    f.confirm();
    expect(f.settings).toEqual({'tv-episode':dormant});
});

it('labels the widget example separately from the selected note and retains its scope and search', () => {
    const f = open('tv-episode',{}, {selected:'history',query:'History',example:'short'});
    const heading = () => f.sample.querySelector('.mc-widget-sample > h3')?.textContent;
    expect(heading()).toBe('Widget example · History · TV episodes');
    expect(f.sample.querySelector('p')?.textContent).toBe('Dec 12 · S01E02 · A−');
    f.select('widget-scope','all');
    expect(heading()).toBe('Widget example · History · All supported types');
    expect(f.sample.querySelectorAll('h3')).toHaveLength(1);
    expect(f.state.query).toBe('History');
    expect(f.state.example).toBe('short');
    expect(f.settings).toEqual({});
});

it('finds shared history changes and shows multiple rows when opened from an episode', () => {
    const f = open('tv-episode',{all:{'history.reverse':true}},{selected:'history',changedOnly:true});
    expect(f.lookup('widget-history')).toBeTruthy();
    expect(f.lookup('history.reverse')).toBeNull();
    f.search('history reverse');
    expect(f.lookup('widget-history')?.textContent).toContain('All supported types');
    f.select('widget-scope','all');
    expect(f.editor.textContent).toContain('Order and row count apply to movies, TV shows and seasons.');
    expect(f.sample.querySelector('p')?.textContent).toContain('S01E01');
    expect(f.sample.querySelectorAll('p')).toHaveLength(2);
    f.select('history.rows','3');
    f.select('widget-scope','tv-episode');
    expect(f.lookup('history.rows')).toBeNull();
    expect(f.sample.querySelectorAll('p')).toHaveLength(1);
    f.select('widget-scope','all');
    f.editor.querySelector<HTMLButtonElement>('.mc-box .fd-btn--secondary')!.click();
    f.confirm();
    expect(f.settings).toEqual({});
    expect(f.lookup('widget-history')).toBeNull();
});
