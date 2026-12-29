import {it,expect,vi} from 'vitest';
import type {TFile as Note} from 'obsidian';
import type LibraryPlugin from '../src/main';
import {createMockApp,MarkdownView,TFolder,type TFile} from './obsidian-mock';
import {defaultTitleProfile} from '../src/media-customization';
import {DEFAULT_SETTINGS} from '../src/settings';
import {captureTitlePreview,titlePreviewChoices} from '../src/title-preview';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {noteLines} from '../src/page-rhythm';

const book='---\nType: book\nTitle: Ferry\nPages: 328\nCurrent Page: 96\nBook Schema Version: 1\nPrivate: never copy\n---\n';
const path='Library/Books/Ferry.md';
const show='---\nType: tv\nSeries: true\nTitle: High tide\nNetwork: Coast\ntmdb_id: 17\n---\n';
const child='---\nType: tv-season\nTitle: Opening\nShow: "[[Library/TV/Tide|Not the name]]"\nSeason: 1/2\nNetwork: Local\n---\n';
const staying=()=>true;
function host() {
    const m=createMockApp();
    for(const folder of ['Library/Books','Library/TV','Library/Movies','Library/Video Games','Library/Books/A','Library/Books/B'])
        m.files.set(folder,new TFolder(folder));
    const metadata=new Map<TFile,Record<string,unknown>>();
    const binary=vi.fn(async(file:TFile)=>new TextEncoder().encode(m.texts.get(file.path)).buffer);
    Object.assign(m.raw.vault,{getFolderByPath:(s:string)=>m.files.get(s),configDir:'.obsidian',readBinary:binary});
    const cache=vi.fn((file:TFile)=>({frontmatter:metadata.get(file)}));
    Object.assign(m.raw.metadataCache,{getFileCache:cache,on:m.raw.vault.on,offref:m.raw.vault.offref});
    const revision={revision:1};
    const plugin={app:m.app,index:{isReady:true,isMediaPending:()=>false},runtimeReady:true,settings:structuredClone(DEFAULT_SETTINGS),
        readMediaFolderRevision:()=>revision} as unknown as LibraryPlugin;
    const add=(name=path,text=book)=>{
        const file=m.addFile(name,text);
        file.stat.size=new TextEncoder().encode(text).length;
        metadata.set(file,splitMediaFrontmatter(text).fm);
        return file as unknown as Note;
    };
    return {...m,plugin,add,cache,binary,revision};
}

it('distinguishes final display names with the shortest safe folder hint inside the selected folder',()=>{
    const h=host();
    for(const branch of ['Club A','Club B','Club C']){
        const folder='Library/Books/'+branch+'/2026';
        h.files.set(folder,new TFolder(folder));
        h.add(folder+'/'+(branch==='Club C'?'Other':'Ferry')+'.md');
    }
    for(const branch of ['A','B']) h.add('Library/Books/'+branch+'/[[hidden '+branch+']].md');
    const choices=titlePreviewChoices(h.plugin,'book');
    expect(choices.map(c=>[c.label,c.hint])).toEqual([['Untitled','A'],['Untitled','B'],['Ferry','Club A'],['Ferry','Club B'],['Other','']]);
    expect(h.binary).not.toHaveBeenCalled();
});

it('keeps indistinguishable unsafe folder names and paths out of numbered hints',()=>{
    const h=host();
    for(const branch of ['[[private A]]','[[private B]]','#1']){
        const folder='Library/Books/'+branch;
        h.files.set(folder,new TFolder(folder));
        h.add(folder+'/Ferry.md');
    }
    const choices=titlePreviewChoices(h.plugin,'book');
    expect(choices.map(c=>c.hint).sort()).toEqual(['#1','#2','#3']);
    expect(choices.find(c=>c.file.parent?.name==='#1')?.hint).toBe('#1');
    expect(h.binary).not.toHaveBeenCalled();
});

