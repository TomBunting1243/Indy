import * as curation from '../src/connection-curation';
import {EditorState,type TransactionSpec} from '@codemirror/state';
import {EditorView,type WidgetType} from '@codemirror/view';
import {MarkdownRenderer,editorInfoField,editorLivePreviewField,type MarkdownFileInfo} from 'obsidian';
import {liveWidgets,refreshLiveEditor,type LiveWidgetDeps} from '../src/live-widgets';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Component, type TFile} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {bindWidgetSettings, setWidgetPreference, type WidgetSettings} from '../src/widget-settings';
import {mountMoreLikeThis, type MoreLikeDeps} from '../src/more-like-this-view';
import {ModuleLoader, startChunks} from '../src/module-loader';
import {mountTitleWikipedia} from '../src/title-wikipedia-row';
import {HiddenStore} from '../src/hidden-store';
import {PINNED, HIDDEN} from '../src/connections-core';
import {renderConnections} from '../src/connections-view';
import {mountChartCard} from '../src/chart-card';
import {boxOfficeModel} from '../src/widget-models';

const cleanup: Array<() => void> = [];
beforeEach(() => {
    installObsidianDom();
    Object.defineProperty(HTMLElement.prototype, 'appendText', {value: HTMLElement.prototype.append, configurable: true});
    cleanup.push(() => {Reflect.deleteProperty(HTMLElement.prototype, 'appendText');});
});
afterEach(() => {
    cleanup.splice(0).forEach(fn => fn());
    vi.unstubAllGlobals();
    document.body.empty();
});

function fixture() {
    const h = createMockApp(), root = document.body.createDiv(), scope = new Component();
    scope.load();
    const prefs: WidgetSettings = {};
    cleanup.push(bindWidgetSettings(h.app, {read: () => prefs, revision: () => ''}), () => scope.unload());
    const metadata = new Map<string, Record<string, unknown>>();
    h.raw.metadataCache.getFileCache = f => ({frontmatter: metadata.get(f.path) ?? {}});
    const note = (title: string, data: Record<string, unknown> = {}) => {
        const path = 'Library/Movies/' + title + '.md';
        const frontmatter = {Type: 'movie', Title: title, ...data};
        metadata.set(path, frontmatter);
        return {file: h.addFile(path, 'Untouched') as unknown as TFile, frontmatter, title, year: ''};
    };
    const {file, frontmatter} = note('Example', {Status: 'Completed', Rating: 'A', tmdb_id: 2});
    const keys: string[] = [], write = vi.fn();
    const store = new HiddenStore({read: () => ({[file.path]: keys}), write});
    const recommendations = vi.fn(), providers = vi.fn(() => null), request = vi.fn();
    const deps: MoreLikeDeps = {app: h.app, kindOf: () => 'movie', hidden: store, openAdd: vi.fn(), cover: () => '',
        rows: () => [], providers: {tmdb: {recommendations}} as never,
        session: {pending: new Map(), sources: new Map(), empty: new Set(), painted: new Set()}};
    const wiki = {app: h.app, kindOf: deps.kindOf, store, providers, request, isMobile: () => false};
    return {h, root, scope, prefs, note, file, frontmatter, keys, write, recommendations, providers, request, deps, wiki};
}

