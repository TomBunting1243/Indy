import {it,expect,vi} from 'vitest';
import type LibraryPlugin from '../src/main';
import {discoverTitleProperties} from '../src/title-discovery';
import {createMockApp,TFolder} from './obsidian-mock';
import {mediaFields,readType} from '../src/media-fields';
import {acceptsAlias,canReadProperty,readId,titleFields,validateReads,type TitleRead} from '../src/title-catalog';
import {defaultCustomizationDraft,defaultTitleProfile,bindMediaCustomization,customizationDraft,
    moviePart,profileFromSettings,readMediaCustomization,storedMediaCustomization,titlePresentation,
    TITLE_KINDS,validateTitleProfile} from '../src/media-customization';
import {editSettingsDocument,normalizeSettings,settingsDocumentText} from '../src/settings-model';
import {storedMovieCustomization} from '../src/movie-customization';

const minute:TitleRead={id:'minutes',propertyName:'minutes',type:'number',target:'runtime'};
const club:TitleRead={id:'book_club',propertyName:'Book club',type:'text'};

it('keeps alternative names local, preserving Movie prompts and their own settings',()=>{
    const p=defaultTitleProfile('movie');
    p.fields.push({key:'Guests',type:'list',id:'guests',ask:true,show:true});
    p.reads=[minute,{...minute,id:'length_in_minutes',propertyName:'Length in minutes'},club];
    p.facts=['property.book_club'];
    validateTitleProfile(p);
    const fields=titleFields(p);
    expect(fields.filter(f=>f.id==='runtime')).toHaveLength(1);
    const original=mediaFields('movie').find(f=>f.id==='runtime')!;
    expect(fields.find(f=>f.id==='runtime')).toEqual({...original,aliases:[...original.aliases,'minutes','Length in minutes']});
    expect(original.aliases).not.toContain('minutes');
    expect(titleFields(defaultTitleProfile('tv-episode')).find(f=>f.id==='runtime')!.aliases).not.toContain('minutes');
    expect(fields.find(f=>f.id==='field.guests')).toMatchObject({key:'Guests',details:false});
    expect(fields.find(f=>f.id==='property.book_club')).toMatchObject({kind:'text',key:'Book club',details:true});
    expect(Object.keys(moviePart(p))).toEqual(['version','labels','fields','widgets']);
    expect(canReadProperty('Guest_s',p)).toBe(false);
    expect(()=>validateReads({...p,reads:[{...club,propertyName:'Guests'}]})).toThrow();
    expect(()=>validateReads({...p,reads:[{...club,propertyName:'Weekend club'}]},p)).toThrow();
});

it('rejects reserved, service, secret, deceptive and in-kind names before discovery',()=>{
    for(const name of ['Type','client-id','token','API_KEY','Tökén','basic auth','sessionCookie','providerConfigJs',
        'legacy config','Media Sync JSON','authorization header','omdb key','private key','Auth','cookies','secret',
        'Movie Path','Remote URL','Plex State','Radarr status','arr_state','jack-helper','Ep3Notes','Episode 7 Rating',
        'S01E04 watched','plugin settings','metadata version','toJSON','constructor','__proto__','__private','Film/Path',
        'passwords','api\u200bkey','pаssword','ｔｏｋｅｎ','Folio score',' Minutes','A'.repeat(65)]) {
        expect(canReadProperty(name),name).toBe(false);
    }
    for(const kind of TITLE_KINDS) for(const field of mediaFields(kind)) {
        for(const name of [field.key,...field.aliases]) expect(canReadProperty(name,defaultTitleProfile(kind)),name).toBe(false);
    }
    expect(canReadProperty('Recommended by')).toBe(true);
    expect(canReadProperty('Café')).toBe(true);
    expect(canReadProperty('Author names',defaultTitleProfile('book'))).toBe(true);
    expect(readId('Café',new Set(['cafe','cafe_2']))).toBe('cafe_3');
    expect(readId('a'.repeat(64),new Set(['a'.repeat(64)]))).toBe('a'.repeat(62)+'_2');
    expect(readId('constructor',new Set())).toBe('constructor_2');
});

it('allows compatible targets only, validates exact approvals and rejects duplicate ownership',()=>{
    const find=(id:string)=>mediaFields('movie').find(f=>f.id===id)!;
    expect(acceptsAlias(find('runtime'),'number')).toBe(true);
    expect(acceptsAlias(find('runtime'),'text')).toBe(false);
    expect(acceptsAlias(find('genres'),'text')).toBe(false);
    for(const id of ['title','status.value','rating','tmdb_id','rewatches','movie_playlist','times_completed','viewing_notes']) {
        const field=find(id);
        expect(acceptsAlias(field,field.kind==='minutes'?'number':field.kind)).toBe(false);
    }
    const raw=(reads:unknown)=>({version:1,titles:{movie:{reads}}});
    for(const bad of [null,{},[null],[{...club,extra:true}],[{...club,id:'a'.repeat(65)}],[{...club,id:'valueof'}],
        [{...club,id:'unsafe-id'}],[{...club,type:'minutes'}],[{...club,target:'property.r'}],
        [club,{...minute,id:club.id}],[club,{...club,id:'other',propertyName:'Book_club'}],
        [{...minute,target:'pages'}],[{...minute,target:'total_watch_time'}],[{...minute,target:'title'}]]) {
        expect(readMediaCustomization(raw(bad))).toBeUndefined();
    }
    const many=Array.from({length:33},(_,i)=>({...club,id:'club_'+String(i),propertyName:'Club '+String(i)}));
    expect(readMediaCustomization(raw(many))).toBeUndefined();
    expect(readMediaCustomization(raw(many.slice(0,32)))).toBeDefined();
});

