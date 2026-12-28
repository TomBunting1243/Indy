import {expect, it} from 'vitest';
import {stockTemplate} from '../src/document-template';
import {bindDocumentDefaults, type DocumentDefaults} from '../src/document-defaults';
import {reviewMoviesForList} from '../src/list-add-movies';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {readMovieWriting} from '../src/movie-custom-document';
import {bindMovieCustomization, defaultMovieCustomization} from '../src/movie-customization';
import {createMockApp, TFile, TFolder} from './obsidian-mock';

function fixture() {
    const f = createMockApp(), folder = new TFolder('Cinema');
    f.files.set(folder.path,folder);
    const settings = {config:defaultMovieCustomization(), layout:{} as DocumentDefaults, plain:false, grade:true};
    settings.config.template = 'Original {{status.label}} · {{queue_position}}';
    settings.config.labels.Queue = 'Next';
    settings.config.fields = [{id:'seat',key:'Seat code',ask:true,show:true,type:'text'}];
    bindMovieCustomization(f.app,()=>settings.config);
    bindDocumentDefaults(f.app,()=>settings.layout,()=>settings.plain,()=>settings.grade);
    const create = f.raw.vault.create;
    Object.assign(f.raw.vault,{
        configDir:'.obsidian',getFolderByPath:(path:string)=>f.files.get(path),
        create:async (path:string,content:string)=>{
            const file=await create(path,content);
            folder.children.push(file);
            return file;
        },
        readBinary:async (file:TFile)=>new TextEncoder().encode(f.texts.get(file.path)).buffer,
    });
    Object.assign(f.raw.metadataCache,{resolvedLinks:{},unresolvedLinks:{},
        getFileCache:(file:TFile)=>({frontmatter:splitMediaFrontmatter(f.texts.get(file.path)!).fm})});
    Object.assign(f.raw.fileManager,{trashFile:async(file:TFile)=>{
        f.files.delete(file.path);
        f.texts.delete(file.path);
        folder.children=folder.children.filter(item=>item!==file);
    }});
    const find=()=>reviewMoviesForList(f.app,()=>({selection:{version:1,paths:{movie:folder.path}},revision:0}),()=>true,()=>true);
    const requests=['North','South'].map((title,i)=>({metadata:{title,id:100+i},status:'Queue',today:'2026-12-26'}));
    return {...f,settings,find,requests};
}

it.each(['template','label','field','layout','plain','grade'])('refuses a Movie list if %s changed since Find, before creating any title',async change=>{
    const f=fixture(), review=await f.find(), {settings}=f;
    // The provider details step separates Find from the first call to the production writer.
    if(change==='template')settings.config.template='Replacement {{title}}';
    if(change==='label')settings.config.labels.Queue='Soon';
    if(change==='field')settings.config.fields[0].key='Balcony';
    if(change==='layout')settings.layout.movie={version:1,revision:1,body:stockTemplate('movie')};
    if(change==='plain')settings.plain=true;
    if(change==='grade')settings.grade=false;
    await expect(review.add(f.requests,'Add titles',()=>{})).rejects.toThrow('Movie settings changed · find titles again');
    expect(f.writes).toEqual([]);
});

it('uses the newly reviewed profile for the whole list, skips questions and retains exact Undo after later changes',async()=>{
    const f=fixture(), stale=await f.find();
    f.settings.config.template='Revised {{status.label}} · {{queue_position}}';
    await expect(stale.add(f.requests,'Add titles',()=>{})).rejects.toThrow(/Movie settings changed/u);
    const fresh=await f.find();
    const result=await fresh.add(f.requests,'Add titles',()=>{});
    expect(result.files).toHaveLength(2);
    for(const [i,file] of result.files.entries()){
        const text=f.texts.get(file.path)!;
        expect(readMovieWriting(text)).toBe('Revised Next · '+(i+1));
        const {fm}=splitMediaFrontmatter(text);
        expect(fm.Status).toBe('Queue');
        expect(fm).not.toHaveProperty('Seat code');
    }
    f.settings.config.template='Another revision';
    await result.undo();
    expect(f.texts.size).toBe(0);
});
