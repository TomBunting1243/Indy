import {DEFAULT_SETTINGS} from "../src/settings";
import {bindMediaCustomization,refreshMediaCustomization} from "../src/media-customization";
import {mountDashboardView} from "../src/dashboard-views";
import {expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {bindMovieCustomization, defaultMovieCustomization, refreshMovieCustomization} from '../src/movie-customization';
import {createYearView} from '../src/year-views';
import {Component, type App, type BasesView, type TFile, type BasesViewConfig} from 'obsidian';
import {bindWidgetSettings,setWidgetPreference,widgetPreference,type WidgetSettings} from '../src/widget-settings';
import {discoveryWidgets} from '../src/discovery-widget-options';
import {LibraryBasesRenderer} from '../src/bases-renderer';
import {libraryBasesRegistrations} from '../src/bases-views';
import {yearBasesRegistrations} from '../src/year-shell';
import {basePresentation} from '../src/discovery-base';
import {renderLensWidget} from '../src/dashboard-lens';
import {LibraryEditorSuggest} from '../src/editor-suggest';
import {cardPreview} from '../src/card-preview';
import {renderLibraryLens} from '../src/library-lens';
import {mediaDef} from '../src/dashboard-media';
import {aggregateChart,renderChart} from '../src/bases-chart';
import {buildTimelineModel,renderTimeline} from '../src/bases-timeline';
import type {LibraryBaseEntry} from '../src/bases-model';
import {QuickSheet,QuickSheetBody} from '../src/quick-sheet-modal';

installObsidianDom();

it('keeps raw statuses on pasted tracking and contradictory calendar rows, including the next release', () => {
    const {app,addFile}=createMockApp(), config=defaultMovieCustomization();
    const dispose=bindMovieCustomization(app,()=>config);
    const entries=['Library/Articles/A.md','Shelf/B.md','Shelf/C.md'].map(path=>({file:addFile(path,'')}));
    const cache=vi.spyOn(app.metadataCache,'getFileCache').mockImplementation(file=>({frontmatter:{
        Type:'movie', ...(file.basename==='B'?{type:'book'}:{}), Status:'Queue',
        'Release Date':file.basename==='A'?'2027-02-01':file.basename==='B'?'2027-02-02':'2027-02-03',
    }} as never));
    const root=document.createElement('div');
    const calendar=createYearView('calendar',{data:{data:entries}} as unknown as BasesView,root,{
        app,today:()=> '2027-01-01',images:{display:()=>'',local:()=>null},editMany:async()=>{},
    });
    try {
        calendar.update();
        cache.mockClear();
        config.labels.Queue='Up next';
        refreshMovieCustomization(app);
        expect([...root.querySelectorAll('.library-year-pill')].map(e=>e.textContent)).toEqual(['Queue','Queue','Up next']);
        expect(root.querySelector('.library-year-next-meta')?.textContent).toBe('Queue');
        expect(cache).not.toHaveBeenCalled();
    } finally {calendar.unload();dispose();}
});


const el=()=>document.createElement('div');
function prefs(app:App,library:Record<string,boolean|string>){
    return bindWidgetSettings(app,{read:()=>({library}),revision:()=>JSON.stringify(library)});
}
function fixture(){
    const {app,addFile}=createMockApp();
    const rows=['Zulu','Alpha','Delta','Echo','Kilo'].map((title,i)=>({
        file:addFile('Library/Movies/'+title+'.md','') as unknown as TFile,title,year:1995+i,
        frontmatter:{Type:'movie',Title:title,Rating:'B',Director:'Grace',Status:i?'Queue':'Backlog',Year:1995+i},
    }));
    return {app,rows};
}
it('resolves each discovery option independently, including explicit false, reset and native view overrides',()=>{
    const {app}=createMockApp(),settings:WidgetSettings={};
    const stop=bindWidgetSettings(app,{read:()=>settings,revision:()=>''});
    const native=new Map([...libraryBasesRegistrations({} as never),...yearBasesRegistrations({} as never)]);
    expect(native.size).toBe(6);
    expect(discoveryWidgets).toHaveLength(11);
    for(const spec of discoveryWidgets)for(const option of spec.options){
        const key=spec.id+'.'+option.id;
        const other=option.choices?Object.keys(option.choices).find(k=>k!==option.default):!option.default;
        expect(other).toBeDefined();
        setWidgetPreference(settings,'library',key,other);
        expect(widgetPreference(settings,'library',key)).toEqual({value:other,source:'library'});
        const view=native.get(spec.id);
        if(view){
            const kind=spec.id.slice(8),local='library-'+option.id;
            const config={get:(id:string)=>id===local?(option.choices?option.default:option.default?'yes':'no'):undefined} as BasesViewConfig;
            expect(view.options!(config)).toContainEqual(expect.objectContaining({key:local,default:'inherit'}));
            expect(basePresentation(app,undefined,kind)[option.id]).toBe(other);
            expect(basePresentation(app,config,kind)[option.id]).toBe(option.default);
        }
        setWidgetPreference(settings,'library',key);
        expect(settings).toEqual({});
    }
    stop();
});

it('keeps explicit saved embed choices independent and leaves generated status shelves alone',async()=>{
    const {app,rows}=fixture(),a=el(),b=el(),c=el();
    const stop=prefs(app,{'saved-search.limit':'3','saved-search.layout':'list','saved-search.sort':'title','saved-search.status':false,'saved-search.year':false});
    const explicit=Object.freeze({medium:'movie',limit:5,layout:'posters',sort:'year',direction:'desc'});
    const deps={app,rows:()=>rows};
    await Promise.all([renderLensWidget(a,{medium:'movie'},deps),renderLensWidget(b,explicit,deps),renderLensWidget(c,{medium:'movie',hubStatus:'Queue'},deps)]);
    expect(a.querySelectorAll('.media-lens-list .media-lens-item')).toHaveLength(3);
    expect(a.querySelector('.media-lens-title')?.textContent).toBe('Alpha');
    expect(a.textContent).not.toMatch(/Queue|1996/u);
    expect(b.querySelectorAll('.media-lens-posters .media-lens-item')).toHaveLength(5);
    expect(b.querySelector('.media-lens-title')?.textContent).toBe('Kilo');
    expect(c.querySelectorAll('.media-lens-posters .media-lens-item')).toHaveLength(5);
    expect(c.textContent).toContain('Queue');
    expect(rows[0].title).toBe('Zulu');
    stop();
});

it('separates search, task pickers, editor links and the native Page preview modifier',()=>{
    const {app,rows}=fixture();
    const stop=prefs(app,{'search-results.art':false,'search-results.status':false,'search-results.creator':false,'link-suggestions.preview':false,'link-suggestions.creator':true,'link-suggestions.grade':true});
    const display=vi.fn(()=> 'resource:art');
    const value={kind:'link',row:rows[0],medium:'movie',parentFolder:'Classics'} as const;
    const paint=(mode:'search'|'cover'|'picker')=>{
        const root=el();
        LibraryEditorSuggest.prototype.renderSuggestion.call({app,options:{images:{display}}} as never,value as never,root,mode);
        return root.textContent;
    };
    expect(paint('search')).toBe('Zulu 1995Movie · Classics');
    expect(display).not.toHaveBeenCalled();
    expect(paint('cover')).toContain('Grace · B · Classics');
    expect(paint('picker')).toContain('Backlog · Grace · Classics');
    const target=el(),trigger=vi.fn(); Object.assign(app.workspace,{trigger});
    cardPreview(app,target,'Library/Movies/Zulu.md');
    target.dispatchEvent(new MouseEvent('mouseover'));expect(trigger).not.toHaveBeenCalled();
    stop();
    target.dispatchEvent(new MouseEvent('mouseover'));expect(trigger).toHaveBeenCalledWith('hover-link',expect.objectContaining({source:'jack-library-cards'}));
});

it('honours remembered List and No grouping and hides only facet shortcuts',()=>{
    const {app,rows}=fixture(),host=el(),scope=new Component();
    const stop=prefs(app,{'collection-search.layout':'grid','collection-search.group':'status','collection-search.facets':false,'collection-search.preview':false,'search-results.year':false,'search-results.creator':false});
    const original=Object.getOwnPropertyDescriptor(window,'localStorage');
    const append=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'appendText');
    Object.defineProperty(HTMLElement.prototype,'appendText',{configurable:true,value:HTMLElement.prototype.append});
    const stored=JSON.stringify({'folio-lens:movie':{view:'list',group:''},'folio-lens:movie:compact':{view:'grid'}});
    const setItem=vi.fn();
    Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:(name:string)=>name==='jack.picker.v1'?stored:null,setItem}});
    try {
        const picker=renderLibraryLens(host,rows[0].file,mediaDef('movie'),{medium:'movie'},{app,scope,rows:()=>rows,cover:()=>'',premise:async()=>'',runtimeText:()=>'',saved:{list:()=>[],save:async()=>{},remove:async()=>{}},watchRows:()=>()=>{}});
        expect(host.querySelector('.jp-row')).toBeTruthy();expect(host.querySelector('.jp-card,.jp-group,.jp-chip,.jp-aside')).toBeNull();
        expect(host.querySelector('.jp-name small')).toBeNull();expect(host.textContent).not.toContain('Grace');
        expect(picker.items).toHaveLength(5);
        expect(setItem).not.toHaveBeenCalled();
        picker.destroy();
    }finally{scope.unload();stop();if(append)Object.defineProperty(HTMLElement.prototype,'appendText',append);else Reflect.deleteProperty(HTMLElement.prototype,'appendText');if(original)Object.defineProperty(window,'localStorage',original);else Reflect.deleteProperty(window,'localStorage');}
});

