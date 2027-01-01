import {afterEach, expect, it, vi} from 'vitest';
import {MarkdownView, type Component, type MarkdownPostProcessorContext, type WorkspaceLeaf} from 'obsidian';
import {noteWidgets, type NoteWidgetDeps} from '../src/note-widgets';
import {pageRhythm, type PageRhythmDeps} from '../src/page-rhythm';
import {mountChartCard} from '../src/chart-card';
import {mountEpisodeList, mountSeasonGrid, type TvPageDeps} from '../src/tv-page-widgets';
import type {Episode, ShowProgress} from '../src/tv-model';
import {renderTvSeason} from '../src/tv-render';
import {HiddenStore} from '../src/hidden-store';
import {loadChunk} from '../src/module-loader';
import {createMockApp, installObsidianDom} from './obsidian-mock';

vi.mock('../src/module-loader', () => ({loadChunk: vi.fn()}));
afterEach(() => {vi.unstubAllGlobals(); document.body.replaceChildren();});
function gate<T>() {
    let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes,no) => {resolve=yes;reject=no;});
    return {promise,resolve,reject};
}
function section(kind: string, text: string, html: string, from: number, to = from, fm: Record<string, unknown> = {Type: kind}) {
    installObsidianDom();
    vi.stubGlobal('createDiv',(o?: {cls?: string}) => {
        const root=document.createElement('div'); if(o?.cls)root.className=o.cls; return root;
    });
    const m=createMockApp(),file=m.addFile('Library/Media/Title.md',text);
    Object.assign(m.raw.metadataCache,{getFileCache:()=>({frontmatter:fm}),on:m.raw.vault.on});
    const containerEl=document.body.createDiv(), el=containerEl.createDiv();
    el.innerHTML=html;
    let source=text;
    const view=Object.assign(new MarkdownView({} as WorkspaceLeaf),{file,containerEl,getMode:()=> 'preview',getViewData:()=>source});
    Object.assign(m.raw.workspace,{getLeavesOfType:()=>[{view}]});
    const children: Component[]=[];
    const ctx={sourcePath:file.path, docId:'delayed-layout',frontmatter:fm,
        getSectionInfo:()=>({text,lineStart:from,lineEnd:to}),
        addChild:(child:Component)=>{child.load();children.push(child);}
    } as unknown as MarkdownPostProcessorContext;
    const mark=(emit=false)=>{
        source=text.replace('---\n','---\nindy-layout: explicit\n');
        if(emit)m.emit('changed',file,source);
    };
    return {m,file,el,ctx,view,mark,clean:()=>children.reverse().forEach(c=>c.unload())};
}
const chartModel={totals:{worldwide:1000000,domestic:400000}};
it('rechecks the implicit chart owner after JSON arrives, before any chart paint, without a section rerender',async()=>{
    const text='---\nType: movie\nbox_office_data: data.json\n---\n\n## Box Office\n';
    const s=section('movie',text,'<h2>Box Office</h2>',5,5,{Type:'movie',box_office_data:'data.json'});
    const pending=gate<unknown>(), readJson=vi.fn(()=>pending.promise);
    try {
        noteWidgets({app:s.m.app,kindOf:()=> 'movie',isMobile:()=>false,chart:{app:s.m.app,readJson}} as unknown as NoteWidgetDeps)(s.el,s.ctx);
        expect(readJson).toHaveBeenCalledOnce();
        const host=s.el.querySelector('.library-chart')!;
        expect(host).not.toBeNull();
        s.mark(); // Actual pane source advances; retained section and cache stay old.
        pending.resolve(chartModel);
        await vi.waitFor(()=>expect(s.el.querySelector('.library-chart')).toBeNull());
        expect(host.querySelector('.library-chart-stats,.library-chart-foot')).toBeNull();
        expect(s.el.textContent).toBe('Box Office');
        expect(s.m.writes).toEqual([]);
    } finally{s.clean();}
});
it('does not apply implicit-owner suppression to an explicitly requested chart',async()=>{
    const text='---\nType: movie\nindy-layout: explicit\nbox_office_data: data.json\n---\n';
    const s=section('movie',text,'',0,0,{Type:'movie','indy-layout':'explicit',box_office_data:'data.json'});
    const child=s.el.createDiv();
    try {
        expect(await mountChartCard(child,s.file as never,{app:s.m.app,readJson:async()=>chartModel},()=>{})).toBe(true);
        expect(child.querySelector('.library-chart-stats')).not.toBeNull();
    } finally{s.clean();}
});
const ep: Episode={n:1,title:'Delayed episode',still:'',aired:'2025-01-01',runtime:'',summary:'',note:null,grade:'',reviewText:'',favorite:false,watched:false,watchedDate:'',plays:0,code:'S01E01'};
it.each(['tv-season','tv-show'])('retires a pending %s guide before rows paint when the loaded source opts in', async kind=>{
    const heading=kind==='tv-show'?'Seasons':'Episodes',text='---\nType: '+kind+'\n---\n\n## '+heading+'\n';
    const s=section(kind,text,'<h2>'+heading+'</h2>',4);
    const episodes=gate<readonly Episode[]>(), progress=gate<ShowProgress>();
    const tv: TvPageDeps={app:s.m.app,episodes:()=>episodes.promise,progress:()=>progress.promise,cover:()=>'',isMobile:()=>false};
    try {
        pageRhythm({app:s.m.app,kindOf:()=>kind,tv:()=>tv} as unknown as PageRhythmDeps)(s.el,s.ctx);
        const root=s.el.querySelector('.library-ep-rows,.library-season-grid')!;
        expect(root).not.toBeNull();
        s.mark();
        episodes.resolve([ep]);progress.resolve({seasons:[{season:s.file as never,watched:0,total:1,done:false,episodes:[ep]}],watched:0,total:1,next:null});
        await vi.waitFor(()=>expect(s.el.querySelector('.library-ep-rows,.library-season-grid')).toBeNull());
        expect(root.querySelector('.library-ep-row,.library-season-card')).toBeNull();
        expect(s.el.textContent).toBe(heading);
        expect(s.m.writes).toEqual([]);
    } finally{s.clean();}
});
it('returns locally hidden generated TV guide Markdown when its implicit owner retires',async()=>{
    const generated=renderTvSeason({
        show:{id:1,name:'A show',poster:'',backdrop:''},showNoteLinkPath:'TV/A show',season:{season_number:1},targetStatus:'Planning',totalSeasons:1,
        seasonDetails:{season_number:1,episodes:[{episode_number:1,name:'The crossing',overview:'Fog at sea.'}]},
        meta:{firstAired:'',lastAired:'',network:'',creators:[],genres:[],totalSeasons:1,totalEpisodes:1,airingStatus:''}
    });
    const line=generated.split('\n').indexOf('### Episode 1: The crossing');
    expect(line).toBeGreaterThan(0);
    const s=section('tv-season',generated,'<h3>Episode 1: The crossing</h3>',line,line,{Type:'TV',Show:'A show',Season:1});
    try {
        pageRhythm({app:s.m.app,kindOf:()=> 'tv-season',tv:()=>({})} as unknown as PageRhythmDeps)(s.el,s.ctx);
        expect(s.el.hasClass('library-section-hidden')).toBe(true);
        s.mark(true);
        expect(s.el.hasClass('library-section-hidden')).toBe(false);
        expect(s.el.textContent).toBe('Episode 1: The crossing');
    } finally{s.clean();}
});
it('a revoked pending guide unhides only its own pane’s other generated Markdown sections',async()=>{
    const generated=renderTvSeason({
        show:{id:1,name:'A show',poster:'',backdrop:''},showNoteLinkPath:'TV/A show',season:{season_number:1},targetStatus:'Planning',totalSeasons:1,
        seasonDetails:{season_number:1,episodes:[{episode_number:1,name:'The crossing',overview:'Fog at sea.'}]},
        meta:{firstAired:'',lastAired:'',network:'',creators:[],genres:[],totalSeasons:1,totalEpisodes:1,airingStatus:''}
    });
    const lines=generated.split('\n'),line=lines.indexOf('### Episode 1: The crossing'),heading=lines.indexOf('## Episodes');
    expect(line).toBeGreaterThan(heading);
    const s=section('tv-season',generated,'<h3>Episode 1: The crossing</h3>',line,line,{Type:'TV',Show:'A show',Season:1});
    const guide=s.el.parentElement!.createDiv();guide.innerHTML='<h2>Episodes</h2>';
    const other=document.body.createDiv(),fragment=other.createDiv();fragment.innerHTML='<h3>Episode 1: The crossing</h3>';
    const otherView=Object.assign(new MarkdownView({} as WorkspaceLeaf),{file:s.file,containerEl:other,getMode:()=> 'preview',getViewData:()=>generated});
    Object.assign(s.m.raw.workspace,{getLeavesOfType:()=>[{view:s.view},{view:otherView}]});
    const pending=gate<readonly Episode[]>(),tv: TvPageDeps={app:s.m.app,episodes:()=>pending.promise,progress:async()=>({seasons:[],watched:0,total:0,next:null}),cover:()=>'',isMobile:()=>false};
    const process=pageRhythm({app:s.m.app,kindOf:()=> 'tv-season',tv:()=>tv} as unknown as PageRhythmDeps);
    try {
        process(s.el,s.ctx);
        process(fragment,s.ctx);
        process(guide,{...s.ctx,getSectionInfo:()=>({text:generated,lineStart:heading,lineEnd:heading})} as MarkdownPostProcessorContext);
        expect(s.el.hasClass('library-section-hidden')).toBe(true);
        expect(fragment.hasClass('library-section-hidden')).toBe(true);
        expect(guide.querySelector('.library-ep-rows')).not.toBeNull();
        s.mark();pending.resolve([ep]);
        await vi.waitFor(()=>expect(guide.querySelector('.library-ep-rows')).toBeNull());
        expect(s.el.hasClass('library-section-hidden')).toBe(false);
        expect(fragment.hasClass('library-section-hidden')).toBe(true);
    } finally {s.clean();}
});
it.each([true,false])('does not mount a delayed Wikipedia body or retry UI on an opted-in note (resolve: %s)',async resolve=>{
    const text='---\nType: movie\n---\n\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |\n';
    const s=section('movie',text,'<table><tbody><tr><td>Year</td><td>2020</td></tr></tbody></table>',6,8);
    const pending=gate<unknown>(), mountTitleWikipediaBody=vi.fn(), request=vi.fn();
    vi.mocked(loadChunk).mockImplementationOnce(()=>pending.promise as never);
    try {
        noteWidgets({app:s.m.app,kindOf:()=> 'movie',isMobile:()=>false,titleWikipedia:{
            app:s.m.app,kindOf:()=> 'movie',isMobile:()=>false,providers:()=>null,request,
            store:new HiddenStore({read:()=>({}),write:async()=>{}})
        }} as unknown as NoteWidgetDeps)(s.el,s.ctx);
        const row=s.el.querySelector('details.library-title-wiki')!;
        expect(row).not.toBeNull();
        row.querySelector('summary')!.click();
        expect(loadChunk).toHaveBeenCalledWith('title-wikipedia');
        s.mark();
        if(resolve)pending.resolve({mountTitleWikipediaBody});else pending.reject(Error('Delayed load failed'));
        await vi.waitFor(()=>expect(s.el.querySelector('.library-title-wiki')).toBeNull());
        expect(row.querySelector('.library-title-wiki-body')).toBeNull();
        expect(mountTitleWikipediaBody).not.toHaveBeenCalled();
        expect(request).not.toHaveBeenCalled();
    } finally{s.clean();}
});
