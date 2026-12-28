import {expect,it} from 'vitest';
import type LibraryPlugin from '../src/main';
import {captureMovieUpdate} from '../src/movie-custom-update-plan';
import {bindMovieCustomization,defaultMovieCustomization} from '../src/movie-customization';
import {titleYamlGuard} from '../src/title-yaml-guard';
import {createMockApp,MarkdownView,TFolder} from './obsidian-mock';
import {DocumentIssue} from '../src/document-defaults';
import {defaultTitleProfile} from '../src/media-customization';
import {splitMediaFrontmatter,preserveMediaFrontmatter} from '../src/media-frontmatter';
import {compileTitleCustomization,insertTitleWriting,readTitleWriting,updateTitleWriting} from '../src/movie-custom-document';

const profile={...defaultTitleProfile('book'),after:'summary',template:'By {{ author | first }}'};
const note=(pairs:string)=>'\uFEFF---\nType: book\nTitle: Harbor\nPrivate: &hidden hidden-value\n'+pairs+'\n---\n> [!summary]\n> Plot.\n\n## Notes\n\nMine.\n';
const safe=insertTitleWriting(profile,note('Author: Somebody'));
it.each([
    'Author: *hidden','Author: !!str hidden-value','Author: &name hidden-value',
    'authors: *hidden','"Auth\\u006fr": *hidden',"'Authors': !!str hidden-value",
    'Author: [Somebody, *hidden]','Author: [!!str hidden-value, Somebody]',
    'Author:\n  - Somebody\n  - *hidden','Author:\n- !!str hidden-value',
    'Author: !!seq [Somebody]','Author: hidden-value\nauthor: *hidden',
])('blocks selected YAML syntax at Add, Refresh and creation (%#)',pairs=>{
    const source=note(pairs), {fm,body}=splitMediaFrontmatter(source);
    expect(preserveMediaFrontmatter(source,fm,body)).toBe(source);
    for (const run of [
        ()=>insertTitleWriting(profile,source),
        ()=>updateTitleWriting(profile,safe.replace('Author: Somebody',pairs)),
        ()=>compileTitleCustomization(profile,source,undefined,true),
    ]) {
        expect(run).toThrow(DocumentIssue);
        expect(run).not.toThrow(/hidden-value/u);
    }
});

it('preserves unrelated syntax and treats quoted values, comments and fenced examples literally',()=>{
    const source=note('Unmanaged: [*hidden, !!str Other]\nAuthors: ["*hidden", "!!str text"] # !tag').replaceAll('\n','\r\n');
    const inserted=insertTitleWriting(profile,source);
    expect(inserted.startsWith(source.split('> [!summary]')[0])).toBe(true);
    expect(readTitleWriting('book',inserted)).toContain('hidden');
    const other={...profile,template:'~~~md\n{{ author }}\n~~~\n{{ title }}'};
    expect(readTitleWriting('book',insertTitleWriting(other,note('Author: *hidden')))).toContain('Harbor');
});

function movie(pairs:string) {
    const m=createMockApp(), config=defaultMovieCustomization();
    config.fields=[{id:'guests',key:'Guests',type:'list',ask:true,show:true}];
    const dir=new TFolder('Library/Movies'), source=note(pairs).replace('Type: book','Type: movie');
    m.files.set(dir.path,dir);
    const file=m.addFile(dir.path+'/Harbor.md',source), bytes=new TextEncoder().encode(source);
    file.stat.size=bytes.length;
    m.setActive(file);
    const view=Object.assign(new MarkdownView(),{file,getMode:()=> 'source',getViewData:()=>source,editor:{getValue:()=>source}});
    const leaf={view};
    Object.assign(m.raw.workspace,{iterateAllLeaves:(fn:(entry:typeof leaf)=>void)=>fn(leaf),getActiveViewOfType:()=>view});
    Object.assign(m.raw.metadataCache,{resolvedLinks:{},getFileCache:()=>({frontmatter:{Type:'movie'}})});
    Object.assign(m.raw.vault,{configDir:'.obsidian',getFolderByPath:(path:string)=>m.files.get(path),readBinary:async()=>bytes.buffer});
    Object.assign(m.raw.vault.adapter,{stat:async()=>({type:'file',...file.stat})});
    bindMovieCustomization(m.app,()=>config);
    const plugin={app:m.app,runtimeReady:true,disposed:false,readMediaFolderRevision:()=>({revision:0})} as unknown as LibraryPlugin;
    return {source,writes:m.writes,capture:()=>captureMovieUpdate(plugin,m.app.vault.getFileByPath(file.path)!,()=>true)};
}

it.each(['Guests: [*hidden]','Guests:\n- !!str hidden-value'])('refuses personal Movie prefill before the form can expose the value (%#)',async pairs=>{
    const f=movie(pairs);
    await expect(f.capture()).rejects.toThrow(/YAML anchors/u);
    expect(f.writes).toHaveLength(0);
});
it('preserves unrelated decorated values on a property-only Movie edit',async()=>{
    const f=movie('Other: [*hidden, !!str Guest]\nGuests: [Ada]');
    const plan=await f.capture();
    expect(plan.values.guests).toEqual(['Ada']);
    const preview=await plan.preview(new Map([['guests','Jo']]),false);
    expect(preview.after).toBe(f.source.replace('[Ada]','[Jo]'));
});
it('requires an explicit safe key and rejects duplicates, merges, nested values and decorated list items',()=>{
    const allowed=titleYamlGuard(note('<<: *hidden\nAuthor: a\nAuthor: b\nNested: [[A]]\nName: [!!str a]\nSafe: |\n  !not-a-tag'));
    expect(titleYamlGuard(note('Label: &key Author\nAuthor: A\n*key : *hidden'))('Author')).toBe(false);
    expect(['Author','Missing','Nested','Name','Private','Safe'].map(allowed)).toEqual([false,false,false,false,false,true]);
});

it.each(['{{#if author}}Has an author{{/if}}','{{ author | first | default:"unknown" }}'])('checks condition and filter reads before returning any value (%#)',template=>{
    expect(()=>insertTitleWriting({...profile,template},note('Author: *hidden'))).toThrow(/YAML anchors/u);
});
it('checks the legacy Quick note property before reading its text',()=>{
    expect(()=>insertTitleWriting({...profile,template:'{{ quick_note }}'},note('Quick Note: *hidden'))).toThrow(/YAML anchors/u);
});
it.each(['movie','book','game','tv-show','tv-season','tv-episode'] as const)('refuses an aliased title on %s',kind=>{
    const role={movie:'movie',book:'book',game:'video game','tv-show':'tv\nSeries: true','tv-season':'tv-season\nShow: Harbor\nSeason: 1/2',
        'tv-episode':'tv-episode\nSeason: 1\nEpisode: 2\nCode: S01E02\nShow: Harbor'}[kind];
    const source=note('Title: *hidden').replace('Type: book','Type: '+role).replace('Title: Harbor\n','');
    const selected={...defaultTitleProfile(kind),template:'About {{ title }}',after:'summary'};
    expect(()=>insertTitleWriting(selected,source)).toThrow(/YAML anchors/u);
});
