import {afterEach,expect,it,vi} from 'vitest';
import {MarkdownView,type TFile,type WorkspaceLeaf} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {registerPlainMarkdown} from '../src/plugin-page-chrome';
import {bindMovieCustomization,refreshMovieCustomization} from '../src/movie-customization';
import {bindMediaCustomization,defaultCustomizationDraft,refreshMediaCustomization,moviePart,storedMediaCustomization} from '../src/media-customization';
import {normalizeSettings} from '../src/settings-model';
import {setWidgetPreference,widgetRevision} from '../src/widget-settings';

installObsidianDom();
const cleanup:Array<()=>void>=[];
afterEach(()=>{cleanup.splice(0).reverse().forEach(f=>f());document.body.replaceChildren();vi.restoreAllMocks();});

function setup(){
    const h=createMockApp(),draft=defaultCustomizationDraft();
    const roots={movie:{path:'Cinema'},book:{path:'Stories'}};
    const selection={version:1,paths:{movie:'Cinema',book:'Stories'}};
    const settings=normalizeSettings({mediaFolders:selection});
    const fixture=(kind:'movie'|'book')=>{
        const root=roots[kind],file=h.addFile(root.path+'/Night.md','---\nType: '+kind+'\n---\nMy draft') as unknown as TFile;
        Object.assign(file,{parent:root});
        const containerEl=document.body.createDiv(), rerender=vi.fn();
        const view=Object.assign(new MarkdownView({} as WorkspaceLeaf),{containerEl,file,getMode:()=>'preview',
            previewMode:{rerender,getScroll:()=>38,applyScroll:vi.fn()}});
        return {view,file,rerender};
    };
    const movie=fixture('movie'),book=fixture('book');
    Object.assign(h.raw.vault,{getFolderByPath:(path:string)=>Object.values(roots).find(f=>f.path===path)});
    Object.assign(h.raw.metadataCache,{getFileCache:(file:TFile)=>({frontmatter:{Type:file===movie.file?'movie':'book'}})});
    Object.assign(h.app.workspace,{getLeavesOfType:()=>[movie,book]});
    let confirmed=true;
    const bodies=vi.fn(),blocks=vi.fn(),header={invalidate:vi.fn<(fn:(path:string)=>boolean)=>void>(),schedule:vi.fn(),updatePresentation:vi.fn()};
    const plugin={app:h.app,settings,api:{},runtimeReady:true,register:(fn:()=>void)=>cleanup.push(fn),refreshNoteBodies:bodies,
        admitsBook:()=>true,index:{isReady:true,isScopedMember:()=>true},readMediaFolderRevision:()=>{
            if(!confirmed) throw Error('Unconfirmed');
            return {revision:1,selection};
        },refreshMediaPages:undefined as (()=>void)|undefined};
    cleanup.push(bindMovieCustomization(h.app,()=>settings.movieCustomization),bindMediaCustomization(h.app,()=>settings));
    registerPlainMarkdown(plugin as never,header as never,blocks);
    function sync(){
        settings.movieCustomization=moviePart(draft.profiles.movie);
        settings.mediaCustomization=storedMediaCustomization(draft);
        refreshMediaCustomization(h.app);
        refreshMovieCustomization(h.app);
        plugin.refreshMediaPages?.();
    }
    return {h,draft,sync,header,blocks,bodies,book,movie,settings,confirm:(ok:boolean)=>{confirmed=ok;}};
}