it('exposes release dates as native toggle buttons and keeps selection through Agenda only',()=>{
    const {app,rows}=fixture(), root=el();
    document.body.append(root);
    let layout='auto';
    const view={data:{data:rows.slice(0,2)},config:{get:(key:string)=>key==='library-layout'?layout:undefined}} as unknown as BasesView;
    vi.spyOn(app.metadataCache,'getFileCache').mockImplementation(file=>({frontmatter:{Type:'movie','Release Date':file===rows[0].file?'2027-03-01':'2027-03-02'}} as never));
    const calendar=createYearView('calendar',view,root,{app,today:()=> '2027-01-01',images:{display:()=>'',local:()=>null},editMany:async()=>{}});
    const days=()=>root.querySelectorAll<HTMLButtonElement>('.library-year-grid button[type="button"]');
    try {
        calendar.update();
        expect(days()).toHaveLength(2);
        const first=days()[0];
        expect(first.closest('[aria-hidden="true"]')).toBeNull();
        expect(first.tabIndex).toBe(0);
        expect(first.getAttribute('aria-label')).toBe(new Intl.DateTimeFormat(undefined,{dateStyle:'full',timeZone:'UTC'}).format(new Date('2027-03-01T00:00:00Z')));
        expect(first.getAttribute('aria-pressed')).toBe('false');
        expect(root.querySelector('.library-year-grid span:is([tabindex],[aria-pressed],[role])')).toBeNull();
        first.focus();
        first.click();
        expect(first.getAttribute('aria-pressed')).toBe('true');
        expect(document.activeElement).toBe(first);
        calendar.update();
        expect(document.activeElement).toBe(days()[0]);
        layout='agenda';
        calendar.update();
        expect(days()).toHaveLength(0);
        expect(document.activeElement).toBe(root.querySelector('.library-year-agenda-row.is-selected'));
        layout='auto';
        calendar.update();
        expect(document.activeElement).toBe(days()[0]);
        expect(days()[0].getAttribute('aria-pressed')).toBe('true');
        days()[1].click();
        expect(days()[0].getAttribute('aria-pressed')).toBe('false');
        expect(days()[1].getAttribute('aria-pressed')).toBe('true');
        days()[1].click();
        expect(root.querySelector('.is-selected,[aria-pressed="true"]')).toBeNull();
    } finally {calendar.unload();root.remove();}
});

