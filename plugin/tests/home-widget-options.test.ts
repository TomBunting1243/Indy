import {afterEach, expect, it, vi} from 'vitest';
import type {TFile, BasesView} from 'obsidian';
import {readFileSync} from 'node:fs';
import * as catchup from '../src/book-catchup-sheet';
import {createYearView} from '../src/year-views';
import {Component, createMockApp, installObsidianDom} from './obsidian-mock';
import {mountDashboardView, type DashboardDeps} from '../src/dashboard-views';
import {MEDIA} from '../src/dashboard-media';
import {renderHub} from '../src/dashboard-hub';
import {renderHome, type HomeDeps} from '../src/home-view';
import type {HomeRows} from '../src/home-model';
import {bindMediaCustomization, defaultCustomizationDraft, refreshMediaCustomization, storedMediaCustomization} from '../src/media-customization';
import {DEFAULT_SETTINGS} from '../src/settings';
import {setWidgetPreference, type WidgetScope, type WidgetValue} from '../src/widget-settings';

installObsidianDom();
Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable:true, value(this:HTMLElement, text:string) {this.append(text);}});
Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {configurable:true, value:vi.fn()});
const scopes: Component[] = [];
afterEach(() => {
    for (const scope of scopes.splice(0)) scope.unload();
    document.body.replaceChildren();
});

function fixture() {
    const mock = createMockApp(), {app, addFile} = mock, scope = new Component();
    scope.load();
    scopes.push(scope);
    const settings = structuredClone(DEFAULT_SETTINGS), draft = defaultCustomizationDraft();
    scope.register(bindMediaCustomization(app, () => settings));
    const storage = new Map<string, unknown>();
    Object.assign(app, {saveLocalStorage:(key:string, value:unknown) => storage.set(key, value), loadLocalStorage:(key:string) => storage.get(key)});
    const apply = (options: Record<string,WidgetValue | undefined>, kind: WidgetScope = 'library') => {
        for (const [key, value] of Object.entries(options)) setWidgetPreference(draft.options, kind, key, value);
        settings.mediaCustomization = storedMediaCustomization(draft);
        refreshMediaCustomization(app);
    };
    const rows: HomeRows = {movie:[], tv:[], book:[], game:[]};
    const file = (path:string) => addFile(path, '') as unknown as TFile;
    function add(kind:keyof HomeRows, title:string, status:string, extra = {}) {
        const row = {file:file(title+'.md'), title, year:'2025', status,
            frontmatter:{Type:kind, Title:title, Status:status, 'Date Added':'2025-12-10', ...extra}};
        rows[kind].push(row);
        return row;
    }
    const deps = {
        app, api:{pages:{sourceOf:(target:TFile) => target, isPreview:() => false}, props:{frontmatter:() => ({})}, images:{display:() => ''}},
        index:{ready:Promise.resolve(), rows:(kind:keyof HomeRows) => rows[kind], on:() => () => {}},
    } as unknown as DashboardDeps;
    const mount = async (path:string, view:string, args = {}) => {
        const root = document.body.createDiv();
        await mountDashboardView(root, file(path), view, args, scope as never, deps);
        return root;
    };
    return {...mock, scope, apply, draft, rows, add, mount, file, deps};
}

const section = (root:HTMLElement, title:string) => [...root.querySelectorAll<HTMLElement>('.lhm-section')].find(el => el.querySelector('.lhm-title')?.textContent === title)!;