it('leaves both title panes alone on Home, collection, template, invisible property and Undo changes',()=>{
    const {h,draft,sync,header,blocks,bodies,movie,book}=setup();
    const before=widgetRevision(h.app,'movie');
    setWidgetPreference(draft.options,'library','home.total',false);
    sync();
    setWidgetPreference(draft.options,'all','hub-shelf.details',false);
    draft.profiles.game.template='{{title}}';
    draft.profiles.movie.template='Watch {{title}}';
    draft.profiles.book.template='Read {{title}}';
    draft.profiles.movie.fields.push({id:'guest',key:'Guest',type:'text',ask:true,show:false});
    sync();
    expect(widgetRevision(h.app,'movie')).toBe(before);
    Object.assign(draft,defaultCustomizationDraft());
    sync();
    expect(movie.rerender).not.toHaveBeenCalled();
    expect(book.rerender).not.toHaveBeenCalled();
    expect(header.invalidate).not.toHaveBeenCalled();
    expect(blocks).not.toHaveBeenCalled();
    expect(bodies).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it('updates just the affected body, and defers during an unresolved settings snapshot',()=>{
    const {h,draft,sync,header,blocks,bodies,movie,book,confirm}=setup();
    draft.profiles.book.facts.push('author');
    confirm(false);
    sync();
    expect(bodies).not.toHaveBeenCalled();
    expect(book.rerender).not.toHaveBeenCalled();
    confirm(true);
    sync();
    expect(bodies.mock.calls).toEqual([[new Set(['book'])]]);
    expect(book.rerender).toHaveBeenCalledOnce();
    expect(book.view.previewMode.applyScroll).toHaveBeenCalledWith(38);
    expect(movie.rerender).not.toHaveBeenCalled();
    expect(header.invalidate).not.toHaveBeenCalled();
    expect(blocks).not.toHaveBeenCalled();
    sync();
    expect(book.rerender).toHaveBeenCalledOnce();
    expect(h.writes).toEqual([]);
});

it('updates eligible header owners when shared settings change without disturbing bodies or explicit overrides',()=>{
    const {h,draft,sync,header,blocks,bodies,movie,book}=setup();
    const original=widgetRevision(h.app,'book');
    setWidgetPreference(draft.options,'book','header.cover',true);
    sync();
    setWidgetPreference(draft.options,'all','header.cover',false);
    sync();
    expect(header.invalidate).toHaveBeenCalledOnce();
    const match=header.invalidate.mock.calls[0][0];
    expect(match(movie.file.path)).toBe(true);
    expect(match(book.file.path)).toBe(false);
    expect(widgetRevision(h.app,'book')).toBe(original);
    expect(book.rerender).not.toHaveBeenCalled();
    expect(movie.rerender).not.toHaveBeenCalled();
    expect(blocks).not.toHaveBeenCalled();
    expect(bodies).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it.each(['stats','summary'])('refreshes the retained header owning %s on Save and Undo',which=>{
    const {h,draft,sync,header,blocks,bodies,movie,book}=setup();
    const stats=which==='stats';
    const owner=stats?book:movie,other=stats?movie:book;
    for(const undo of [false,true]) {
        if(stats) setWidgetPreference(draft.options,'book','highlight-actions.stats',undo?undefined:false);
        else setWidgetPreference(draft.options,'movie','summary.length',undo?undefined:'short');
        sync();
        const match=header.invalidate.mock.calls.at(-1)?.[0];
        expect(match?.(owner.file.path)).toBe(true);
        expect(match?.(other.file.path)).toBe(false);
    }
    expect(header.invalidate).toHaveBeenCalledTimes(2);
    expect(other.rerender).not.toHaveBeenCalled();
    expect(owner.rerender).toHaveBeenCalledTimes(stats?0:2);
    expect(bodies.mock.calls).toEqual(stats?[]:[[new Set(['movie'])],[new Set(['movie'])]]);
    expect(blocks.mock.calls).toEqual(stats?[[new Set(['book-header'])],[new Set(['book-header'])]]:[]);
    expect(h.writes).toEqual([]);
});

it('refreshes season rows for episode review choices but keeps independent episode navigation local',()=>{
    const {h,draft,sync,header,bodies,movie,book}=setup();
    setWidgetPreference(draft.options,'tv-episode','episode-review.grade',false);
    sync();
    setWidgetPreference(draft.options,'tv-episode','in-season.next',false);
    sync();
    expect(bodies.mock.calls).toEqual([[new Set(['tv-season','tv-episode'])],[new Set(['tv-episode'])]]);
    expect(header.invalidate).not.toHaveBeenCalled();
    expect(movie.rerender).not.toHaveBeenCalled();
    expect(book.rerender).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it('keeps TV bodies mounted on status renames, including a selected status fact',()=>{
    const {draft,sync,header,bodies}=setup();
    draft.profiles['tv-show'].labels.Watching='On now';
    sync();
    expect(header.invalidate).toHaveBeenCalledOnce();
    expect(bodies).not.toHaveBeenCalled();
    draft.profiles['tv-show'].facts.push('status.label');
    sync();
    draft.profiles['tv-show'].labels.Watching='Watching';
    sync();
    expect(bodies.mock.calls).toEqual([[new Set(['tv-show'])]]);
});