it('lists only eligible metadata, preserves scope and duplicate identities, and never opens the inactive title',async()=>{
    const h=host(), a=h.add('Library/Books/A/Ferry.md'), b=h.add('Library/Books/B/Ferry.md');
    const outside=h.add('Elsewhere/Ferry.md');
    h.add('Library/Books/Wrong.md',book.replace('Type: book','Type: movie'));
    const choices=titlePreviewChoices(h.plugin,'book');
    expect(choices.map(c=>c.hint)).toEqual(['A','B']);
    expect(choices.map(c=>c.file)).toEqual([a,b]);
    expect(h.cache).not.toHaveBeenCalledWith(outside);
    expect(h.binary).not.toHaveBeenCalled();
    await expect(captureTitlePreview(h.plugin,'book',outside,staying)).rejects.toThrow();
    expect(h.binary).not.toHaveBeenCalled();
    const result=await captureTitlePreview(h.plugin,'book',b,staying);
    expect(result.label).toBe('Ferry');
    expect(h.binary.mock.calls).toEqual([[b]]);
    expect(h.opened).toEqual([]);
    h.add(b.path);
    expect(choices[1].current()).toBe(false);
    expect(result.current()).toBe(false);
    expect(h.writes).toEqual([]);
});

it('reuses one saved book image for the draft and property preview, including v1 identity, table ownership and release',async()=>{
    const h=host(),p=defaultTitleProfile('book');
    const active=noteLines('an existing page');
    const file=h.add(path,book+'## Notes\n\nPrivate writing\n\n## Details\n\n| Property | Value |\n| --- | --- |\n| Pages | 328 |\n');
    const previous=JSON.stringify(h.plugin.settings);
    const view=await captureTitlePreview(h.plugin,'book',file,staying);
    p.facts=['current_page','pages'];
    expect(view.field(p,'remaining_pages')).toMatchObject({value:'232'});
    const result=view.render(p,{});
    expect(result.facts).toEqual([{label:'Current page',value:'96',fieldId:'current_page'}]);
    expect(JSON.stringify(result)).not.toContain('never copy');
    expect(noteLines('an existing page')).toBe(active);
    expect(h.binary).toHaveBeenCalledTimes(1);
    view.release();
    expect(view.current()).toBe(false);
    expect(()=>view.render(p,{})).toThrow();
    expect(JSON.stringify(h.plugin.settings)).toBe(previous);
    expect(h.writes).toEqual([]);
    expect([...h.listeners.values()].every(s=>!s.size)).toBe(true);
});