it('omits defaults and persists just approved reads across reload, keeping cross-branch conflicts quarantined',()=>{
    const draft=defaultCustomizationDraft();
    draft.profiles.movie.reads=[];
    expect(storedMediaCustomization(draft)).toBeUndefined();
    draft.profiles.movie.reads=[minute];
    draft.profiles.book.reads=[club];
    draft.profiles.book.facts=['property.book_club','remaining_pages'];
    draft.profiles['tv-season'].reads=[club];
    const raw={mediaCustomization:storedMediaCustomization(draft)};
    const settings=normalizeSettings(JSON.parse(settingsDocumentText(raw)));
    const {app}=createMockApp();
    bindMediaCustomization(app,()=>settings);
    expect(customizationDraft(app)).toEqual(draft);
    expect(profileFromSettings(settings,'tv-show').reads).toBeUndefined();
    expect(profileFromSettings(settings,'tv-episode').reads).toBeUndefined();
    const personal=defaultTitleProfile('movie');
    personal.fields=[{key:'Minutes',type:'number',id:'minutes',ask:true,show:true}];
    const conflict={...raw,movieCustomization:storedMovieCustomization(moviePart(personal))};
    const quarantined=normalizeSettings(conflict);
    expect(quarantined.mediaCustomizationInvalid).toBe(true);
    expect(quarantined.movieCustomization?.fields).toEqual(personal.fields);
    expect(()=>profileFromSettings(quarantined,'movie')).toThrow();
    const next=editSettingsDocument(conflict,quarantined,{...quarantined,hoverCards:false});
    expect(JSON.parse(settingsDocumentText(next))).toMatchObject(conflict);
});

it('keeps invisible aliases out of the body and invalidates dependencies when visible',()=>{
    const {app}=createMockApp(),settings=normalizeSettings({});
    const draft=defaultCustomizationDraft();
    bindMediaCustomization(app,()=>settings);
    const presentation=()=>{
        settings.mediaCustomization=storedMediaCustomization(draft);
        return titlePresentation(app,'book');
    };
    const initial=presentation();
    draft.profiles.book.reads=[{...minute,target:'pages',propertyName:'Page total'}];
    expect(presentation()).toEqual(initial);
    draft.profiles.book.facts=['remaining_pages'];
    const before=presentation();
    delete draft.profiles.book.reads;
    expect(presentation().header).toBe(before.header);
    expect(presentation().body).not.toBe(before.body);
});

it('uses strict type and size checks without coercion or recursive object reads',()=>{
    for(const [value,type] of [[false,'checkbox'],[0,'number'],['007','text'],['false','text'],['2024-02-29','date'],
        ['2025-02-29','text'],[['One'],'list'],[[],undefined],[null,undefined],['  ',undefined]] as const)
        expect(readType(value)).toBe(type);
    for(const value of [NaN,Infinity,Number.MAX_SAFE_INTEGER+1,['One',0],[' '],['[link](file.md)'],[['One']],
        {toString(){throw Error();}},'[[Notes/Private]]','http://example.org','/private/name','name.md','<%example%>',
        'two\nlines','api_key=example','a'.repeat(16385),Array(257).fill('One')]) expect(readType(value)).toBe('invalid');
});

it('never offers or restores credential names embedded among other words',()=>{
    const names=['GitHub API key backup','old_password_copy','APIKeyPrimary','Old Client Secret Backup',
        'Personal-token-archive','Old Sécret Copy','GHRefreshTokenSecondary','AuthHeaderOriginal'];
    const m=createMockApp(),folder=new TFolder('Library/Books');
    m.files.set(folder.path,folder);
    m.addFile(folder.path+'/One.md','');
    const getter=vi.fn(()=>{throw Error();});
    const fm={Type:'book',Author:['Jo'],'Author names':['Jo']};
    for(const name of names) {
        Object.defineProperty(fm,name,{enumerable:true,get:getter});
        const reads=[{...club,propertyName:name}];
        expect(normalizeSettings({mediaCustomization:{version:1,titles:{book:{reads}}}}).mediaCustomizationInvalid,name).toBe(true);
    }
    Object.assign(m.raw.vault,{configDir:'.obsidian',getFolderByPath:(path:string)=>m.files.get(path)});
    Object.assign(m.raw.metadataCache,{getFileCache:()=>({frontmatter:fm})});
    const plugin={app:m.app,index:{isReady:true,isMediaPending:()=>false},runtimeReady:true,readMediaFolderRevision:()=>({revision:1})};
    const scan=discoverTitleProperties(plugin as unknown as LibraryPlugin,defaultTitleProfile('book'));
    expect(scan.suggestions.map(row=>row.propertyName)).toEqual(['Author names']);
    expect(scan.coverage.get('author')).toBe(1);
    expect(getter).not.toHaveBeenCalled();
});