it('keeps pinned order, hidden titles and local layout with filtered groups and custom table columns', () => {
    const {h, root, scope, prefs, note, file, frontmatter} = fixture();
    Object.assign(h.raw, {saveLocalStorage: vi.fn()});
    Object.assign(frontmatter, {Year: 1999, Director: 'Jane', [PINNED]: ['[[Zulu]]', '[[Alpha]]'], [HIDDEN]: ['[[Hidden]]']});
    const rows = ['Zulu', 'Alpha', 'Hidden', 'Zulu 2', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Six', 'Seven']
        .map(title => note(title, {Year: 1999, Director: 'Jane'}));
    setWidgetPreference(prefs, 'all', 'connections.groups', 'year');
    setWidgetPreference(prefs, 'movie', 'connections.rows', '10');
    setWidgetPreference(prefs, 'movie', 'connections.cards', '6');
    setWidgetPreference(prefs, 'movie', 'connections.sort', 'title');
    setWidgetPreference(prefs, 'movie', 'connections.grade', false);
    renderConnections(root, file, 'movie', {app: h.app, index: {rows: () => rows} as never, kindOf: () => 'movie',
        cover: () => '', isMobile: () => false, canCurate: () => false, productionActions: () => null, search: () => null, edits: {} as never}, scope);
    expect(root.querySelectorAll('.library-company-cover[hidden]')).toHaveLength(1);
    expect(root.textContent).not.toContain('More from Jane');
    root.querySelector<HTMLButtonElement>('[data-layout=table]')!.click();
    const titles = () => Array.from(root.querySelectorAll('tbody tr:not([hidden]) a'), link => link.textContent);
    expect(titles()).toEqual(['Zulu', 'Alpha', 'Beta', 'Delta', 'Epsilon', 'Gamma', 'Seven', 'Six', 'Zulu 2']);
    expect(root.querySelector('.is-grade')).toBeNull();
    expect(root.querySelector('.is-year')).toBeTruthy();
    Array.from(root.querySelectorAll('button')).find(button => button.textContent === 'Show all groups')!.click();
    expect(root.textContent).toContain('More from Jane');
    expect(titles()).not.toContain('Hidden');
    expect(h.writes).toHaveLength(0);
});

it('limits recommendations after per-note exclusions and preserves the More menu and Add action', () => {
    const {root, prefs, file, keys, write, deps, recommendations, note} = fixture();
    keys.push('tmdb:10');
    deps.rows = () => [note('Match', {tmdb_id: 11, Status: 'Completed'})];
    deps.session.sources.set('movie:2', Array.from({length: 9}, (_, i) => ({title: 'Result ' + i, year: '2000', cover: '', id: 10 + i})));
    for (const [key, value] of Object.entries({limit: '6', year: false, badges: false, hide: 'more'})) {
        setWidgetPreference(prefs, 'movie', 'more-like-this.' + key, value);
    }
    cleanup.push(mountMoreLikeThis(root, file, deps).destroy);
    const cards = root.querySelectorAll<HTMLButtonElement>('.library-more-like-card');
    expect(cards).toHaveLength(6);
    expect(cards[0].querySelector('.library-more-like-name')?.textContent).toBe('Result 1');
    expect(cards[0].querySelector('.library-more-like-action')?.textContent).toBe('Open note');
    expect(root.querySelector('.library-more-like-year,.library-cover-signals')).toBeNull();
    expect(root.querySelector('.library-more-like-options')?.hasAttribute('aria-disabled')).toBe(false);
    expect(cards[0].dispatchEvent(new MouseEvent('contextmenu', {cancelable: true}))).toBe(true);
    cards[1].click();
    expect(deps.openAdd).toHaveBeenCalledWith('movie', 'Result 2',expect.objectContaining({medium:'movie',provider:'tmdb',id:12,current:expect.any(Function)}));
    expect(write).not.toHaveBeenCalled();
    expect(recommendations).not.toHaveBeenCalled();
});

it('stops requests before observation and discards a late response after turning off', async () => {
    const {root, prefs, file, deps, recommendations} = fixture();
    const toggle = (on: boolean) => setWidgetPreference(prefs, 'all', 'more-like-this.enabled', on);
    toggle(false);
    mountMoreLikeThis(document.body.createDiv(), file, deps);
    expect(recommendations).not.toHaveBeenCalled();
    let intersect!: () => void;
    vi.stubGlobal('IntersectionObserver', class {
        constructor(run: (entries: {isIntersecting: boolean}[]) => void) {intersect = () => run([{isIntersecting: true}]);}
        observe() {}
        disconnect() {}
    });
    toggle(true);
    recommendations.mockResolvedValue([{id: 7, title: 'Late result'}]);
    cleanup.push(mountMoreLikeThis(root, file, deps).destroy);
    intersect();
    expect(recommendations).toHaveBeenCalledOnce();
    toggle(false);
    await deps.session.pending.get('movie:2');
    expect(deps.session.sources.size).toBe(0);
    expect(deps.session.empty.size).toBe(0);
    expect(root.textContent).not.toContain('Late result');
});

it('shows only validated known Wikipedia links, respecting declined and authored sections without provider calls', () => {
    const {root, prefs, file, scope, keys, write, providers, request, wiki} = fixture();
    const mount = (text = '') => mountTitleWikipedia(root, file, wiki, scope, text);
    setWidgetPreference(prefs, 'movie', 'wikipedia.mode', 'off');
    mount();
    expect(root.firstChild).toBeNull();
    setWidgetPreference(prefs, 'movie', 'wikipedia.mode', 'link');
    setWidgetPreference(prefs, 'movie', 'wikipedia.label', 'short');
    mount('## Wikipedia\nAlready written');
    expect(root.firstChild).toBeNull();
    mount('https://example.com/wiki/Unsafe');
    expect(root.querySelector('a[href]')).toBeNull();
    keys.push('article:Known example'); wiki.store.changed();
    expect(root.querySelector('a')?.href).toBe('https://en.wikipedia.org/wiki/Known_example');
    expect(root.textContent).toBe('Wikipedia');
    keys.push('none'); wiki.store.changed();
    expect(root.querySelector('a[href]')).toBeNull();
    expect(providers).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
});

it('limits an expanded excerpt and keeps every paragraph reachable without changing the saved choice', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const {root, prefs, file, scope, keys, write, request, wiki} = fixture();
    const loader = new ModuleLoader(wiki.app);
    startChunks(loader);
    cleanup.push(() => loader.clear());
    await loader.chunk('title-wikipedia');
    keys.push('article:Sample');
    setWidgetPreference(prefs, 'movie', 'wikipedia.excerpt', '1');
    mountTitleWikipedia(root, file, wiki, scope, '');
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValue({query: {pages: [{title: 'Sample', extract: 'First\n\nSecond\n\nThird'}]}});
    root.querySelector('summary')!.click();
    await vi.waitFor(() => expect(root.querySelectorAll('.library-wiki-p.is-more')).toHaveLength(2));
    root.querySelector<HTMLButtonElement>('.library-wiki-more')!.click();
    expect(root.querySelector('.library-wiki.is-open')?.textContent).toContain('Third');
    expect(write).not.toHaveBeenCalled();
});

