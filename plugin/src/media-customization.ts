import type {App} from 'obsidian';
import type {LibrarySettings} from './settings';
import {defaultFor,DocumentIssue,markdownGradeSetting,writesPlainTitles} from './document-defaults';
import {assertMovieCustomization,defaultMovieCustomization,movieCustomization,MOVIE_STATUSES,
    validateMovieCustomization,watchMovieCustomization,type MovieCustomization} from './movie-customization';
import {titleFields,validateReads,type TitleRead} from './title-catalog';
export type {TitleRead} from './title-catalog';
import type {PresetShelf} from './customization-presets';
import {appMovieWidgets,checkedWidgetLayers,type WidgetLayers,bindWidgetSettings,checkedWidgetSettings,widgetValues,type WidgetScope,type WidgetSettings} from './widget-settings';
import {reportError} from './error-report';

export const TITLE_KINDS = ['movie','book','game','tv-show','tv-season','tv-episode'] as const;
export type TitleKind = typeof TITLE_KINDS[number];
export const titleKind=(value:string):value is TitleKind => TITLE_KINDS.some(k=>k===value);
export const statusKind=(medium:string):TitleKind|undefined => medium==='tv' ? 'tv-show' : titleKind(medium) ? medium : undefined;
export interface TitleProfile extends MovieCustomization {
    kind:TitleKind;
    labels:MovieCustomization['labels'] & Record<string,string>;
    facts:string[];
    reads?:TitleRead[];
}
type Profiles=Record<TitleKind,TitleProfile>;
export interface CustomizationDraft {profiles:Profiles; options:WidgetSettings; devices?:WidgetLayers; shelf?:PresetShelf; shelfInvalid?:boolean}
type Override = {reads?:TitleRead[]; labels?:Record<string,string>; facts?:string[]};
export interface MediaCustomization {
    version:1;
    titles?:Partial<Record<TitleKind,Override>>;
    devices?:WidgetLayers;
    options?:WidgetSettings;
}

const base=defaultMovieCustomization();
const canonical = {
    movie:MOVIE_STATUSES,
    book:['Reading','Queue','Backlog','Wishlist','Index','Completed'],
    game:['In Progress','Queue','Backlog','Wishlist','Index','Completed'],
    'tv-show':['Watching',...MOVIE_STATUSES],
};
const owner = (kind:TitleKind) => kind==='tv-season'||kind==='tv-episode' ? 'tv-show' : kind;
export const titleStatuses=(kind:TitleKind):readonly string[] => canonical[owner(kind)];
export function defaultTitleProfile(kind:TitleKind):TitleProfile {
    const c=defaultMovieCustomization();
    const labels:TitleProfile['labels']={...c.labels};
    if (kind!=='movie') {
        labels.Completed='Finished';
        for(const state of titleStatuses(kind)) {
            if(!Object.hasOwn(labels,state)) labels[state]=state==='In Progress'?'In progress':state;
        }
    }
    return {...c,kind,labels,facts:[]};
}
// The existing Movie reader and writer own exactly these properties.
export function moviePart({version,labels,fields,widgets}:TitleProfile):MovieCustomization {
    return {version,labels,fields,widgets};
}
export function defaultCustomizationDraft():CustomizationDraft {
    const profiles={} as Profiles;
    for (const kind of TITLE_KINDS) {
        const profile=profiles[kind]=defaultTitleProfile(kind);
        if (kind!==owner(kind)) profile.labels=profiles['tv-show'].labels;
    }
    return {profiles,options:{}};
}
const stock=defaultCustomizationDraft().profiles;
const invalid=()=>new DocumentIssue('Library cannot safely use these customization settings. Check the saved version and property choices.');
const normalize=(text:string)=>text.normalize('NFKD').replace(/\p{M}/gu,'').trim().replace(/\s+/gu,' ').toLowerCase();
const exactStatusKey=(text:string)=>text.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
const protectedNames=new Map<string,string>();
for(const states of Object.values(canonical)) for(const state of states) protectedNames.set(normalize(state),state);
for(const label of ['finished','read','watched','played','complete','done']) protectedNames.set(label,'Completed');
protectedNames.set('playing','In Progress');
for(const label of ['upcoming','abandoned','not started','unknown','unwatched','planning','want to watch','waiting','dropped']) protectedNames.set(label,'');