it('keeps native calendar property, undated disclosure and rank data while changing display',()=>{
    const {app,rows}=fixture(),root=el(),editMany=vi.fn();
    const stop=prefs(app,{'library-year-calendar.layout':'agenda','library-year-calendar.details':false,
        'library-year-calendar.weekday':false,'library-year-ranking.rank':false,'library-year-ranking.unranked':false});
    const fm=[{...rows[0].frontmatter,'Year Rank':1,Premiere:'2027-03-01'},rows[1].frontmatter];
    vi.spyOn(app.metadataCache,'getFileCache').mockImplementation(file=>({frontmatter:fm[file===rows[0].file?0:1]} as never));
    const services={app,today:()=> '2027-01-01',images:{display:()=>'',local:()=>null},editMany};
    const view={data:{data:rows.slice(0,2)},config:{get:(key:string)=>key==='date-property'?'note.Premiere':undefined}} as unknown as BasesView;
    const calendar=createYearView('calendar',view,root,services);
    calendar.update();
    expect(root.querySelector('.library-year-grid,.library-timeline-date-weekday')).toBeNull();
    expect(root.querySelector('.library-year-agenda-row')?.getAttribute('data-day')).toBe('2027-03-01');
    expect(root.textContent).not.toContain('Grace');
    root.querySelector<HTMLButtonElement>('.library-timeline-undated')!.click();
    calendar.update();
    expect(root.querySelector('.library-timeline-undated')?.getAttribute('aria-expanded')).toBe('true');
    calendar.unload();
    const ranking=createYearView('ranking',view,root,services);
    ranking.update();
    expect(root.querySelector('.library-queue-position')?.textContent).toBe('');
    const expand=root.querySelector<HTMLButtonElement>('.library-year-tray button')!;
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    expand.click();
    expect(root.querySelector<HTMLElement>('.library-year-chips')?.hidden).toBe(false);
    expect(editMany).not.toHaveBeenCalled();
    ranking.unload();stop();
});