it('keeps the last series visible, dates and estimates accessible, and missing takings distinct from zero', async () => {
    const {root, h, file, frontmatter, prefs, scope} = fixture();
    Object.assign(frontmatter, {box_office_data: 'local.json'});
    const data = {
        totals: {worldwide: 4200, domestic: 1100, kind: 'estimate', as_of: '2026-04-10'},
        weekly: [
            {weekend_ending: '2026-04-03', domestic_cumulative: 1000, worldwide_cumulative: 2700},
            {weekend_ending: '2026-04-10', domestic_cumulative: 1100, domestic_weekend: 0, worldwide_cumulative: 4200, kind: 'estimate'}
        ]
    };
    expect(boxOfficeModel(data).weeks.map(row => row.weekend)).toEqual([null, 0]);
    vi.stubGlobal('ResizeObserver', class {observe() {} disconnect() {}});
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600);
    for (const [key, value] of Object.entries({series: 'first', totals: false, details: false, dates: 'ends'})) {
        setWidgetPreference(prefs, 'movie', 'media-chart.' + key, value);
    }
    const mount = () => mountChartCard(root, file, {app: h.app, readJson: async () => data}, cb => scope.register(cb));
    expect(await mount()).toBe(true);
    const chips = root.querySelectorAll<HTMLButtonElement>('.library-chart-chip');
    const selected = () => [...chips].map(chip => chip.getAttribute('aria-pressed'));
    expect(selected()).toEqual(['true', 'false']);
    chips[0].click();
    expect(selected()).toEqual(['true', 'false']);
    chips[1].click(); chips[0].click();
    expect(selected()).toEqual(['false', 'true']);
    expect(root.querySelectorAll('.lc-axis')).toHaveLength(5);
    expect(root.querySelector('.lc-bar')?.getAttribute('height')).toBe('0');
    root.querySelector('.library-chart-plot svg')!.dispatchEvent(new MouseEvent('pointermove'));
    expect(root.querySelector('.library-chart-stat')).toBeNull();
    root.querySelector('summary')!.click();
    await vi.waitFor(() => expect(root.querySelector('details')?.textContent).toContain('$4,200 (estimate)'));
    delete prefs.movie;
    expect(await mount()).toBe(true);
    expect(root.querySelectorAll('[aria-pressed=true]')).toHaveLength(2);
    expect(root.querySelector('.library-chart-stat')).toBeTruthy();
    expect(root.querySelector('details')).toBeNull();
    expect(h.writes).toHaveLength(0);
});