it('retains local Home choices, poster labels, reading position and access to all pages', async () => {
    const f = fixture();
    for (let i = 0; i < 19; i++) f.add('book','Novel '+i,'Queue');
    const root = await f.mount('Library/Library.md', 'library-home');
    const recent = () => section(root, 'Recently added');
    const visible = () => recent().querySelectorAll('.fp-flow-item:not([hidden])').length;
    const more = () => recent().querySelector<HTMLButtonElement>('.lhm-shelf-page button')!;
    const count = () => root.querySelectorAll<HTMLButtonElement>('.lhm-view button')[1];
    const first = () => recent().querySelector<HTMLElement>('.fp-flow-item')!;
    expect(visible()).toBe(16);
    expect(more().textContent).toBe('Show 3 more');
    count().click();
    count().focus();
    f.apply({'home.add':false, 'home.log':false, 'home.first':'book', 'home.total':false, 'recently-added.limit':'4'});
    expect(root.querySelector('.lhm-tile')?.getAttribute('href')).toBe(MEDIA.book.hubNote);
    expect(root.querySelector('.lhm-log, .mod-cta, .lhm-hub .fp-identity')).toBeNull();
    expect(count().getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(count());
    expect(visible()).toBe(4);
    expect(more().textContent).toBe('Show 4 more');
    more().click();
    expect(visible()).toBe(8);
    const poster = first();
    f.draft.profiles.book.labels.Queue = 'Reading list';
    f.apply({'annual.collections':false});
    expect(first()).toBe(poster);
    expect(first().querySelector('.library-cover-word')?.textContent).toBe('Reading list');
    poster.focus();
    poster.parentElement!.scrollLeft = 71;
    f.apply({'recently-added.date':false});
    expect(visible()).toBe(8);
    expect(document.activeElement).toBe(first());
    expect(first().parentElement!.scrollLeft).toBe(71);
    expect(first().querySelector('.fp-season-meta')?.textContent).toBe('Book');
    more().click();
    expect(visible()).toBe(12);
    f.apply({'recently-added.limit':undefined, 'home.add':undefined});
    expect(visible()).toBe(16);
    expect(root.querySelector('.mod-cta')).not.toBeNull();
    f.scope.unload();
    f.apply({'recently-added.limit':'4'});
    expect(visible()).toBe(16);
    expect(f.writes).toEqual([]);
});

it('narrows episode notices and dated releases together without hiding partial index warnings or actions', () => {
    const f = fixture(), root = document.body.createDiv(), file = f.file('Library/Library.md');
    const shows = Array.from({length:6}, (_,i) => f.add('tv','Series '+i,'Queue'));
    f.add('movie', 'Opening night', 'Queue', {'Release Date':'2025-12-17'});
    f.add('movie', 'Later release', 'Queue', {'Release Date':'2025-12-18'});
    for (let i = 0; i < 7; i++) f.add('book', 'Book '+i, 'Queue', {'Date Last Read':'2025-12-08'});
    const startReading = vi.fn(async () => {});
    const deps: HomeDeps = {app:f.app, rows:() => f.rows, cover:() => '', now:() => new Date(2025,11,10), heldUntil:() => '',
        isMediaPending:kind => kind === 'game', runCommand:vi.fn(), startReading,
        tvAiring:{checkedDays:() => 5, fresh:() => shows.map(row => ({row,news:{kind:'episodes', n:1},date:'2025-12-08'})),
            upcoming:() => [{row:shows[0], ref:{s:1,e:2,date:'2025-12-18'}}]} as unknown as HomeDeps['tvAiring']};
    renderHome(root,file,deps);
    expect(section(root,'Coming up').querySelectorAll('.lhm-row')).toHaveLength(3);
    expect(section(root,'New episodes').querySelectorAll('.lhm-row:not(.is-hidden)')).toHaveLength(5);
    expect(section(root,'Highlighted lately').querySelectorAll('.lhm-row-action')).toHaveLength(5);
    f.apply({'home.total':false, 'new-episodes.limit':'3','new-episodes.date':false,'highlighted-lately.limit':'3',
        'highlighted-lately.date':false,'coming-up.days':'7','continue.movies':false});
    f.scope.register(renderHome(root,file,deps));
    expect(root.querySelector('.lhm-hub .fp-identity')?.textContent).toContain('Loading');
    expect(section(root,'Coming up').querySelectorAll('.lhm-row')).toHaveLength(1);
    expect(section(root,'Coming up').textContent).toContain('Opening night');
    const episodes = section(root,'New episodes');
    expect(episodes.querySelectorAll('.lhm-row:not(.is-hidden)')).toHaveLength(3);
    expect(episodes.textContent).not.toContain('Latest aired');
    episodes.querySelector<HTMLButtonElement>('.library-see-all')!.click();
    expect(episodes.querySelectorAll('.lhm-row:not(.is-hidden)')).toHaveLength(6);
    const highlighted = () => section(root,'Highlighted lately');
    const actions = () => highlighted().querySelectorAll<HTMLButtonElement>('.lhm-row-action:not([hidden]) button');
    expect(actions()).toHaveLength(3);
    expect(highlighted().querySelector('.lhm-count')?.textContent).toBe('7');
    expect(highlighted().querySelector('.lhm-row-meta')).toBeNull();
    const more = highlighted().querySelector<HTMLButtonElement>('.library-see-all')!;
    expect(more.textContent).toBe('Show more');
    more.click();
    expect(actions()).toHaveLength(5);
    expect(startReading).not.toHaveBeenCalled();
    highlighted().querySelector<HTMLAnchorElement>('a[href="Book 4.md"]')!.click();
    expect(f.opened.at(-1)?.file).toBe(f.rows.book[4].file);
    const last = actions()[4];
    last.click();
    expect(startReading).toHaveBeenCalledExactlyOnceWith(f.rows.book[4]);
    more.click();
    expect(more.textContent).toBe('Show more');
    expect(actions()).toHaveLength(3);
    more.click();
    expect(last.closest('.lhm-row-action')?.classList.contains('is-hidden')).toBe(true);
    f.apply({'highlighted-lately.limit':undefined});
    f.scope.register(renderHome(root,file,deps));
    expect(actions()).toHaveLength(5);
    expect(highlighted().querySelector('.library-see-all')).toBeNull();
    expect(startReading).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.lhm-continue a[href="Opening night.md"]')).toBeNull();
    expect(f.writes).toEqual([]);
});

it('keeps each collection block scoped and restores inherited settings without touching canonical navigation', async () => {
    const f = fixture();
    for (let i = 0; i < 18; i++) f.add('book', 'Novel '+i, 'Reading', {Pages:100, 'Current Page':51, Author:'Writer', 'Last Engaged':new Date().toISOString()});
    const counts = await f.mount('Books.md','media-hub',{medium:'book',section:'counts'});
    const shelf = await f.mount('Reading.md','media-hub',{medium:'book',section:'now',shelf:'active'});
    const segment = () => counts.querySelector<HTMLButtonElement>('.fp-hub-segment:not(.is-zero, .is-quiet)')!;
    const original = segment();
    expect(counts.querySelector('.is-zero')).not.toBeNull();
    expect(shelf.querySelectorAll('.fp-flow-item')).toHaveLength(16);
    expect(shelf.querySelector('.fp-cover-bar')).not.toBeNull();
    f.apply({'hub-shelf.limit':'4','hub-shelf.details':false,'hub-progress.bar':false}, 'all');
    expect(segment()).toBe(original);
    expect(shelf.querySelectorAll('.fp-flow-item:not([hidden])')).toHaveLength(4);
    expect(shelf.querySelector('.fp-cover-bar, .fp-season-meta')).toBeNull();
    expect(shelf.querySelector('.fp-card-sub')?.textContent).toBe('16 of 18');
    const more = shelf.querySelector<HTMLButtonElement>('.library-see-all')!;
    expect(more.textContent).toBe('Show 16');
    more.click();
    segment().focus();
    f.draft.profiles.book.labels.Reading = 'On my desk';
    f.apply({'hub-counts.empty':false}, 'book');
    expect(counts.querySelector('.is-zero')).toBeNull();
    expect(counts.querySelector('.is-quiet')).not.toBeNull();
    expect(document.activeElement).toBe(segment());
    expect(segment().textContent).toContain('On my desk');
    expect(shelf.querySelector('.fp-card-title')?.textContent).toBe('On my desk');
    expect(shelf.querySelectorAll('.fp-flow-item:not([hidden])')).toHaveLength(16);
    f.apply({'hub-shelf.limit':'8','hub-progress.bar':true}, 'book');
    shelf.querySelector<HTMLButtonElement>('.library-see-all')!.click();
    expect(shelf.querySelectorAll('.fp-flow-item:not([hidden])')).toHaveLength(8);
    expect(shelf.querySelector('.fp-cover-bar')).not.toBeNull();
    f.apply({'hub-shelf.limit':undefined},'book');
    expect(shelf.querySelectorAll('.fp-flow-item:not([hidden])')).toHaveLength(4);
    expect(f.writes).toEqual([]);
});

it('keeps waiting actions available and the denominator unchanged when hiding empty game lengths', () => {
    const f = fixture(), root = document.body.createDiv(), open = vi.fn();
    f.add('game','Short game','Backlog',{'HLTB Main':3});
    f.add('game','Unknown','Backlog');
    f.apply({'hub-overview.total':false,'hub-lengths.empty':false,'hub-waiting.limit':'1'},'game');
    renderHub(root, f.file('Games.md'), MEDIA.game, {app:f.app, rows:f.rows.game, cover:() => '', isPreview:() => false,
        runCommand:vi.fn(), openLens:vi.fn(), attention:[{text:'One',open},{text:'Two',open}]});
    expect(root.querySelector('.fp-identity')).toBeNull();
    expect(root.querySelector('.fp-hub-length-total')?.textContent).toBe('1 of 2');
    // A three-hour title qualifies for the existing <=5, <=15 and <=40 searches.
    expect(root.querySelectorAll('.fp-hub-lengths .fp-hub-segment')).toHaveLength(3);
    expect(root.querySelector('.fp-hub-lengths .is-zero')).toBeNull();
    const reasons = root.querySelectorAll<HTMLButtonElement>('.library-attention-row');
    expect(reasons[1].hidden).toBe(true);
    root.querySelector<HTMLButtonElement>('.library-attention .library-see-all')!.click();
    expect(reasons[1].hidden).toBe(false);
    expect(open).not.toHaveBeenCalled();
    reasons[1].click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(f.writes).toEqual([]);
});

it('hides annual extras independently of year navigation', async () => {
    const f = fixture(), movie = 'Library/Movies';
    Object.assign(f.raw,{plugins:{plugins:{'jack-library':{readMediaFolderRevision:() => ({selection:{version:1,paths:{movie}},revision:1})}}}});
    Object.assign(f.raw.vault,{getFolderByPath:(path:string) => path === movie ? {path} : null});
    const path = movie+'/Playlists/2099 Movies.md';
    Object.assign(f.raw.metadataCache,{getFileCache:(file:TFile) => file.path === path ? {frontmatter:{Type:'Playlist','Playlist Kind':'Annual','Media Type':'Movie',Year:2099}} : null});
    f.add('movie','Upcoming','Queue',{Year:2099,'Release Date':'2099-12-01'});
    const root = await f.mount(path, 'library-year', {medium:'movie'});
    expect(root.querySelector('.fp-identity')?.textContent).toContain('1 upcoming');
    expect(root.querySelector('.library-year-segmented')).not.toBeNull();
    f.apply({'annual.collections':false,'annual.upcoming':false});
    expect(root.querySelector('.fp-identity')?.textContent).toBe('0 seen');
    expect(root.querySelector('.library-year-segmented')).toBeNull();
    expect(root.querySelector('.library-year-current')?.textContent).toBe('2099');
    expect(root.querySelectorAll('.library-year-years button')).toHaveLength(2);
    expect(f.writes).toEqual([]);
});

it('reorders and pares back the recap without changing scores, reading source reviews or removing a saved line', async () => {
    const f = fixture(), path = 'Library/Your 2025.md';
    const fm = {'Favourite Line':'A saved line.'};
    Object.assign(f.raw.metadataCache, {getFileCache:(file:TFile) => ({frontmatter:file.path === path ? fm : f.rows.movie.find(row => row.file === file)?.frontmatter})});
    const read = vi.spyOn(f.raw.vault, 'cachedRead');
    f.add('movie','Winner','Completed',{Year:2025, 'Year Rank':1,Rating:'A','Date Completed':'2025-03-12'});
    f.add('movie','Runner-up','Completed',{Year:2025, 'Year Rank':2,Rating:'B','Date Completed':'2025-03-20'});
    const root = await f.mount(path,'library-wrap',{year:2025});
    const first = () => root.querySelector('.lhm-title')?.textContent;
    expect(first()).toBe('Your number ones');
    expect(root.querySelector('.library-wrap-one-meta')).not.toBeNull();
    expect(root.querySelector('.lhm-flow')).not.toBeNull();
    expect(root.querySelectorAll('.lhm-row-trailing')).toHaveLength(2);
    expect(root.querySelector('blockquote')?.textContent).toBe(fm['Favourite Line']);
    f.apply({'recap.order':'month', 'recap-winners.medium':false,'busiest-month.titles':false,'recap-first-last.grade':false,'recap-quotation.show':false});
    expect(first()).toBe('March was your busiest month');
    expect(root.querySelector('.library-wrap-one-title')?.textContent).toBe('Winner');
    expect(root.querySelector('.library-wrap-one-meta, .lhm-flow, .lhm-row-trailing, .library-wrap-line')).toBeNull();
    expect(root.querySelectorAll('.lhm-column')).toHaveLength(12);
    f.apply({'recap.featured':false,'recap-quotation.show':undefined});
    expect(root.querySelector('.library-wrap-ones')).toBeNull();
    expect(root.querySelector('blockquote')?.textContent).toBe('A saved line.');
    expect(read).not.toHaveBeenCalled();
    expect(f.writes).toEqual([]);
});

it('preserves the picked month and the followed playlist destination when detail preferences change', () => {
    const f = fixture(), root = document.body.createDiv(), file = f.file('Library/Library.md');
    const next = f.add('movie','Next title','Queue'), playlist = f.file('Winter series.md');
    Object.assign(f.raw.metadataCache, {getFileCache:(file:TFile) => file === next.file ? {frontmatter:next.frontmatter} : null});
    for (let i = 0; i < 6; i++) {
        f.add('movie','Finished '+i,'Completed',{'Date Completed':'2025-12-10', Runtime:120, Rating:'A'});
        f.add('book','Past '+i,'Completed',{'Date Completed':'2024-12-11', Rating:'B'});
        f.add('book','Reading '+i,'Reading',{Pages:100, 'Current Page':10});
    }
    const deps: HomeDeps = {app:f.app, rows:() => f.rows, cover:() => '', now:() => new Date(2025,11,15), heldUntil:() => '',
        runCommand:vi.fn(), followed:() => [{file:playlist, title:'Winter series', entries:[], done:1, total:3, next:next.file, minutesLeft:125, verb:'watched'}]};
    const link = () => root.querySelector<HTMLAnchorElement>('.lhm-continue a[href="Winter series.md"]')!;
    renderHome(root,file,deps);
    expect(link().textContent).toContain('Next: Next title');
    expect(link().querySelector('.fp-cover-bar')).not.toBeNull();
    expect(root.querySelector('.lhm-key')).not.toBeNull();
    expect(root.querySelector('.lhm-stats')?.textContent).toContain('Hours of film');
    root.querySelector<HTMLButtonElement>('.lhm-column.is-current')!.click();
    f.apply({'continue.progress':false,'continue.limit':'4','continue.movies':false,'followed-playlists.next':false,'followed-playlists.progress':false,
        'this-year.hours':false, 'this-year.compare':false,'last-twelve-months.legend':false, 'past-years.limit':'4',
        'recently-finished.limit':'4', 'recently-finished.grade':false});
    f.scope.register(renderHome(root,file,deps));
    expect(root.querySelector('.lhm-key, .lhm-stat-compare')).toBeNull();
    expect(root.querySelector('.lhm-stats')?.textContent).not.toContain('Hours of film');
    expect(root.querySelector('.lhm-column.is-current')?.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelectorAll('.lhm-lists .lhm-row')).toHaveLength(6);
    expect(root.querySelector('.lhm-row-trailing')).toBeNull();
    root.querySelector<HTMLButtonElement>('.lhm-review-head button:last-child')!.click();
    const finished = section(root,'Recently finished');
    expect(finished.querySelectorAll('.lhm-row:not([hidden])')).toHaveLength(4);
    const showRecent = finished.querySelector<HTMLButtonElement>('.library-see-all')!;
    expect(showRecent.textContent).toBe('Show more');
    showRecent.click();
    expect(finished.querySelectorAll('.lhm-row:not([hidden])')).toHaveLength(8);
    root.querySelector<HTMLButtonElement>('.lhm-column.is-current')!.click();
    expect(finished.querySelector('.library-see-all')).toBeNull();
    expect(finished.querySelectorAll('.lhm-row:not([hidden])')).toHaveLength(6);
    const past = section(root,'December in past years');
    expect(past.querySelectorAll('.fp-flow-item')).toHaveLength(4);
    past.querySelector<HTMLButtonElement>('.library-see-all')!.click();
    expect(past.querySelectorAll('.fp-flow-item')).toHaveLength(6);
    expect(root.querySelectorAll('.lhm-continue .fp-flow-item')).toHaveLength(4);
    root.querySelector<HTMLButtonElement>('.lhm-continue .lhm-shelf-page button')!.click();
    expect(root.querySelectorAll('.lhm-continue .fp-flow-item')).toHaveLength(7);
    expect(root.querySelector('.lhm-continue .fp-cover-bar')).toBeNull();
    expect(link().textContent).toContain('1 of 3');
    expect(link().textContent).not.toContain('Next:');
    link().click();
    expect(f.opened.at(-1)?.file).toBe(playlist);
    expect(f.writes).toEqual([]);
});

it.each([1,4])('keeps Start reading focus on the same Book at index %i through an age preference change', async index => {
    const f = fixture(), date = new Date(Date.now()-86400000).toISOString().slice(0,10);
    const books = Array.from({length:5}, (_,i) => f.add('book','Book '+i,'Queue',{'Date Last Read':date}));
    const start = vi.spyOn(catchup,'startReading').mockResolvedValue(undefined);
    try {
        f.apply({'highlighted-lately.limit':'3'});
        const root = await f.mount('Library/Library.md','library-home');
        const action = () => root.querySelectorAll<HTMLButtonElement>('.lhm-row-action button')[index];
        if (index === 4) section(root,'Highlighted lately').querySelector<HTMLButtonElement>('.library-see-all')!.click();
        action().focus();
        f.apply({'highlighted-lately.date':false});
        expect(document.activeElement).toBe(action());
        expect(action().closest('[hidden]')).toBeNull();
        expect(start).not.toHaveBeenCalled();
        (document.activeElement as HTMLButtonElement).click();
        expect(start).toHaveBeenCalledExactlyOnceWith(f.app, books[index]);
        expect(f.writes).toEqual([]);
    } finally {start.mockRestore();}
});

it('retains the right card More button when two titles have the same display name', async () => {
    const f = fixture(), quickSheet = vi.fn();
    f.deps.quickSheet = quickSheet;
    for (const path of ['One','Two']) f.add('book',path,'Reading',{Author:'Writer'}).title = 'Same name';
    const root = await f.mount('Books.md','media-hub',{medium:'book',section:'now',shelf:'active'});
    const more = () => root.querySelectorAll<HTMLButtonElement>('.library-card-more')[1];
    const path = more().dataset.libraryFocusKey;
    more().focus();
    f.apply({'hub-shelf.details':false},'book');
    expect(document.activeElement).toBe(more());
    expect(quickSheet).not.toHaveBeenCalled();
    (document.activeElement as HTMLButtonElement).click();
    expect(quickSheet.mock.calls[0][0].path).toBe(path);
});

it('does not take focus from a blurred document, an intervening control or a missing row', async () => {
    const f = fixture(), outside = document.body.createEl('input');
    const date = new Date(Date.now()-86400000).toISOString().slice(0,10);
    for (const title of ['Alpha','Beta']) f.add('book',title,'Queue',{'Date Last Read':date});
    const root = await f.mount('Library/Library.md','library-home');
    const second = () => root.querySelectorAll<HTMLButtonElement>('.lhm-row-action button')[1];
    second().focus();
    const hasFocus = vi.spyOn(document,'hasFocus').mockReturnValue(false);
    try {
        f.apply({'highlighted-lately.date':false});
        expect(root.contains(document.activeElement)).toBe(false);
    } finally {hasFocus.mockRestore();}
    second().focus();
    const rows = vi.spyOn(f.deps.index,'rows').mockImplementationOnce(kind => {outside.focus(); return f.rows[kind];});
    try {
        f.apply({'highlighted-lately.date':true});
        expect(document.activeElement).toBe(outside);
    } finally {rows.mockRestore();}
    second().focus();
    f.rows.book.pop();
    f.apply({'highlighted-lately.date':false});
    expect(root.contains(document.activeElement)).toBe(false);
});

it('hides unranked chips with the production flex styles until expanded', () => {
    const f = fixture(), root = document.body.createDiv(), style = document.head.createEl('style');
    style.textContent = readFileSync('src/year.css','utf8');
    const row = f.add('movie','Unranked','Completed',{Year:2025});
    f.apply({'library-year-ranking.unranked':false});
    const view = {data:{data:[row]}} as unknown as BasesView;
    const editMany = vi.fn();
    const ranking = createYearView('ranking',view,root,{app:f.app,today:()=>'2025-12-01',images:{display:()=>'',local:()=>null},editMany});
    try {
        Object.assign(f.raw.metadataCache,{getFileCache:() => ({frontmatter:row.frontmatter})});
        ranking.update();
        const chips = root.querySelector<HTMLElement>('.library-year-chips')!;
        const button = root.querySelector<HTMLButtonElement>('.library-year-tray button')!;
        // Some test hosts already enforce hidden in their user-agent styles.
        // The author stylesheet must counter its own flex declaration too.
        const rule = [...style.sheet!.cssRules].find(rule => rule instanceof CSSStyleRule && rule.selectorText === '.library-year-chips[hidden]') as CSSStyleRule | undefined;
        expect(rule?.style.display).toBe('none');
        expect(chips.hidden).toBe(true);
        expect(getComputedStyle(chips).display).toBe('none');
        button.click();
        expect(getComputedStyle(chips).display).toBe('flex');
        button.click();
        expect(getComputedStyle(chips).display).toBe('none');
        expect(editMany).not.toHaveBeenCalled();
    } finally {ranking.unload(); style.remove();}
});

it('keeps a pending Start reading attached to its Book through redraw, failure and retry', async () => {
    const f = fixture(), date = new Date(Date.now()-86400000).toISOString().slice(0,10);
    f.add('book','Alpha','Queue',{'Date Last Read':date});
    const book = f.add('book','Beta','Queue',{'Date Last Read':date});
    let reject!: (error:Error) => void;
    const deferred = new Promise<void>((_,fail) => {reject = fail;});
    const start = vi.spyOn(catchup,'startReading').mockReturnValueOnce(deferred).mockResolvedValue(undefined);
    try {
        const root = await f.mount('Library/Library.md','library-home');
        const adjacent = await f.mount('Other.md','library-home');
        const button = (title:string, pane:HTMLElement = root) => pane.querySelector('a[href="'+title+'.md"].lhm-row')!.closest('.lhm-row-action')!.querySelector('button')!;
        const original = button('Beta');
        original.click();
        expect(original.disabled).toBe(true);
        expect(button('Beta', adjacent).disabled).toBe(true);
        f.apply({'highlighted-lately.date':false});
        expect(button('Beta')).not.toBe(original);
        expect(button('Beta').disabled).toBe(true);
        expect(button('Beta').closest('.is-hidden')).not.toBeNull();
        expect(button('Alpha').disabled).toBe(false);
        button('Beta', adjacent).click();
        button('Beta').click();
        expect(start).toHaveBeenCalledExactlyOnceWith(f.app,book);
        reject(new Error('fixture refusal'));
        await deferred.catch(() => {});
        expect(button('Beta').disabled).toBe(false);
        expect(button('Beta', adjacent).disabled).toBe(false);
        expect(button('Beta').closest('.is-hidden')).toBeNull();
        original.click();
        expect(start).toHaveBeenCalledTimes(1);
        button('Beta').click();
        await Promise.resolve();
        expect(start).toHaveBeenCalledTimes(2);
        expect(start).toHaveBeenLastCalledWith(f.app,book);
        expect(button('Beta').closest('.is-hidden')).not.toBeNull();
        expect(button('Beta', adjacent).closest('.is-hidden')).not.toBeNull();
        f.addFile('Alpha.md','A different note');
        button('Alpha').click();
        expect(start).toHaveBeenCalledTimes(2);
        expect(f.writes).toEqual([]);
    } finally {start.mockRestore();}
});