it('keeps timeline dates and chart counts intact with condensed presentation',()=>{
    const {rows}=fixture();
    const entry={file:rows[0].file,title:'Zulu',medium:'movie',year:'1995',grade:'B',properties:{Status:'Queue','Date Completed':'2027-02-01'}} as unknown as LibraryBaseEntry;
    const timeline=buildTimelineModel([entry],{dateProperties:{movie:'Date Completed'}});
    const root=el(),log=vi.fn();
    const handle=renderTimeline(root,timeline,{showYear:false,showGrade:false,displayCover:()=>'',virtualize:false});
    expect(root.querySelector('.library-timeline-row')?.textContent).toContain('Zulu');
    expect(root.querySelector('.library-timeline-year')).toBeNull();
    expect(root.querySelector('.library-timeline-grade')?.textContent??'').toBe('');
    handle.destroy();
    const chart=aggregateChart([entry],{groupBy:'Status',measure:'count',chartType:'bars'});
    const legend=el();
    const mounted=renderChart(root,chart,{legend:false,values:false,title:'By status',renderer:log,chartUi:{
        card:()=>{root.append(legend);return {element:root,legend,host:el(),readout:el(),readoutDay:el(),readoutValue:el(),readoutDetail:el()};},
        theme:()=>({accent:'red',muted:'blue',font:'system-ui'}),render:vi.fn(),
    }});
    expect(root.querySelector('details .jc-legend-item')?.textContent).toBe('Queue');
    expect(chart.series[0].values).toEqual([1]);
    mounted.destroy();
});

it('alters only the standalone Quick actions mount plan and keeps collapsed actions reachable',()=>{
    const {app,rows}=fixture(),file=rows[0].file;
    const stop=prefs(app,{'quick-actions.compact':true,'quick-actions.fields':false,'quick-actions.order':'playlists'});
    const root=el(),media={kind:'movie',medium:'movie',fm:rows[0].frontmatter,file};
    const body=QuickSheetBody.prototype;
    for(const method of ['mountIdentity','mountFinishDate','mountGrade','mountFavourite','mountGameRows','mountDelete','mountPrimary','start'] as const)
        vi.spyOn(body,method).mockImplementation(()=>{});
    const status=vi.spyOn(body,'mountStatus').mockImplementation(()=>{});
    vi.spyOn(body,'mountNote').mockImplementation(group=>{group.createDiv({text:'Note'});});
    vi.spyOn(body,'mountPlaylists').mockImplementation(group=>{group.createDiv({text:'Playlist'});});
    const sheet=new QuickSheet({app,file} as never,media as never);
    Object.assign(sheet,{modalEl:el(),contentEl:root});
    sheet.onOpen();
    expect(status.mock.calls[0][1]?.pickerGroup).toBeTruthy();
    const disclosure=root.querySelector('details')!;
    expect(disclosure.textContent).toBe('More actionsPlaylistNote');
    disclosure.querySelector('summary')!.click();
    expect(disclosure.open).toBe(true);
    stop();
});

