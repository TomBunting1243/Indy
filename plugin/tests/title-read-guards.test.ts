import {it,expect,vi} from 'vitest';
import type LibraryPlugin from '../src/main';
import {createMockApp,TFolder} from './obsidian-mock';
import {defaultTitleProfile,readMediaCustomization} from '../src/media-customization';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {canReadProperty} from '../src/title-catalog';
import {discoverTitleProperties,discoveredType} from '../src/title-discovery';
import {selectedTitleFacts} from '../src/title-widget-facts';

function scan(fm:Record<string,unknown>){
    const {app,files,addFile}=createMockApp();
    const root='Library/Video Games';
    files.set(root,new TFolder(root));
    addFile(root+'/One.md','');
    Object.assign(app.vault,{configDir:'.obsidian',getFolderByPath:(s:string)=>files.get(s)});
    Object.assign(app.metadataCache,{getFileCache:()=>({frontmatter:fm})});
    const plugin={app,index:{isReady:true,isMediaPending:()=>false},runtimeReady:true,readMediaFolderRevision:()=>({revision:1})};
    return discoverTitleProperties(plugin as unknown as LibraryPlugin,defaultTitleProfile('game')).suggestions;
}

it('rejects credential assignments after approval in discovery and Details',()=>{
    for(const value of ['{"token":"example"}',"{'access_token' : 'example'}",'password" = sample','{"client-secret":"example"}',
        '{"apiKey":"example"}','Authorization\' : example',['North','{"token":"example"}']]){
        const {fm}=splitMediaFrontmatter('---\nType: game\nStatus: Queue\nClub: '+JSON.stringify(value)+'\n---\n');
        const p=defaultTitleProfile('game');
        p.reads=[{id:'club',propertyName:'Club',type:Array.isArray(value)?'list':'text'}];
        p.facts=['property.club'];
        const row=scan(fm).find(r=>r.propertyName==='Club')!;
        expect(discoveredType(row)).toBeUndefined();
        expect(row.invalid).toBe(1);
        expect(selectedTitleFacts(p,fm)).toEqual([]);
        fm.Club=Array.isArray(value)?['Author names']:'Author names';
        expect(selectedTitleFacts(p,fm)[0].value).toBe('Author names');
    }
});

it('excludes writer provenance and embedded credential names from discovery and saved approvals',()=>{
    expect(canReadProperty('AWSAuthorNames')).toBe(true);
    const hidden=['Playthrough Provenance','Playthrough_Provenance','GitHubTokenBackup','OAuthSecretPrimary','APITokenBackup','AWSSecretBackup','APITOKENBACKUP','awssecretbackup'];
    const get=vi.fn(()=>{throw Error('private value inspected');});
    const fm={Type:'game',Status:'Queue','Author names':'North'};
    for(const propertyName of hidden) Object.defineProperty(fm,propertyName,{get,enumerable:true});
    expect(scan(fm).map(r=>r.propertyName)).toEqual(['Author names']);
    expect(get).not.toHaveBeenCalled();
    for(const propertyName of hidden){
        expect(canReadProperty(propertyName)).toBe(false);
        const reads=[{propertyName,id:'private_field',type:'text'}];
        expect(readMediaCustomization({version:1,titles:{game:{reads}}})).toBeUndefined();
    }
});

it('applies the same credential guards to personal Movie fields and their displayed values',async()=>{
    const {defaultMovieCustomization,validateMovieCustomization}=await import('../src/movie-customization');
    const {generatedMovieFacts}=await import('../src/movie-widget-details');
    const config=defaultMovieCustomization();
    const field={id:'club',key:'Club',type:'text' as const,ask:true,show:true};
    for(const key of ['APITokenBackup','AWSSecretBackup','GitHubTokenBackup','OAuthSecretPrimary']) {
        expect(()=>validateMovieCustomization({...config,fields:[{...field,key}]})).toThrow();
    }
    config.fields=[field];
    expect(generatedMovieFacts(config,{Club:'{"token":"example"}'},[])).toEqual([]);
    expect(generatedMovieFacts(config,{Club:'North'},[])).toMatchObject([{label:'Club',value:'North'}]);
});
