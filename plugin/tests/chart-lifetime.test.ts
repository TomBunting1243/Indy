import {afterEach, expect, it, vi} from 'vitest';
import {MarkdownView, type MarkdownPostProcessorContext, type Plugin, type TFile, type WorkspaceLeaf} from 'obsidian';
import {registerLibraryBlocks} from '../src/library-blocks';
import {BlockHeights, type ViewHost} from '../src/view-shim';
import {refreshViewsThatNeedUs} from '../src/quiet-processors';
import {bindMediaCustomization, refreshMediaCustomization} from '../src/media-customization';
import {normalizeSettings} from '../src/settings-model';
import LibraryPlugin from '../src/main';
import {startCore} from '../src/plugin-core';
import {createMockApp, installObsidianDom, TFolder} from './obsidian-mock';

installObsidianDom();
const cleanup: Array<()=>void> = [];
afterEach(()=>{
    cleanup.splice(0).reverse().forEach(fn=>fn());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

it.each(['no reload','reload','pending read'])('restores the Movie fence when Reading resumes after Live Preview customization (%s)',async scenario=>{
    const reload=scenario!=='no reload',pending=scenario==='pending read';
    const h=createMockApp(), {app}=h;
    const text='\x60\x60\x60library\nview media-chart\n\x60\x60\x60\n';
    const folder=new TFolder('Library/Movies');
    h.files.set(folder.path,folder);
    Object.assign(h.raw.vault,{configDir:'.obsidian',getFolderByPath:(path:string)=>h.files.get(path)});
    Object.assign(h.raw.metadataCache,{on:h.raw.vault.on,offref:h.raw.vault.offref});
    const file=h.addFile('Library/Movies/Paper Matinee.md',text) as unknown as TFile;
    h.raw.metadataCache.getFileCache=()=>({frontmatter:{Type:'movie',box_office_data:'Figures/movie.json'}});
    const figures={totals:{worldwide:819,domestic:427,as_of:'2022-04-08'},weekly:[
        {weekend_ending:'2022-04-01',domestic_cumulative:100,domestic_weekend:72,worldwide_cumulative:188},
        {weekend_ending:'2022-04-08',domestic_cumulative:427,domestic_weekend:92,worldwide_cumulative:819}
    ]};
    const json=h.addFile('Figures/movie.json',JSON.stringify(figures));
    const read=h.raw.vault.read;
    let pause=false,releaseRead:(()=>void)|undefined;
    h.raw.vault.read=async target=>{
        if(target===json && pause){
            pause=false;
            await new Promise<void>(resolve=>{releaseRead=resolve;});
        }
        return read(target);
    };
    const containerEl=document.body.createDiv();
    const reading=containerEl.createDiv({cls:'markdown-reading-view'});
    const live=containerEl.createDiv({cls:'markdown-source-view'});
    const old=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'appendText');
    Object.defineProperty(HTMLElement.prototype,'appendText',{configurable:true,value:HTMLElement.prototype.append});
    cleanup.push(()=>{if(old)Object.defineProperty(HTMLElement.prototype,'appendText',old);else Reflect.deleteProperty(HTMLElement.prototype,'appendText');});
    vi.spyOn(Element.prototype,'clientWidth','get').mockImplementation(function(this:Element){return this.isConnected&&!this.closest('[hidden]')?700:0;});
    const observers=new Map<Element,()=>void>();
    vi.stubGlobal('ResizeObserver',class {
        private target?:Element;
        constructor(private readonly fire:()=>void){}
        observe(el:Element){this.target=el;observers.set(el,this.fire);}
        disconnect(){if(this.target)observers.delete(this.target);}
    });
    const layout=()=>{for(const [el,fire] of observers)if(el.isConnected)fire();};
    let settings=normalizeSettings({renderBlocks:true});
    const needs=(source:string)=>source.includes('view media-chart');
    let plain=false;
    const enable=()=>{
        const hosts=new Set<ViewHost>();
        const processor=vi.fn<Plugin['registerMarkdownCodeBlockProcessor']>();
        const release=bindMediaCustomization(app,()=>settings);
        const plugin=new LibraryPlugin(app,{id:'jack-library',name:'Library',version:'0.0.0',
            minAppVersion:'1.11.4',author:'Test',description:'Synthetic'});
        Object.assign(plugin,{addSettingTab:vi.fn(),addCommand:vi.fn(),registerMarkdownCodeBlockProcessor:processor,
            runtimeReady:true,readyPromise:Promise.resolve(true),
            readMediaFolderRevision:()=>({revision:1,selection:{version:1,paths:{movie:folder.path}}})});
        const {bridge,modules}=startCore(plugin);
        const runner=plugin.runner;
        const refresh=registerLibraryBlocks(plugin,needs,{
            disposed:()=>plugin.disposed,ready:async()=>true,enabled:()=>settings.renderBlocks,plainMarkdown:()=>plain,runner,
            heights:new BlockHeights(),hosts,timings:[]
        });
        const mount=(pane:HTMLElement,source='view media-chart')=>{
            pane.replaceChildren();
            const el=pane.createDiv({cls:'block-language-library'});
            const addChild:MarkdownPostProcessorContext['addChild']=child=>child.load();
            void processor.mock.calls[0][1](source,el,{sourcePath:file.path,frontmatter:{},addChild} as MarkdownPostProcessorContext);
        };
        // Match main.ts teardown. Obsidian can keep the inactive Reading DOM after the plugin releases its children.
        const disable=()=>{
            if(plugin.disposed)return;
            plugin.disposed=true;
            for(const host of hosts)host.unload();
            runner.clear();
            bridge.dispose();
            plugin.index.dispose();
            modules.clear();
            plugin.unload();
            release();
        };
        cleanup.push(disable);
        return {mount,refresh,disable,hosts};
    };
    let owner=enable();
    let source=false;
    const rerender=vi.fn(()=>owner.mount(reading));
    const view=Object.assign(new MarkdownView({} as WorkspaceLeaf),{containerEl,file,getMode:()=>reading.hidden?'source':'preview',
        previewMode:{containerEl:reading,rerender},getState:()=>({source}),getViewData:()=>text});
    Object.assign(app.workspace,{getLeavesOfType:()=>[{view}]});
    const lines=(pane:HTMLElement)=>pane.querySelectorAll('.library-chart-plot path.lc-line').length;
    const alias=document.createElement('div');
    owner.mount(alias,'view Resources/Views/media-chart');
    expect(alias.querySelector('pre code')?.textContent).toBe('view Resources/Views/media-chart');
    expect(owner.hosts.size).toBe(0);
    owner.mount(reading);
    await vi.waitFor(()=>expect(lines(reading)).toBe(2));
    reading.hidden=true;
    owner.mount(live);
    await vi.waitFor(()=>expect(lines(live)).toBe(2));
    settings=normalizeSettings({renderBlocks:true,mediaCustomization:{version:1,options:{movie:{'media-chart.dates':'ends'}}}});
    refreshMediaCustomization(app);
    pause=pending;
    owner.refresh(new Set(['movie-chart']));
    await vi.waitFor(()=>expect(live.querySelector('.library-chart summary')?.textContent).toBe('Chart values'));
    expect(lines(live)).toBe(2);
    if(pending){
        expect(releaseRead).toBeTypeOf('function');
        expect(reading.querySelector('.library-chart')).not.toBeNull();
    }else{
        expect(reading.textContent).toContain('$819');
        expect(reading.querySelector('summary')?.textContent).toBe('Chart values');
    }
    expect(lines(reading)).toBe(0);
    if(reload){
        owner.disable();
        if(pending){
            releaseRead!();
            await vi.waitFor(()=>expect(reading.querySelector('.library-chart')).toBeNull());
            expect(reading.querySelector('pre')).toBeNull();
        }
        expect(owner.hosts.size).toBe(0);
        expect(observers.size).toBe(0);
        // The quiet processor unregister and startup requests can share an idle turn while Live Preview is active.
        const idle: Array<()=>void>=[];
        vi.stubGlobal('requestIdleCallback',(fn:()=>void)=>idle.push(fn));
        const flush=async(unloading=false)=>{
            refreshViewsThatNeedUs(app,needs,()=>false,unloading);
            expect(idle).toHaveLength(1);
            idle.shift()!();
            await new Promise(resolve=>setTimeout(resolve,0));
        };
        owner=enable();
        owner.mount(live);
        await flush(true);
        expect(rerender).not.toHaveBeenCalled();
        source=true;
        await flush();
        source=false;
        settings.renderBlocks=false;
        await flush();
        settings.renderBlocks=true;
        plain=true;
        await flush();
        plain=false;
        if(pending){
            const wrapper=reading.querySelector<HTMLElement>('.block-language-library > div')!;
            expect(wrapper.childNodes.length).toBe(0);
            const literal=wrapper.createEl('pre');
            literal.createEl('code',{text:'view media-chart'});
            await flush();
            literal.remove();
            const empty=wrapper.cloneNode(false);
            wrapper.replaceWith(empty);
            await flush();
            empty.parentNode!.replaceChild(wrapper,empty);
        }
        const original=h.files.get(file.path)!;
        h.addFile(file.path,text);
        await flush();
        h.files.set(file.path,original);
        expect(rerender).not.toHaveBeenCalled();
        refreshViewsThatNeedUs(app,needs,()=>false,true);
        await flush();
        expect(rerender).toHaveBeenCalledExactlyOnceWith(true);
        await flush();
        expect(rerender).toHaveBeenCalledOnce();
        expect(lines(live)).toBe(2);
    }
    live.hidden=true;
    reading.hidden=false;
    h.emit('layout-change');
    await vi.waitFor(()=>{layout();expect(lines(reading)).toBe(2);});
    expect([...reading.querySelectorAll('.lc-axis')].slice(3).map(el=>el.textContent)).toEqual(['1 Apr 2022','8 Apr 2022']);
    expect([...owner.hosts].some(host=>reading.contains(host.containerEl))).toBe(true);
    expect(h.writes).toEqual([]);
});