it('updates cached poster and queue details, respects an explicit property and never adds a handle on read-only rows',()=>{
    const {app,rows}=fixture(),root=el(),ids:Record<string,string>={};
    const entry={file:rows[0].file,title:'Zulu',medium:'movie',year:'1995',status:'Queue',fact:'Grace',queuePosition:1,properties:{Director:'Grace',Status:'Queue'}} as unknown as LibraryBaseEntry;
    const renderer=Object.assign(Object.create(LibraryBasesRenderer.prototype),{
        root,view:{app,config:{get:(key:string)=>ids[key]}},services:{},nodes:new Map(),playlistFacesCache:new Map(),
        nodeLimit:()=>20,link:vi.fn(),localArtOnly:()=>true,artwork:vi.fn(),movable:()=>false,playlistMode:()=>true,
        presentation:{details:true,rank:true},
    }) as {poster(row:LibraryBaseEntry):HTMLElement;queueRow(row:LibraryBaseEntry,i:number):HTMLElement;presentation:Record<string,string|boolean>};
    const card=renderer.poster(entry),queue=renderer.queueRow(entry,1);
    expect(card.textContent).toContain('Grace');
    expect(queue.querySelector('.library-queue-position')?.textContent).toBe('1');
    renderer.presentation={details:false,rank:false,move:'start'};
    expect(renderer.poster(entry).textContent).not.toContain('Grace');
    expect(renderer.queueRow(entry,1)).toBe(queue);
    expect(queue.querySelector('.library-queue-position')?.textContent).toBe('');
    expect(queue.querySelector('.library-queue-meta,.library-queue-handle')).toBeNull();
    ids['meta-fact-property']='note.Director';
    expect(renderer.poster(entry).textContent).toContain('Grace');
    expect(entry.queuePosition).toBe(1);
});

it('keeps focused saved results and disclosure across asynchronous presentation changes only while eligible',async()=>{
    const {app,addFile}=createMockApp(), root=document.body.createDiv(), outside=document.body.createEl('button');
    const rows=Array.from({length:20},(_,i)=>({file:addFile('Shelf/'+i+'.md','') as unknown as TFile,
        title:'Title '+i,year:2000+i,frontmatter:{Type:'movie',Status:'Queue'}}));
    const saved=vi.fn(()=>({version:1,lenses:{'movie-add:local':[{name:'Favourites',lens:''}]}}));
    Object.assign(app,{loadLocalStorage:saved});
    const settings=structuredClone(DEFAULT_SETTINGS);
    const library: Record<string,string|boolean>={};
    settings.mediaCustomization={version:1,options:{library}};
    const release=bindMediaCustomization(app,()=>settings);
    const scope=new Component();scope.load();
    let eligible=true,active=true;
    const args={medium:'movie',saved:'Favourites',layout:'list',limit:12,sort:'year'};
    const deps={app,active:()=>active,index:{ready:Promise.resolve(),on:()=>()=>{},rows:()=>rows,scopedFolderPath:()=> 'Shelf',isScopedMember:()=>eligible},api:{images:{display:()=>''}}};
    const links=()=>root.querySelectorAll<HTMLAnchorElement>('.media-lens-item');
    const more=()=>root.querySelector<HTMLButtonElement>('.library-see-all')!;
    const settle=()=>new Promise(resolve=>setTimeout(resolve,0));
    try{
        await mountDashboardView(root,rows[0].file,'media-lens',args,scope,deps as never);
        expect(links()).toHaveLength(12);
        more().click();
        const old=links()[14],path=old.dataset.href;
        old.focus();
        library['saved-search.year']=false;
        refreshMediaCustomization(app);
        await settle();
        expect(links()).toHaveLength(20);
        expect(more().getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(links()[14]);
        expect(links()[14].dataset.href).toBe(path);
        expect(links()[14].textContent).not.toContain('20'+path!.split('/')[1].split('.')[0].padStart(2,'0'));
        saved.mockClear();
        Object.assign(library,{'saved-search.limit':'3','saved-search.sort':'title','saved-search.layout':'posters'});
        refreshMediaCustomization(app);
        await settle();
        expect(saved).not.toHaveBeenCalled();
        library['saved-search.status']=false;
        refreshMediaCustomization(app);
        outside.focus();
        await settle();
        expect(document.activeElement).toBe(outside);
        expect(links()).toHaveLength(20);
        expect(links()[14].textContent).not.toContain('Queue');
        more().focus();
        library['saved-search.year']=true;
        refreshMediaCustomization(app);
        await settle();
        expect(document.activeElement).toBe(more());
        links()[14].focus();
        eligible=false;
        library['saved-search.status']=true;
        refreshMediaCustomization(app);
        await settle();
        expect(links()).toHaveLength(12);
        expect(more().getAttribute('aria-expanded')).toBe('false');
        const first=links()[0];
        library['saved-search.year']=false;
        refreshMediaCustomization(app);
        active=false;
        await settle();
        expect(links()[0]).toBe(first);
    }finally{scope.unload();release();root.remove();outside.remove();}
});

it('keeps focused collection results by file through refresh and new row objects',()=>{
    const {app,rows}=fixture(), host=document.body.createDiv(), scope=new Component();
    scope.load();
    const settings=structuredClone(DEFAULT_SETTINGS);
    const library: Record<string,string|boolean>={'collection-search.preview':false};
    settings.mediaCustomization={version:1,options:{library}};
    const release=bindMediaCustomization(app,()=>settings);
    const append=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'appendText');
    Object.defineProperty(HTMLElement.prototype,'appendText',{configurable:true,value:HTMLElement.prototype.append});
    let active=true;
    try{
        const picker=renderLibraryLens(host,rows[0].file,mediaDef('movie'),{medium:'movie'},{app,scope,active:()=>active,rows:()=>rows.map(row=>({...row})),cover:()=>'',premise:async()=>'',runtimeText:()=>'',saved:{list:()=>[],save:async()=>{},remove:async()=>{}},watchRows:()=>()=>{}});
        const button=()=>host.querySelectorAll<HTMLButtonElement>('[role=option][data-index]')[1];
        button().focus();
        library['search-results.year']=false;
        refreshMediaCustomization(app);
        expect(document.activeElement).toBe(button());
        const target=picker.items[1].file;
        picker.setRows(picker.rows.filter(row=>row.file===target).map(row=>({...row})));
        expect(document.activeElement).toBe(host.querySelector('[role=option][data-index="0"]'));
        picker.input.focus();
        const first=host.querySelector('[role=option][data-index="0"]');
        active=false;
        library['search-results.year']=true;
        refreshMediaCustomization(app);
        expect(document.activeElement).toBe(picker.input);
        expect(host.querySelector('[role=option][data-index="0"]')).toBe(first);
    }finally{scope.unload();release();host.remove();if(append)Object.defineProperty(HTMLElement.prototype,'appendText',append);else Reflect.deleteProperty(HTMLElement.prototype,'appendText');}
});

