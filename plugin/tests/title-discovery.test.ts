import {expect,it,vi} from 'vitest';
import type LibraryPlugin from '../src/main';
import {createMockApp,TFolder} from './obsidian-mock';
import {defaultTitleProfile} from '../src/media-customization';
import {discoverTitleProperties,discoveredType} from '../src/title-discovery';

function fixture() {
    const mock = createMockApp(), fields = new Map<string,Record<string,unknown>>();
    const plugin = {app:mock.app,index:{isReady:true,isMediaPending:() => false},runtimeReady:true,readMediaFolderRevision:()=>({revision:1})};
    for (const path of ['Library/Movies','Library/TV','Library/Books']) mock.files.set(path,new TFolder(path));
    Object.assign(mock.raw.vault,{configDir:'.obsidian',getFolderByPath:(path:string)=>mock.files.get(path)});
    const cache = vi.fn((file:{path:string})=>({frontmatter:fields.get(file.path)}));
    Object.assign(mock.raw.metadataCache,{getFileCache:cache});
    const add = (path:string,fm:Record<string,unknown>) => {
        fields.set(path,fm);
        return mock.addFile(path,'private');
    };
    return {plugin:plugin as unknown as LibraryPlugin,mock,cache,add};
}

it('counts only scoped titles once, treats false and zero as values, omits credentials, and detects stale observations', () => {
    const {plugin,mock,add,cache} = fixture(), p = defaultTitleProfile('movie');
    p.fields.push({key:'Companion',type:'text',id:'companion',ask:true,show:false});
    const fm = {Type:'movie',Title:'One',Companion:'Private',minutes:0,Seen:false,Numbered:'007',First:'2024-02-29',
        Club:['First','Second'],Other:'false',Blank:null,Conflict:1,Unsupported:['a',1],Color:'red','My Key':'word'};
    const secret = vi.fn(() => {throw Error('rejected key accessed');});
    Object.defineProperty(fm,'API Token',{get:secret,enumerable:true});
    const one = add('Library/Movies/One.md',fm);
    const outside = add('Elsewhere/Private.md',{Type:'movie',NotHere:'secret'});
    add('Library/Movies/Wrong.md',{Type:'book',NotHere:'secret'});
    add('Library/Movies/Two.md',{Type:'movie',Title:'Two',Conflict:'two',Color:'green','my-key':'key'});
    const files = mock.raw.vault.getMarkdownFiles();
    mock.raw.vault.getMarkdownFiles = () => [...files,one];
    const scan = discoverTitleProperties(plugin,p);
    expect(scan.total).toBe(2);
    expect(scan.coverage.get('title')).toBe(2);
    expect(scan.coverage.get('field.companion')).toBe(1);
    expect(cache).not.toHaveBeenCalledWith(outside);
    expect(secret).not.toHaveBeenCalled();
    const rows = new Map(scan.suggestions.map(r => [r.propertyName,r]));
    for (const name of ['NotHere','Companion','API Token','Title']) expect(rows.has(name)).toBe(false);
    for (const [name,type] of Object.entries({minutes:'number',Seen:'checkbox',Numbered:'text',First:'date',Club:'list',Other:'text'})) {
        expect(discoveredType(rows.get(name)!)).toBe(type);
        expect(rows.get(name)?.filled).toBe(1);
    }
    for (const key of ['Conflict','Blank','Unsupported','My Key','my-key']) expect(discoveredType(rows.get(key)!)).toBeUndefined();
    expect(rows.get('Conflict')?.types).toEqual(new Map([['number',1],['text',1]]));
    expect(scan.suggestions[0].present).toBe(2);
    expect(scan.current()).toBe(true);
    Object.assign(fm,{minutes:'zero'});
    expect(scan.current()).toBe(false);
    expect(mock.writes).toEqual([]);
});

it('allows one eligible observation and refuses revision, identity or readiness drift', () => {
    const {plugin,mock,add} = fixture(), p = defaultTitleProfile('book');
    const file = add('Library/Books/One.md',{Type:'book','Book club':'Read together'});
    const scan = discoverTitleProperties(plugin,p);
    expect(scan.total).toBe(1);
    expect(discoveredType(scan.suggestions[0])).toBe('text');
    expect(scan.current()).toBe(true);
    mock.addFile(file.path,'replacement');
    expect(scan.current()).toBe(false);
    const next = discoverTitleProperties(plugin,p);
    Object.assign(plugin,{readMediaFolderRevision:()=>({revision:2})});
    expect(next.current()).toBe(false);
    Object.assign(plugin.index!,{isMediaPending:()=>true});
    expect(() => discoverTitleProperties(plugin,p)).toThrow('indexing');
});

it('keeps TV roles separate and never opens a note', () => {
    const {plugin,mock,add} = fixture();
    const read = vi.spyOn(mock.raw.vault,'read');
    add('Library/TV/Show.md',{Type:'tv-show',Series:true,ShowFact:1});
    add('Library/TV/Show (Season 1).md',{Type:'tv-season',Show:'[[Show]]',Season:1,SeasonFact:2});
    add('Library/TV/Show - S01E01.md',{Type:'tv-episode',Show:'[[Show]]',Season:1,'Episode Number':1,EpisodeFact:3});
    for (const [kind,name] of [['tv-show','ShowFact'],['tv-season','SeasonFact'],['tv-episode','EpisodeFact']] as const) {
        const scan = discoverTitleProperties(plugin,defaultTitleProfile(kind));
        expect(scan.total).toBe(1);
        expect(scan.suggestions.map(r=>r.propertyName)).toEqual([name]);
    }
    expect(read).not.toHaveBeenCalled();
});
