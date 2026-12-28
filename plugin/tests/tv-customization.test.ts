import {createRequire} from 'node:module';
import {expect, it, vi} from 'vitest';
import {bindDocumentDefaults, type DocumentDefaults} from '../src/document-defaults';
import {bindMediaCustomization, defaultCustomizationDraft, refreshMediaCustomization, storedMediaCustomization} from '../src/media-customization';
import {readTitleWriting} from '../src/movie-custom-document';
import {DEFAULT_SETTINGS} from '../src/settings';
import {movieWritingStamp} from '../src/movie-writing-marker';
import {tvGuideDiff} from '../src/tv-writer-core';
import {reviewTvForList} from '../src/tv-list-review';
import {createTvAddHost} from '../src/tv-add-host';
import {createTvScopedImportPort, type TvImportResult} from '../src/list-add-tv';
import {editMediaFrontmatter, splitMediaFrontmatter} from '../src/media-frontmatter';
import {statusMirrors} from '../src/status-change-core';
import {createMockApp, MarkdownView, TFolder, type TFile} from './obsidian-mock';

const requireVendor = createRequire(import.meta.url);
const importer = requireVendor('../vendor/add-media/tvAddShowByStatus.js') as {
    importShowsToStatus(tp:unknown,status:string,shows:unknown[],options:unknown):Promise<TvImportResult>;
};
const show = {id:17,name:'Tide',year:'2025'};
const other = {id:18,name:'Pier',year:'2025'};

function fixture(root = 'Media/Series', plain = false) {
    const h = createMockApp(), defaults: DocumentDefaults = {};
    bindDocumentDefaults(h.app, () => defaults, () => plain);
    const settings = structuredClone(DEFAULT_SETTINGS), draft = defaultCustomizationDraft();
    const series = draft.profiles['tv-show'], season = draft.profiles['tv-season'];
    series.template = '## My week\n\n{{ network }} · {{ created_by }} · {{ status.label }}';
    series.after = 'seasons';
    series.labels.Queue = 'Weekend';
    season.template = '## Season notebook\n\nSeason {{ season }} · {{ episodes }} episodes';
    season.after = 'episodes';
    settings.mediaCustomization = storedMediaCustomization(draft);
    bindMediaCustomization(h.app,()=>settings);
    function refresh() {
        settings.mediaCustomization = storedMediaCustomization(draft);
        refreshMediaCustomization(h.app);
    }
    const folder = new TFolder(root);
    h.files.set(root,folder);
    Object.assign(h.raw.vault,{configDir:'.obsidian',getFolderByPath:(path:string)=>h.files.get(path) ?? null});
    Object.assign(h.raw.vault.adapter,{list:async()=>({files:[], folders:[]})});
    Object.assign(h.raw.fileManager,{trashFile:async(file:TFile)=>{h.files.delete(file.path);h.texts.delete(file.path);}});
    const tmdb = {
        request:vi.fn(async(path:string)=>({id:Number(path.slice(3)),first_air_date:'2025-01-02',networks:[{name:'ABC'}],
            created_by:[{name:'Lee, Jo'}], number_of_seasons:2, number_of_episodes:2,
            seasons:[0,1,2].map(season_number=>({season_number,episode_count:1}))})),
        season:vi.fn(async(show_id:number,season_number:number)=>({show_id,season_number,episodes:[
            {episode_number:1,season_number,show_id,name:'Arrival',overview:'A train arrives.'},
        ]})),
    };
    const tp = {app:h.app,date:{now:()=> '2026-12-26'},user:{
        statusMirrors, editMediaFrontmatter, mediaNoteCreationSchema:requireVendor('../vendor/add-media/mediaNoteCreationSchema.js'),
        tvSeasonFolderNotes:()=>({resolveSeasonFileName:(_:string,name:string,n:number)=>name+' (Season '+n+')'}),
        libraryNoteShape:requireVendor('../vendor/add-media/libraryNoteShape.js'),addProviders:()=>({tmdb}),
    }};
    const read = () => ({revision:1,selection:{version:1 as const,paths:{tv:root}}});
    const host = createTvAddHost(h.app,h.app,read,()=>true);
    const port = createTvScopedImportPort(h.app,read);
    const run = (shows = [show], scopedImport = port) => importer.importShowsToStatus(tp,'Queue',shows,{scopedImport});
    return {...h, root, series, season, refresh, defaults, tmdb, read, host, port, run};
}