it('refreshes the same desktop preview on status rename and ignores disabled previews',async()=>{
    const {app,rows}=fixture(), host=document.body.createDiv(), scope=new Component(), row=rows[1];
    scope.load();
    const settings=structuredClone(DEFAULT_SETTINGS);
    settings.movieCustomization=defaultMovieCustomization();
    const release=bindMediaCustomization(app,()=>settings);
    const append=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'appendText');
    Object.defineProperty(HTMLElement.prototype,'appendText',{configurable:true,value:HTMLElement.prototype.append});
    const premise=vi.fn(async()=> 'Synopsis');
    try{
        renderLibraryLens(host,row.file,mediaDef('movie'),{medium:'movie'},{app,scope,rows:()=>[row],cover:()=>'',premise,runtimeText:()=>'',saved:{list:()=>[],save:async()=>{},remove:async()=>{}},watchRows:()=>()=>{}});
        const facts=()=>host.querySelector('.jp-peek-facts')?.textContent;
        await vi.waitFor(()=>expect(facts()).toContain('Queue'));
        settings.movieCustomization.labels.Queue='Next up';
        refreshMediaCustomization(app);
        await vi.waitFor(()=>expect(facts()).toContain('Next up'));
        expect(host.querySelector('.jp-peek-sub')?.textContent).toContain('Next up');
        settings.mediaCustomization={version:1,options:{library:{'collection-search.preview':false}}};
        refreshMediaCustomization(app);
        const count=premise.mock.calls.length;
        settings.movieCustomization.labels.Queue='Later';
        refreshMediaCustomization(app);
        await new Promise(resolve=>setTimeout(resolve,175));
        expect(host.querySelector('.jp-aside')).toBeNull();
        expect(premise).toHaveBeenCalledTimes(count);
    }finally{scope.unload();release();host.remove();if(append)Object.defineProperty(HTMLElement.prototype,'appendText',append);else Reflect.deleteProperty(HTMLElement.prototype,'appendText');}
});