it('omits unsupported roles at listing and capture without reading their bodies',async()=>{
    const h=host();
    const plain=h.add('Library/Movies/Old.md','---\ntmdb_id: 17\nTitle: Ferry\n---\n');
    const alias=h.add('Library/Movies/Alias.md','---\nReference: &id 17\ntmdb_id: *id\nTitle: Ferry\n---\n');
    const duplicate=h.add('Library/Movies/Two.md','---\nType: movie\ntype: movie\nTitle: Ferry\n---\n');
    expect(titlePreviewChoices(h.plugin,'movie')).toEqual([]);
    for(const file of [plain,alias,duplicate]) await expect(captureTitlePreview(h.plugin,'movie',file,staying)).rejects.toThrow();
    expect(h.binary).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it.each([
    ['movie','Movies','Type: movie\nReference: &id 17\ntmdb_id: *id'],
    ['movie','Movies','Type: movie\nReference: &id tt17\nIMDB ID: *id'],
    ['game','Video Games','IGDB ID: 17\nState: &s Queue\nStatus: *s'],
    ['game','Video Games','IGDB ID: 17\nState: &s Queue\nstatus: *s'],
] as const)('rejects an indirect %s identity on the saved image before exposing any values',async(kind,folder,fields)=>{
    const h=host(),file=h.add('Library/'+folder+'/Ferry.md','---\n'+fields+'\nTitle: Ferry\n---\n');
    expect(titlePreviewChoices(h.plugin,kind).map(c=>c.file)).toEqual([file]);
    expect(h.binary).not.toHaveBeenCalled();
    await expect(captureTitlePreview(h.plugin,kind,file,staying)).rejects.toThrow();
    expect(h.binary.mock.calls).toEqual([[file]]);
    expect([...h.listeners.values()].every(s=>!s.size)).toBe(true);
    expect(h.writes).toEqual([]);
});

it.each([
    ['movie','Movies','Type: movie\ntmdb_id: 17'],
    ['game','Video Games','IGDB ID: 17\nStatus: Queue'],
] as const)('admits the same direct %s image for field previews',async(kind,folder,fields)=>{
    const h=host(),p=defaultTitleProfile(kind);
    const file=h.add('Library/'+folder+'/Ferry.md','---\n'+fields+'\nTitle: Ferry\n---\n');
    const [choice]=titlePreviewChoices(h.plugin,kind);
    expect(choice.file).toBe(file);
    expect(choice.current()).toBe(true);
    const view=await captureTitlePreview(h.plugin,kind,file,staying);
    expect(view.field(p,'title').value).toBe('Ferry');
    view.release();
    expect(h.binary.mock.calls).toEqual([[file]]);
    expect(h.writes).toEqual([]);
});

it('keeps authored details private and reports missing values without trusting tagged YAML',async()=>{
    const h=host(),p=defaultTitleProfile('book');
    const note=book.replace('Current Page: 96','Club: !!str secret')+'## Details\n\nPrivate prose.\n';
    const view=await captureTitlePreview(h.plugin,'book',h.add(path,note),staying);
    p.reads=[{propertyName:'Club',type:'text',id:'club'}];
    p.facts=['pages'];
    expect(view.render(p,{})).toMatchObject({facts:[],detailsIssue:expect.stringMatching(/already/u)});
    expect(view.field(p,'property.club').reason).toBeTruthy();
    view.release();
});

it.each(['tv-season','tv-episode'] as const)('only reads the selected note in %s and retires it on a same-stat event',async kind=>{
    const h=host(),p=defaultTitleProfile(kind),changed=vi.fn();
    h.add('Library/TV/Tide.md',show);
    const file=kind==='tv-season'?h.add('Library/TV/Tide (Season 1).md',child):
        h.add('Library/TV/S01E02.md',child.replace('tv-season','tv-episode').replace('Season:', 'Episode: 2\nSeason:'));
    const view=await captureTitlePreview(h.plugin,kind,file,staying,changed);
    expect(view.field(p,'title').value).toBe('Opening');
    expect(h.binary.mock.calls).toEqual([[file]]);
    h.emit('modify',file);
    expect(view.current()).toBe(false);
    expect(changed).toHaveBeenCalledOnce();
});

it('rejects unsaved buffers and discards in-flight images on close, scope or settings changes',async()=>{
    const h=host(),file=h.add();
    const view=Object.assign(new MarkdownView(),{file,getMode:()=> 'source',editor:{getValue:()=>book+'Unsaved'}});
    Object.assign(h.raw.workspace,{getLeavesOfType:()=>[{view}]});
    await expect(captureTitlePreview(h.plugin,'book',file,staying)).rejects.toThrow();
    Object.assign(h.raw.workspace,{getLeavesOfType:()=>[]});
    let open=true;
    const late=captureTitlePreview(h.plugin,'book',file,()=>open);
    open=false;
    await expect(late).rejects.toThrow();
    const reading=captureTitlePreview(h.plugin,'book',file,staying);
    h.revision.revision++;
    await expect(reading).rejects.toThrow();
    const loaded=await captureTitlePreview(h.plugin,'book',file,staying);
    h.plugin.settings.plainMarkdown=true;
    expect(loaded.current()).toBe(false);
    const reloaded=await captureTitlePreview(h.plugin,'book',file,staying);
    expect(reloaded.render(defaultTitleProfile('book'),{}).detailsIssue).toMatch(/Plain/u);
    h.emit('editor-change',{}, {file});
    expect(reloaded.current()).toBe(false);
    expect([...h.listeners.values()].every(s=>!s.size)).toBe(true);
});

it('refuses replacement parent folders, private mappings and pending media without opening a note',async()=>{
    const h=host(),file=h.add(),profile=defaultTitleProfile('book');
    const view=await captureTitlePreview(h.plugin,'book',file,staying);
    profile.reads=[{id:'forbidden',type:'text',propertyName:'Private'}];
    expect(()=>view.field(profile,'property.forbidden')).toThrow();
    h.files.set('Library/Books',new TFolder('Library/Books'));
    expect(view.current()).toBe(false);
    Object.assign(h.plugin.index,{isMediaPending:()=>true});
    expect(()=>titlePreviewChoices(h.plugin,'book')).toThrow();
    await expect(captureTitlePreview(h.plugin,'book',file,staying)).rejects.toThrow();
    expect(h.binary).toHaveBeenCalledTimes(1);
});

it('keeps a mapped Release date visible in a Movie Details block with the current display format',async()=>{
    const h=host(),p=defaultTitleProfile('movie');
    p.reads=[{id:'premiere',type:'date',propertyName:'Premiere',target:'release_date'}];
    const file=h.add('Library/Movies/Ferry.md',['---','Type: movie','Title: Ferry','Year: 2023','Premiere: 2024-03-05',
        '---','```library','view document-block {"block":"details"}','```',''].join('\n'));
    const view=await captureTitlePreview(h.plugin,'movie',file,staying);
    expect(view.render(p,{}).facts).toEqual([{label:'Release date',value:'5 Mar 2024'}]);
    p.widgets.release=false;
    expect(view.render(p,{}).facts).toEqual([]);
    view.release();
});

it('matches the mounted Game Details result for mapped, credited and conflicting developers',async()=>{
    for (const [canonical,body,expected] of [['','',['North Studio']],['','## Credits\nDeveloper: North Studio',[]],
        ['Developer: [Other]\n','',[]],['','## Details\nAuthored text',[]]] as const) {
        const h=host(), profile=defaultTitleProfile('game');
        h.plugin.settings.productionHeader=true;
        h.plugin.settings.plainMarkdown=false;
        profile.reads=[{propertyName:'Makers',id:'makers',type:'list',target:'developer'}];
        profile.facts=['developer'];
        const file=h.add('Library/Video Games/Ferry.md','---\nType: game\nTitle: Ferry\nStatus: Queue\nMakers: [North Studio]\n'+canonical+'---\n'+body);
        const view=await captureTitlePreview(h.plugin,'game',file,staying);
        try {
            expect(view.render(profile,{}).facts.map(row=>row.value)).toEqual(expected);
            expect(h.writes).toEqual([]);
        } finally {view.release();}
    }
});

it('previews the generated Movie footer without reading authored Details or loading another note',async()=>{
    const h=host(),p=defaultTitleProfile('movie');
    p.reads=[{id:'minutes',type:'number',propertyName:'Minutes',target:'runtime'}];
    p.widgets.runtime='show';
    const source='---\nType: movie\nTitle: Ferry\nMinutes: 102\n---\n';
    const file=h.add('Library/Movies/Ferry.md',source);
    const view=await captureTitlePreview(h.plugin,'movie',file,staying);
    expect(view.render(p,{}).facts).toEqual([{label:'Runtime',value:'102 min'}]);
    p.widgets.runtime='hide';
    expect(view.render(p,{}).facts).toEqual([]);
    expect(h.binary.mock.calls).toEqual([[file]]);
    view.release();
    const other=h.add('Library/Movies/Other.md',source+'## Details\nPrivate prose');
    const original=await captureTitlePreview(h.plugin,'movie',other,staying);
    p.widgets.runtime='show';
    expect(original.render(p,{})).toEqual({facts:[],detailsIssue:'Check Details in Reading view.'});
    original.release();
    expect(h.writes).toEqual([]);
});

it('uses the active device to preview property labels and reuses the selected image',async()=>{
    const h=host(),p=defaultTitleProfile('book');
    const file=h.add();
    p.facts=['current_page'];
    const view=await captureTitlePreview(h.plugin,'book',file,staying);
    const devices={mobile:{options:{book:{'details.keys':true}}}};
    expect(view.render(p,{},devices,'mobile').facts[0].label).toBe('Current Page');
    expect(view.render(p,{},devices,'desktop').facts[0].label).toBe('Current page');
    expect(h.binary.mock.calls).toEqual([[file]]);
    view.release();
});