it('rejects an invalid Show template before creating season folders or notes', async()=>{
    const f=fixture();
    f.defaults['tv-show']={version:1,revision:1,body:'{{ block:unknown }}'};
    const result=await f.run([show],createTvScopedImportPort(f.app,f.read));
    expect(result.failures).toHaveLength(1);
    expect(f.writes).toEqual([]);
});

it('checks every show and validates each child identity before any batch writes', async()=>{
    const f=fixture(), season=f.tmdb.season.getMockImplementation()!;
    f.tmdb.season.mockImplementation(async(id,n)=>({...await season(id,n),show_id:id===other.id && n===2 ? 999 : id}));
    const result=await f.run([show,other]);
    expect(result.failures?.[0].message).toContain('identity mismatch');
    expect(f.writes).toEqual([]);
});

it('refuses changed Season settings between picker confirmation and the queued import',async()=>{
    const f=fixture(), port=f.host.confirm([show]);
    f.defaults['tv-season']={version:1,revision:1,body:'{{ block:unknown }}'};
    const result=await f.run([show],port);
    expect(result.failures?.[0].message).toContain('settings changed');
    expect(f.tmdb.request).not.toHaveBeenCalled();
    expect(f.writes).toEqual([]);
});

it.each([['Library/TV',false],['Media/Series',true]] as const)('prepares and undoes two shows and four seasons under %s',async(root,plain)=>{
    const f=fixture(root,plain);
    const result=await f.run([show,other]);
    expect(result.failures).toEqual([]);
    expect(result.files).toHaveLength(2);
    expect(f.texts.size).toBe(6);
    expect(f.tmdb.season.mock.calls).toEqual([[17,1],[17,2],[18,1],[18,2]]);
    for (const [path,text] of f.texts) {
        expect(path.startsWith(root+'/')).toBe(true);
        const {fm}=splitMediaFrontmatter(text), series=fm.Series===true;
        expect(fm.Status).toBe(series?'Queue':'Planning');
        if (plain) expect(text).not.toContain('```library');
        const writing=readTitleWriting(series?'tv-show':'tv-season',text,path);
        if (series) expect(writing).toContain('ABC · Lee, Jo · Weekend');
        else expect(writing).toContain('Season '+String(fm.Season)+' · 1 episodes');
    }
    f.series.template='Changed after creation';
    f.refresh();
    await result.undo();
    expect(f.texts.size).toBe(0);
});

it('expires list and manual reviews before writes if Show writing changes',async()=>{
    const f=fixture();
    const review=await reviewTvForList(f.app,{readSelection:f.read,active:()=>true,importShows:vi.fn()},()=>true);
    const saved=review.confirm([{show}],()=>true);
    const manual=f.host.manual('Low water','Queue');
    f.series.template='New question';
    f.refresh();
    expect(saved.checkBeforeQueue).toThrow('settings changed');
    expect((await manual.run()).failures?.[0].message).toContain('settings changed');
    expect(f.writes).toEqual([]);
});

it('applies the new metadata without regenerating personal writing and restores all prior bytes',async()=>{
    const f=fixture(), added=await f.run();
    expect(added.failures).toEqual([]);
    const [file]=added.files, path=file.path;
    const personal=f.texts.get(path)!.replace('## My week','## My week\n\nI changed this.').replace('Type: tv','Type: tv\nCustom: 10 # personal');
    f.texts.set(path,personal);
    const previous=new Map(f.texts);
    const request=f.tmdb.request.getMockImplementation()!;
    f.tmdb.request.mockImplementation(async url=>({...await request(url),networks:[{name:'New channel'}]}));
    f.series.template='Not for existing notes';
    f.refresh();
    const updated=await f.run([show],createTvScopedImportPort(f.app,f.read));
    expect(updated.failures).toEqual([]);
    const text=f.texts.get(path)!;
    expect(splitMediaFrontmatter(text).body).toBe(splitMediaFrontmatter(personal).body);
    expect(splitMediaFrontmatter(text).fm.Network).toBe('New channel');
    expect(text).toContain('Custom: 10 # personal');
    await updated.undo();
    expect(f.texts).toEqual(previous);
});

