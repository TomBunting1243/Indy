import {afterEach,expect,it,vi} from 'vitest';
import type {MarkdownPostProcessorContext,Plugin,TFile} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {registerPlainMarkdown} from '../src/plugin-page-chrome';
import {registerLibraryBlocks} from '../src/library-blocks';
import type {ViewHost} from '../src/view-shim';
import {bindMediaCustomization,defaultCustomizationDraft,refreshMediaCustomization,storedMediaCustomization} from '../src/media-customization';
import {normalizeSettings} from '../src/settings-model';
import {setWidgetPreference} from '../src/widget-settings';

installObsidianDom();
const release:Array<()=>void>=[];
afterEach(()=>{release.splice(0).reverse().forEach(f=>f());document.body.replaceChildren();vi.restoreAllMocks();});

it('repaints retained native Live Preview fences in place only for their effective surface, with stale file and lifetime guards',()=>{
    const h=createMockApp(),settings=normalizeSettings({renderBlocks:true}),draft=defaultCustomizationDraft();
    const processor=vi.fn<Plugin['registerMarkdownCodeBlockProcessor']>();
    const plugin={app:h.app,settings,api:{},runtimeReady:true,register:(fn:()=>void)=>release.push(fn),
        readMediaFolderRevision:()=>({revision:1}),registerMarkdownCodeBlockProcessor:processor,
        refreshMediaPages:undefined as (()=>void)|undefined};
    Object.assign(h.app.workspace,{getLeavesOfType:()=>[]});
    const game='Library/Video Games/One.md',movie='Library/Movies/Two.md',season='Library/TV/Play/Play (Season 1).md',book='Library/Books/Book.md';
    const files=new Map([game,movie,season,book].map(path=>[path,h.addFile(path,'') as unknown as TFile]));
    Object.assign(h.raw.metadataCache,{getFileCache:(file:TFile)=>({frontmatter:file.path===game ? {Type:'game',sales_data:'one.json'}
        : file.path===book ? {Type:'book'} : file.path===movie ? {Type:'movie'} : {Type:'tv-season'}})});
    release.push(bindMediaCustomization(h.app,()=>settings));
    const refresh=registerLibraryBlocks(plugin as never,()=>true,{
        disposed:()=>false,ready:async()=>true,enabled:()=>settings.renderBlocks,
        runner:{run:vi.fn()} as never,heights:{} as never,hosts:new Set(),timings:[]
    });
    registerPlainMarkdown(plugin as never,{invalidate:vi.fn(),updatePresentation:vi.fn(),schedule:vi.fn()} as never,refresh);
    const mount=(path:string,view:string)=>{
        let entry:ViewHost|undefined;
        const addChild:MarkdownPostProcessorContext['addChild']=child=>{entry=child as ViewHost;};
        void processor.mock.calls[0][1]('view '+view,document.body.createDiv(),{sourcePath:path,frontmatter:{},addChild} as MarkdownPostProcessorContext);
        const child=entry!;
        const paint=vi.spyOn(child,'paint').mockResolvedValue(undefined);
        child.load();
        paint.mockClear();
        release.push(()=>child.unload());
        return {paint,child};
    };
    const chart=mount(movie,'media-chart'),sales=mount(game,'media-chart'),review=mount(season,'tv-episode-review {"n":1}');
    const hero=mount(book,'media-hero'),other=mount(movie,'media-lens');
    const all=[chart,sales,review,hero,other];
    const check=(expected:typeof all)=>{
        settings.mediaCustomization=storedMediaCustomization(draft);
        refreshMediaCustomization(h.app);
        plugin.refreshMediaPages?.();
        for(const host of all){
            expect(host.paint).toHaveBeenCalledTimes(expected.includes(host)?1:0);
            host.paint.mockClear();
        }
    };
    setWidgetPreference(draft.options,'movie','media-chart.dates','ends');
    check([chart]);
    setWidgetPreference(draft.options,'library','home.add',false);
    check([]);
    setWidgetPreference(draft.options,'book','header.banner',false);
    check([hero]);
    setWidgetPreference(draft.options,'tv-episode','episode-review.edit','icon');
    check([review]);
    Object.assign(draft,defaultCustomizationDraft());
    check([hero,review,chart]);
    setWidgetPreference(draft.options,'game','media-chart.series','first');
    check([sales]);
    review.child.unload();
    h.addFile(game,'replacement');
    expect(h.app.vault.getFileByPath(game)).not.toBe(files.get(game));
    setWidgetPreference(draft.options,'tv-episode','episode-review.edit','text');
    setWidgetPreference(draft.options,'game','media-chart.series',undefined);
    check([]);
    settings.renderBlocks=false;
    check([chart,hero,other]);
    setWidgetPreference(draft.options,'movie','media-chart.dates','ends');
    check([]);
    expect(h.writes).toEqual([]);
});