it('uses game settings only for sales, retains units and source access, and handles missing series', async () => {
    const {root, h, file, frontmatter, prefs, scope} = fixture();
    Object.assign(frontmatter, {Type: 'game', sales_data: 'sales.json'});
    const data = {
        series: [{id: 'copies', label: 'Copies'}, {id: 'bundles', label: 'Bundles'}],
        milestones: [
            {asOf: '2026-02-01', cumulativeUnits: 1987, series: 'copies', sources: ['https://example.com/data']},
            {asOf: '2026-04-01', cumulativeUnits: 50, series: 'bundles'}
        ]
    };
    vi.stubGlobal('ResizeObserver', class {observe() {} disconnect() {}});
    setWidgetPreference(prefs, 'game', 'media-chart.details', false);
    setWidgetPreference(prefs, 'movie', 'media-chart.series', 'first');
    const mount = () => mountChartCard(root, file, {app: h.app, readJson: async () => data}, cb => scope.register(cb));
    expect(await mount()).toBe(true);
    expect(root.querySelectorAll('[aria-pressed=true]')).toHaveLength(2);
    expect(root.querySelector('a')?.href).toBe('https://example.com/data');
    root.querySelector('summary')!.click();
    await vi.waitFor(() => expect(root.textContent).toContain('1,987 units'));
    data.milestones.length = 0;
    expect(await mount()).toBe(true);
    expect(root.textContent).toContain('No sales milestones');
    expect(root.querySelector('summary')).toBeNull();
});

it.each([false,true])('drags only across visible slots on an eight-pin shelf (expanded %s)', async expanded => {
    const {h, root, scope, prefs, note, file, frontmatter} = fixture();
    const pins = Array.from({length:8},(_,i) => note('Pin '+i).file);
    Object.assign(frontmatter,{[PINNED]:pins.map(f=>'[['+f.basename+']]')});
    const write = vi.fn(async () => {});
    const capture = vi.spyOn(curation,'captureCuration').mockReturnValue({local:false,pins,write,signature:'test',allows:()=>true});
    cleanup.push(()=>capture.mockRestore());
    setWidgetPreference(prefs,'movie','connections.cards','6');
    renderConnections(root,file,'movie',{app:h.app,index:{rows:()=>[]} as never,kindOf:()=>'movie',
        cover:()=>'', isMobile:()=>false, canCurate:()=>true, productionActions:()=>null, search:()=>null, edits:{} as never},scope);
    if (expanded) root.querySelector<HTMLButtonElement>('.library-company-all')!.click();
    const tiles = [...root.querySelectorAll<HTMLElement>('.library-company-cover')];
    expect(tiles.filter(t=>!t.hidden)).toHaveLength(expanded ? 8 : 6);
    for (const [i,tile] of tiles.entries()) vi.spyOn(tile,'getBoundingClientRect').mockReturnValue(
        tile.hidden ? new DOMRect() : new DOMRect(20+i*84,20,76,110));
    const pointer = (type:string,clientX:number) => Object.assign(new MouseEvent(type,{clientX,bubbles:true}),{pointerType:'mouse',pointerId:1});
    const from=expanded ? 7 : 0;
    tiles[from].dispatchEvent(pointer('pointerdown',58+from*84));
    window.dispatchEvent(pointer('pointermove',150));
    window.dispatchEvent(pointer('pointerup',150));
    expect(write).toHaveBeenCalledWith(pins[from],'move',expanded ? 2 : 1,pins[from].path);
    await Promise.resolve();
});