it('rolls back the first season if writing changes while the vault acknowledges it',async()=>{
    const f=fixture(), create=f.raw.vault.create;
    vi.spyOn(f.raw.vault,'create').mockImplementationOnce(async(path,text)=>{
        const file=await create(path,text);
        f.season.template='New writing';f.refresh();
        return file;
    });
    const result=await f.run();
    expect(result.failures?.[0].message).toContain('settings changed');
    expect(f.writes.filter(w=>w.operation==='create')).toHaveLength(1);
    expect(f.texts.size).toBe(0);
    expect(result.hasPartialWrites).toBe(false);
});

it('refuses Undo and metadata updates while a peer pane holds unsaved personal writing',async()=>{
    const f=fixture(), result=await f.run();
    expect(result.failures).toEqual([]);
    const [file]=result.files, before=new Map(f.texts);
    const view=Object.assign(new MarkdownView(),{file,getMode:()=> 'source',editor:{getValue:()=> 'Unsaved writing'}});
    vi.spyOn(f.app.workspace,'getLeavesOfType').mockReturnValue([{view}] as unknown as ReturnType<typeof f.app.workspace.getLeavesOfType>);
    const update=await f.run();
    expect(update.failures).toHaveLength(1);
    await expect(result.undo()).rejects.toThrow('newer edits');
    expect(f.texts).toEqual(before);
});

it('updates the real guide and leaves an edited personal example byte-identical',async()=>{
    const f=fixture('Media/Series',true), added=await f.run();
    expect(added.failures).toEqual([]);
    const [path,source]=[...f.texts].find(([,text])=>text.includes('## Season notebook'))!;
    const copy='## Episodes\n### Episode 1: Arrival\n\n> [!success] **Arrival**\n> *TBA*\n> My words.';
    const content=source.replace('## Season notebook',copy);
    const fresh=source.replaceAll('Arrival','Departure');
    const plan=tvGuideDiff([{path,content}],[{path,content:fresh}]);
    expect(plan.documents[0]?.content).toBe(fresh.replace('## Season notebook',copy));
});

it('does not treat writing as a guide after its slot delimiters have been deleted',()=>{
    const path='Tide (Season 1).md';
    const content='---\nType: tv-season\n---\n## Episodes\n### Episode 1: Arrival\n\n> [!success] **Arrival**\n> *TBA*\n> My words.\n\n## Notes\n\n'+movieWritingStamp+'0123456789abcdef -->\n\n';
    const fresh=content.split('## Notes')[0].replaceAll('Arrival','Departure');
    expect(tvGuideDiff([{path,content}],[{path,content:fresh}]).documents).toEqual([]);
});

it('keeps manual creation scoped to the Show profile even if Season settings change',async()=>{
    const f=fixture(), create=f.raw.vault.create;
    Object.assign(f.raw.vault,{readBinary:async(file:TFile)=>new TextEncoder().encode(f.texts.get(file.path)).buffer});
    vi.spyOn(f.raw.vault,'create').mockImplementation(async(path,text)=>{
        const file=await create(path,text);
        file.parent!.children.push(file);
        return file;
    });
    f.series.template='## Weekly notes\n\n{{ title }} · {{ status.label }}';
    f.refresh();
    const manual=f.host.manual('Low water','Queue');
    f.season.template='Season change only';
    f.refresh();
    const result=await manual.run();
    expect(result.failures).toEqual([]);
    expect(readTitleWriting('tv-show',f.texts.get(manual.path)!,manual.path)).toContain('Low water · Weekend');
    expect(f.tmdb.request).not.toHaveBeenCalled();
    await result.undo();
    expect(f.texts.size).toBe(0);
});

it('never creates an Episode via a show name that looks like an episode code',async()=>{
    const f=fixture();
    const result=await f.run([{...show,name:'Tide - S01E01 - Arrival'}]);
    expect(result.failures).toHaveLength(1);
    expect(f.writes).toEqual([]);
});