export function validateTitleProfile(p:TitleProfile,previous?:TitleProfile) {
    const {kind,labels,facts}=p;
    if(!titleKind(kind)||p.version!==1||
        !Array.isArray(facts)||!labels||typeof labels!=='object'||Array.isArray(labels)) throw invalid();
    if(kind==='movie') validateMovieCustomization(moviePart(p));
    else {
        if(!Array.isArray(p.fields)||p.fields.length||JSON.stringify(p.widgets)!==JSON.stringify(base.widgets)) throw invalid();
    }
    const states=titleStatuses(kind), used=new Set<string>();
    if(Object.keys(labels).length!==states.length) throw invalid();
    for(const state of states) {
        const name=labels[state];
        if(typeof name!=='string'||!name.trim()||name!==name.trim()||name.length>48||/[\p{Cc}\p{Cf}\p{Cs},:"|<>{}[\]#\\]/u.test(name))
            throw new DocumentIssue('Use a short, plain status name without leading or trailing spaces.');
        const key=normalize(name);
        // An installed Movie v1 name (for example “Waiting”) predates the
        // other workflows. Its own reader already checked v1 collisions.
        // Apply the expanded vocabulary when the user chooses a new name.
        const retained=kind==='movie'&&(!previous||previous.labels[state]===name);
        if(!retained&&(!key||used.has(key)||(protectedNames.has(key)&&protectedNames.get(key)!==state)
            || states.some(other=>other!==state&&normalize(labels[other])===key)))
            throw new DocumentIssue('Choose a distinct name for each status. Keep existing names for their own meaning.');
        used.add(key);
    }
    validateReads(p,previous);
    if(facts.length) {
        const allowed=new Set(titleFields(p).filter(f=>f.details).map(f=>f.id));
        if(facts.length>allowed.size||facts.some(v=>!allowed.delete(v))) throw invalid();
    }
}

function object(raw:unknown,allowed:readonly string[]) {
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(key=>!allowed.includes(key))) throw invalid();
}
/** Keep quarantine reversible. Unrelated saves preserve the original document on disk. */
export function readMediaCustomization(raw:unknown,movie?:MovieCustomization):MediaCustomization|undefined {
    if(raw===undefined) return;
    try {
        object(raw,['version','titles','options','devices']);
        const {version,titles,options,devices}=raw as MediaCustomization;
        if(version!==1) throw invalid();
        const result:MediaCustomization={version};
        if(devices!==undefined) result.devices=checkedWidgetLayers(devices);
        if(titles!==undefined) {
            object(titles,TITLE_KINDS);
            result.titles={};
            for(const kind of TITLE_KINDS) {
                if(!Object.hasOwn(titles,kind)) continue;
                const value=titles[kind]!;
                object(value,['reads','facts',...kind!=='movie'&&kind===owner(kind)?['labels']:[]]);
                const profile=defaultTitleProfile(kind);
                if(kind==='movie'&&movie) profile.fields=movie.fields;
                if(value.labels!==undefined) object(value.labels,titleStatuses(kind));
                const labels={...profile.labels,...value.labels};
                validateTitleProfile({...profile,...value,labels});
                result.titles[kind]=structuredClone(value);
            }
        }
        if(options!==undefined) result.options=checkedWidgetSettings(options);
        return result;
    } catch {return;}
}

/** Persist only intentional choices. The Movie v1 object stays at its original key. */
export function storedMediaCustomization({profiles,options,devices}:CustomizationDraft):MediaCustomization|undefined {
    const result:MediaCustomization={version:1};
    if(devices!==undefined) result.devices=checkedWidgetLayers(devices);
    for(const kind of TITLE_KINDS) {
        const p=profiles[kind];
        if(p.kind!==kind) throw invalid();
        validateTitleProfile(p);
        const changes:Override={};
        if(p.reads?.length) changes.reads=structuredClone(p.reads);
        if(p.facts.length) changes.facts=p.facts.slice();
        if(kind!=='movie') {
            if(owner(kind)===kind) {
                for(const state of titleStatuses(kind)) if(p.labels[state]!==stock[kind].labels[state])
                    (changes.labels??={})[state]=p.labels[state];
            } else if(titleStatuses(kind).some(state=>p.labels[state]!==profiles['tv-show'].labels[state])) throw invalid();
        }
        if(Object.keys(changes).length) (result.titles??={})[kind]=changes;
    }
    const prefs=checkedWidgetSettings(options);
    if(Object.keys(prefs).length) result.options=prefs;
    return result.titles||result.options||result.devices ? result : undefined;
}

function resolve(kind:TitleKind, saved?:MediaCustomization, movie?:MovieCustomization):TitleProfile {
    const delta=saved?.titles?.[kind];
    const labels=saved?.titles?.[owner(kind)]?.labels;
    if(kind==='movie') return {...(movie??base),kind,facts:stock.movie.facts,...delta};
    if(!delta&&!labels) return stock[kind];
    return {...stock[kind],...delta,labels:{...stock[kind].labels,...labels}};
}
export function profileFromSettings(settings:Pick<LibrarySettings,'mediaCustomization'|'movieCustomization'|'mediaCustomizationInvalid'|'movieCustomizationInvalid'>,kind:TitleKind):TitleProfile {
    if(settings.mediaCustomizationInvalid||kind==='movie'&&settings.movieCustomizationInvalid) throw invalid();
    return resolve(kind,settings.mediaCustomization,settings.movieCustomization);
}

interface Binding {
    read:()=>LibrarySettings;
    last:string;
    listeners:Set<()=>void>;
    versions:Map<WidgetScope,string>;
    saved?:MediaCustomization;
    movie?:MovieCustomization;
    profiles:Partial<Profiles>;
}
const bindings=new WeakMap<App,Binding>();
// Unbound test and compatibility hosts may expose only the previous Movie API.
const oldProfiles=new WeakMap<MovieCustomization,TitleProfile>();
export function titleProfile(app:App|null|undefined,kind:TitleKind):TitleProfile {
    const binding=app&&bindings.get(app);
    if(!binding) {
        if(kind!=='movie') return stock[kind];
        const value=movieCustomization(app);
        let profile=oldProfiles.get(value);
        if(!profile||profile.labels!==value.labels||profile.widgets!==value.widgets||profile.fields!==value.fields) {
            profile=resolve(kind,undefined,value);
            oldProfiles.set(value,profile);
        }
        return profile;
    }
    const {mediaCustomization:saved,movieCustomization:movie}=binding.read();
    if(saved!==binding.saved||movie!==binding.movie){
        binding.saved=saved;
        binding.movie=movie;
        binding.profiles={};
    }
    return binding.profiles[kind]??=resolve(kind,saved,movie);
}
export function assertTitleProfile(app:App,kind:TitleKind):TitleProfile {
    const settings=bindings.get(app)?.read();
    if(settings) return profileFromSettings(settings,kind);
    if(kind==='movie') return resolve(kind,undefined,assertMovieCustomization(app));
    return stock[kind];
}
export function customizationDraft(app:App):CustomizationDraft {
    const settings=bindings.get(app)?.read(),saved=settings?.mediaCustomization;
    const draft:CustomizationDraft={profiles:{} as Profiles,options:saved?.options??{}};
    if(saved?.devices) draft.devices=saved.devices;
    if(settings?.customizationPresetsInvalid) draft.shelfInvalid=true;
    for(const kind of TITLE_KINDS) {
        const p=assertTitleProfile(app,kind);
        draft.profiles[kind]=kind===owner(kind)?p:{...p,labels:draft.profiles['tv-show'].labels};
    }
    const result=structuredClone(draft);
    if(settings?.customizationPresets) result.shelf=settings.customizationPresets;
    return result;
}

// Images are immutable. Editing a shelf replaces it, leaving previous drafts intact.
export function copyDraft({shelf,...rest}:CustomizationDraft):CustomizationDraft {
    const result:CustomizationDraft=structuredClone(rest);
    if(shelf) result.shelf=shelf;
    return result;
}

export function titleSettings(app:App,kind:TitleKind) {
    const config=assertTitleProfile(app,kind),layout=defaultFor(app,kind),plain=writesPlainTitles(app);
    return {config,layout,plain,signature:JSON.stringify([config,layout,plain,markdownGradeSetting(app)])};
}

function settingsSignature({movieCustomization,mediaCustomization,movieCustomizationInvalid,mediaCustomizationInvalid}:LibrarySettings) {
    return JSON.stringify([movieCustomization,mediaCustomization,movieCustomizationInvalid,mediaCustomizationInvalid]);
}
const headerOption=(key:string)=>/^(?:header(?:-actions|-links)?|title-badges)\./u.test(key)
    || key==='quick-note.shortcut'||key==='highlight-actions.stats'||key==='linked-facts.search'||key==='linked-facts.genres';
export function titlePresentation(app:App,kind:TitleKind,headerLabels=true) {
    const {labels,widgets:baseWidgets,fields,facts,reads}=titleProfile(app,kind);
    const widgets=kind==='movie'?appMovieWidgets(app,baseWidgets):baseWidgets;
    const visible=reads?.filter(({id,target})=>facts.includes(target??'property.'+id)
        ||facts.includes('remaining_pages')&&(target==='pages'||target==='current_page')
        ||kind==='movie'&&(target==='runtime'&&widgets.runtime==='show'||target==='director'&&widgets.director==='show'
            ||target==='genres'&&widgets.genres||target==='release_date'&&widgets.release));
    return {
        header:JSON.stringify([headerLabels && labels,widgets.playlist,widgets.stills,widgetValues(app,kind,key=>headerOption(key)||kind==='movie'&&key==='summary.length')]),
        // Other label surfaces subscribe directly. Keep the month, expanded
        // history and current selections when Details has no label to update.
        body:JSON.stringify([!kind.startsWith('tv-') && facts.includes('status.label') && labels,facts,visible?.length?visible:undefined,fields.filter(field=>field.show).map(({key,type,id})=>[key,type,id]),
            widgets.runtime,widgets.director,widgets.genres,widgets.release,
            widgetValues(app,kind,key=>!key.startsWith('hub-') && (!headerOption(key)||key==='linked-facts.genres')),
            kind==='tv-season' && widgetValues(app,'tv-episode',key=>key.startsWith('episode-review.'))])
    };
}

export function bindMediaCustomization(app:App,read:()=>LibrarySettings):()=>void {
    const binding:Binding={read,last:settingsSignature(read()),listeners:new Set(),profiles:{},versions:new Map()};
    bindings.set(app,binding);
    const unsubscribe=watchMovieCustomization(app,()=>refreshMediaCustomization(app));
    const remove=bindWidgetSettings(app,{
        read:()=>read().mediaCustomization?.options,
        devices:()=>read().mediaCustomization?.devices,
        revision:scope=>{
            let version=binding.versions.get(scope);
            if(version===undefined) {
                version=JSON.stringify(titleKind(scope)?titlePresentation(app,scope,false):widgetValues(app,scope,()=>true));
                binding.versions.set(scope,version);
            }
            return version;
        },
    });
    return ()=>{unsubscribe(); remove(); binding.listeners.clear(); if(bindings.get(app)===binding) bindings.delete(app);};
}
export function watchMediaCustomization(app:App,listener:()=>void) {
    const binding=bindings.get(app);
    if(!binding) return watchMovieCustomization(app,listener);
    binding.listeners.add(listener);
    return ()=>{binding.listeners.delete(listener);};
}
export function refreshMediaCustomization(app:App):boolean {
    const binding=bindings.get(app);
    if(!binding) return false;
    const next=settingsSignature(binding.read());
    if(next===binding.last) return false;
    binding.last=next;
    binding.profiles={};
    binding.versions.clear();
    for(const listener of [...binding.listeners]){
        if(bindings.get(app)!==binding||!binding.listeners.has(listener)) continue;
        try {listener();} catch(error){reportError('runtime',error);}
    }
    return true;
}
export function mediaLabelSignature(app:App):string {
    return JSON.stringify(['movie','book','game','tv-show'].map(k=>titleProfile(app,k as TitleKind).labels));
}
export function mediaStatusLabel(app:App|null|undefined,medium:string,status:string,fallback?:string):string {
    const kind=statusKind(medium);
    if(!kind||!Object.hasOwn(stock[kind].labels,status)) return fallback??status;
    const label=titleProfile(app,kind).labels[status];
    return label!==stock[kind].labels[status] ? label : fallback??label;
}
// Movie v1 accepted names that differ only by accent. Match that spelling
// first, and only use an accent-insensitive match if it has a single owner.
export function resolveStatusName(text:string, states:readonly string[], alias:(state:string)=>string|undefined):string {
    const exact=exactStatusKey(text);
    for(const state of states) if(exactStatusKey(state)===exact) return state;
    const folded=normalize(text);
    let candidate:string|undefined, ambiguous=false;
    for(const state of states) {
        const name=alias(state);
        if(name&&exactStatusKey(name)===exact) return state;
        if(normalize(state)===folded||(name&&normalize(name)===folded)) {
            if(candidate) ambiguous=true;
            candidate=state;
        }
    }
    return ambiguous ? text : candidate??text;
}
export function mediaStatusValue(app:App|null|undefined,medium:string,label:string):string {
    const kind=statusKind(medium);
    if(!kind) return label;
    const {labels}=titleProfile(app,kind);
    return resolveStatusName(label,titleStatuses(kind),s=>labels[s]!==stock[kind].labels[s]?labels[s]:undefined);
}