it.each([
    ['movie','Movies','### Crew\nDirector'],
    ['tv-show','TV','### Production\nStudio'],
    ['game','Video Games','### Developers\n- Dev']
] as const)('refreshes automatic %s Connections for effective settings and retains label-only changes', (kind,folder,body) => {
    const {h,prefs,root} = fixture();
    const type = kind === 'tv-show' ? 'tv' : kind;
    const text = '---\nType: '+type+'\nDeveloper: Dev\n---\n## Credits\n'+body+'\n';
    const file=h.addFile('Library/'+folder+'/Test.md',text) as unknown as TFile;
    h.raw.metadataCache.getFileCache=()=>({frontmatter:{Type:type,Developer:'Dev'}});
    let label = 'Queue';
    cleanup.push(bindWidgetSettings(h.app,{read:()=>prefs,revision:()=>JSON.stringify([label,prefs])}));
    const deps={app:h.app, connections:{},enabled:()=>true,kindOf:()=>kind,tv:()=>null,plainMarkdown:()=>false};
    let state=EditorState.create({doc:text,extensions:[editorLivePreviewField.init(()=>true),
        editorInfoField.init(()=>({file}) as MarkdownFileInfo), liveWidgets(deps as unknown as LiveWidgetDeps)]});
    const read=()=>{
        const widgets: WidgetType[]=[];
        for (const set of state.facet(EditorView.decorations)) if(typeof set!=='function') {
            set.between(0,text.length,(from,to,decoration)=>{
                const widget = decoration.spec.widget as WidgetType | undefined;
                if(widget && from < to) widgets.push(widget);
            });
        }
        expect(widgets).toHaveLength(1);
        return widgets[0];
    };
    const refresh=()=>{
        refreshLiveEditor({dom:root,dispatch:(spec:TransactionSpec)=>{state=state.update(spec).state;}} as unknown as EditorView);
        return read();
    };
    const original=read();
    setWidgetPreference(prefs,'all','connections.groups','none');
    const filtered=refresh();
    expect(filtered.eq(original)).toBe(false);
    label='Later';
    expect(refresh().eq(filtered)).toBe(true);
    setWidgetPreference(prefs,kind,'connections.groups','all');
    expect(refresh().eq(original)).toBe(true);
    setWidgetPreference(prefs,kind,'connections.cards','6');
    expect(refresh().eq(original)).toBe(false);
    expect(state.doc.toString()).toBe(text);
    expect(h.writes).toHaveLength(0);
});


it('applies and resets Episode Cast in a legacy Live Preview editor without claiming other credits',async()=>{
    const {h,prefs,root}=fixture();
    const names=['A','B','C','D'];
    const text='---\nType: tv\nEpisode: 2\n---\n## Credits\n### Cast\n'+names.map(name=>'**Role:** [[Actor '+name+']]').join('  \n')+'\n### Crew\nMy text.';
    const file=h.addFile('Library/TV/Show/Episode.md',text) as unknown as TFile;
    h.raw.metadataCache.getFileCache=()=>({frontmatter:{Type:'tv',Episode:2}});
    const render=vi.spyOn(MarkdownRenderer,'render').mockImplementation(async(_app,source,host)=>{
        host.createEl('h3',{text:source.split('\n')[0].slice(4)});
        const p=host.createEl('p');
        for(const name of names){p.createEl('strong',{text:'Role:'});p.createEl('a',{text:'Actor '+name});p.createEl('br');}
    });
    const deps={app:h.app,enabled:()=>true,kindOf:()=>'tv-episode',tv:()=>null,height:()=>undefined,
        remember:()=>{},isMobile:()=>false,plainMarkdown:()=>false};
    const editor=new EditorView({parent:root,state:EditorState.create({doc:text,extensions:[
        editorLivePreviewField.init(()=>true),editorInfoField.init(()=>({file}) as MarkdownFileInfo),
        liveWidgets(deps as unknown as LiveWidgetDeps)]})});
    cleanup.push(()=>{editor.destroy();render.mockRestore();});
    const visible=()=>root.querySelectorAll('.library-credit:not(.is-hidden)').length;
    await vi.waitFor(()=>expect(visible()).toBe(4));
    expect(root.querySelectorAll('.library-credit-role')).toHaveLength(4);
    setWidgetPreference(prefs,'tv-episode','credits.names','3');
    setWidgetPreference(prefs,'tv-episode','credits.roles',false);
    refreshLiveEditor(editor);
    await vi.waitFor(()=>expect(visible()).toBe(3));
    expect(root.querySelector('.library-credit-role')).toBeNull();
    root.querySelector<HTMLButtonElement>('.library-credits-more')!.click();
    expect(visible()).toBe(4);
    delete prefs['tv-episode'];
    refreshLiveEditor(editor);
    await vi.waitFor(()=>expect(root.querySelectorAll('.library-credit-role')).toHaveLength(4));
    expect(render.mock.calls.every(call=>call[1].startsWith('### Cast'))).toBe(true);
    expect(root.querySelector('.library-connections')).toBeNull();
    expect(editor.state.doc.toString()).toBe(text);
    expect(h.writes).toHaveLength(0);
});
