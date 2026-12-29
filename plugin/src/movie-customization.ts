import type {App} from 'obsidian';
import {DocumentIssue} from './document-defaults';
import {propertyRegistry} from './property-registry';
import {serviceOwnedProperty} from './service-owned-property';
import {reportError} from './error-report';

export type MovieStatus = 'Queue'|'Backlog'|'Index'|'Completed';
export type MovieFactMode = 'default'|'show'|'hide';
export type MovieFieldType = 'text'|'number'|'checkbox'|'date'|'list';
export interface MovieField {id:string; key:string; type:MovieFieldType; ask:boolean; show:boolean}
export type MovieValues = Record<string, string | number | boolean | string[]>;
export interface MovieCustomization {
    version:1;
    labels:Record<MovieStatus,string>;
    fields:MovieField[];
    widgets:{stills:boolean; playlist:boolean; runtime:MovieFactMode; director:MovieFactMode; genres:boolean; release:boolean};
}

export const MOVIE_STATUSES:readonly MovieStatus[] = ['Queue','Backlog','Index','Completed'];
export function defaultMovieCustomization(): MovieCustomization {
    return {version:1,
        labels:{Queue:'Queue',Backlog:'Backlog',Index:'Index',Completed:'Watched'},
        fields:[], widgets:{stills:true,playlist:true,runtime:'default',director:'default',genres:true,release:true}};
}
const stock = defaultMovieCustomization();
export const movieFieldKey = (key:string) => key.normalize('NFKC').toLowerCase().replace(/[\s_-]+/gu,'');
export function movieFieldId(key:string):string {
    const id = key.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/gu,'_').replace(/^_+|_+$/gu,'');
    return (/^[a-z]/u.test(id) ? id : id ? 'field_'+id : 'field').slice(0,64);
}
const reserved = new Set([...propertyRegistry.flatMap(p=>[p.key,...p.aliases]), ...Object.getOwnPropertyNames(Object.prototype),
    'prototype','toJSON','position','aliases','alias','tag','tags','cssclass','cssclasses','publish','permalink','description','dispatch',
    'display_cover','display_banner','poster_url','banner_url','jack_preview_of','Movie Schema Version','Series','Show','Season','Episode','Episode Number','Code',
    'Status','Type','Title','Year','Rating','Favorite','Genres','Director','Runtime','Release Date','Playlists','Collections','Movie Playlist',
    // The personal writer and review ledger own some names outside the generated registry.
    'Backlog Position','Queue Position','Year Rank','Review Added','Completed','FinishedWatching','Season Started',
    'SeriesStarted','SeriesFinished','Downloaded','StartedWatching','HLTB Main','Playlist Completed','Playlist Completed Date',
    'library_connections_pinned','library_connections_hidden','Metadata Sources','Metadata Checked At','Metadata Review Status',
    'box_office_data','box_office_source','box_office_data_as_of','release_date_type','release_date_region','release_date_source','release_date_precision',
    'Wikipedia','Wikipedia URL','Rotten Tomatoes URL','rt_url',
    'production_budget_usd','domestic_gross_usd','international_gross_usd','worldwide_gross_usd','tmdb_id','imdb_id','tmdb_rating'
].map(movieFieldKey));
function protectedName(name:string) {
    const words=name.normalize('NFKD').replace(/\p{M}/gu,'')
        .replace(/([A-Z])([A-Z][a-z])/gu,'$1 $2').replace(/([a-z0-9])([A-Z])/gu,'$1 $2');
    const ascii=movieFieldKey(words).replace(/[^a-z0-9]/gu,'');
    return /playthroughprovenance|apikey|apitoken|awssecret|accesstoken|refreshtoken|authtoken|clientsecret|authorization|authheader|basicauth|sessioncookie|password|passphrase|passwd|credential|privatekey|accesskey|clientid/u.test(ascii)||
        /(?:^|[ _-])(?:tokens?|secrets?|auth|bearer|cookies?)(?:[ _-]|$)/iu.test(words);
}
export function reservedMovieProperty(name:string) {
    const key=movieFieldKey(name);
    return protectedName(name) || reserved.has(key) || serviceOwnedProperty(name.normalize('NFKC')) || /^ep\d+(?:watched|rating|favorite)$/u.test(key) ||
        /^(?:jack|folio|library|tmdb|imdb|igdb)|(?:apikey|secret|token|password|credential|authorization)$/u.test(key);
}
const invalid = () => new DocumentIssue('Check your Movie customization settings. This version of Library cannot use them safely.');
function exact(value:unknown, keys:readonly string[]) {
    if (!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).length!==keys.length || keys.some(k=>!Object.hasOwn(value,k))) throw invalid();
}
const statusKey = (s:string)=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
// Canonical IDs are immutable. Display names must still come from the current app.
const canonicalStatuses = new Map(MOVIE_STATUSES.map(state=>[statusKey(state),state] as const));
const reservedStatuses = new Map(canonicalStatuses);
for(const state of MOVIE_STATUSES) reservedStatuses.set(statusKey(stock.labels[state]),state);
export const maxMovieFields = 32;
export function validateMovieCustomization(c:MovieCustomization):void {
    exact(c,Object.keys(stock)); exact(c.labels,MOVIE_STATUSES); exact(c.widgets,Object.keys(stock.widgets));
    const {runtime, director, ...switches} = c.widgets;
    if(c.version!==1 || !Array.isArray(c.fields) || !Object.values(switches).every(v=>typeof v==='boolean') ||
        ![runtime, director].every(mode=>mode==='default' || mode==='show' || mode==='hide')) throw invalid();
    const used = new Set<string>();
    for(const state of MOVIE_STATUSES){
        const name = c.labels[state];
        if(typeof name!=='string' || !name.trim() || name!==name.trim() || name.length>48 || /[\p{Cc}\p{Cf},:"|<>{}[\]#\\]/u.test(name))
            throw new DocumentIssue('Use a short, plain status name without leading or trailing spaces.');
        const key=statusKey(name), owner=reservedStatuses.get(key);
        if(used.has(key) || (owner && owner!==state)
            || ['upcoming','wishlist','watching','reading','in progress','abandoned'].includes(key))
            throw new DocumentIssue('Give each Movie status a distinct name. Keep existing status names for their own meaning.');
        used.add(key);
    }
    if(c.fields.length>maxMovieFields) throw new DocumentIssue('Use up to 32 personal Movie properties.');
    const keys=new Set<string>(), ids=new Set<string>();
    for(const f of c.fields){
        exact(f,['id','key','type','ask','show']);
        if(typeof f.id!=='string'|| !/^[a-z][a-z0-9_]{0,63}$/u.test(f.id) || Object.hasOwn(Object.prototype,f.id) ||
            f.id==='prototype' || ids.has(f.id)) throw new DocumentIssue('Each personal property needs a unique field name.');
        ids.add(f.id);
        if(typeof f.key!=='string'|| !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,63}$/u.test(f.key) || f.key.trim()!==f.key)
            throw new DocumentIssue('Start each property with a letter or number. Use letters, numbers, spaces, hyphens or underscores.');
        const key = movieFieldKey(f.key);
        if(reservedMovieProperty(f.key))
            throw new DocumentIssue('This property name is reserved. Choose another name for your Movie property.');
        if(keys.has(key)) throw new DocumentIssue('Two Movie properties have the same name. Choose distinct names.');
        keys.add(key);
        if(!['text','number','checkbox','date','list'].includes(f.type) || typeof f.ask!=='boolean' || typeof f.show!=='boolean') throw invalid();
    }
}

// Reject unknown versions as a unit. Keep the original object on disk on unrelated saves.
export function readMovieCustomization(raw:unknown):MovieCustomization | undefined {
    if(raw===undefined)return;
    try {
        const value={...raw as MovieCustomization & {template?:unknown;after?:unknown}};
        // Accept only the inert v1 placeholders. Leave any other version untouched on disk.
        if('template' in value||'after' in value) {
            if(value.template!==''||value.after!=='summary') return;
            delete value.template;
            delete value.after;
        }
        // Earlier drafts used a switch for generated facts. False never meant
        // that an existing Markdown row was deliberately hidden by the author.
        const savedWidgets:unknown = value.widgets;
        if (savedWidgets && typeof savedWidgets==='object' && !Array.isArray(savedWidgets)) {
            const options:Record<string,unknown> = {...savedWidgets};
            for (const key of ['runtime','director']) {
                if (!Object.hasOwn(options,key) || options[key]===false) options[key]='default';
                else if (options[key]===true) options[key]='show';
            }
            value.widgets=options as MovieCustomization['widgets'];
        }
        if (!Array.isArray(value.fields) || value.fields.length>maxMovieFields) return;
        value.fields=value.fields.map(field=>{
            if (!Object.hasOwn(field,'propertyName')) return field;
            exact(field,['id','propertyName','type','ask','show']);
            const {propertyName,...rest}=field as MovieField & {propertyName:string};
            return {...rest,key:propertyName};
        });
        validateMovieCustomization(value);
        const {labels,fields,widgets}=value;
        return {version:1,labels:{...stock.labels,...labels},fields:fields.map(({id,key,type,ask,show})=>({id,key,type,ask,show})),widgets:{...stock.widgets,...widgets}};
    } catch {return undefined;}
}
// The global settings sanitizer reserves the key named "key" for secrets. Never
// weaken that rule. Store personal field names under an unambiguous wire name.
export function storedMovieCustomization(raw:unknown) {
    const value=readMovieCustomization(raw);
    if(!value) throw invalid();
    return {...value, template:'', after:'summary', fields:value.fields.map(({key,...field})=>({...field,propertyName:key}))};
}
interface Binding {
    read:()=>MovieCustomization|undefined;
    invalid:()=>boolean;
    listeners:Set<()=>void>;
    last:string;
}
const bindings=new WeakMap<App,Binding>();
export function bindMovieCustomization(app:App, read:Binding['read'], invalid:Binding['invalid']=()=>false):()=>void {
    const binding:Binding={read,invalid,listeners:new Set(),last:JSON.stringify(read()??stock)};
    bindings.set(app,binding);
    return ()=>{binding.listeners.clear();if(bindings.get(app)===binding) bindings.delete(app);};
}
export function movieCustomization(app?:App|null):MovieCustomization {
    return (app && bindings.get(app)?.read()) || stock;
}
export function assertMovieCustomization(app:App):MovieCustomization {
    if(bindings.get(app)?.invalid()) throw invalid();
    return movieCustomization(app);
}
export function watchMovieCustomization(app:App, listener:()=>void):()=>void {
    const binding=bindings.get(app);
    binding?.listeners.add(listener);
    return ()=>binding?.listeners.delete(listener);
}
export function refreshMovieCustomization(app:App):boolean {
    const binding=bindings.get(app);
    if(!binding)return false;
    const now=JSON.stringify(movieCustomization(app));
    if(binding.last===now)return false;
    binding.last=now;
    for(const listener of [...binding.listeners]) {
        // An earlier redraw can tear down other views in this same dispatch.
        if(bindings.get(app)!==binding || !binding.listeners.has(listener)) continue;
        try {listener();} catch(error){reportError('runtime',error);}
    }
    return true;
}
export function movieStatusLabel(app:App|null|undefined, status:string, fallback?:string):string {
    if(!Object.hasOwn(stock.labels,status)) return fallback??status;
    const state=status as MovieStatus;
    const label=movieCustomization(app).labels[state];
    return label!==stock.labels[state] ? label : fallback??label;
}
export function movieStatusValue(app:App|null|undefined,label:string):string {
    const key=statusKey(label), canonical=canonicalStatuses.get(key);
    if(canonical)return canonical;
    const {labels}=movieCustomization(app);
    return MOVIE_STATUSES.find(s=>labels[s]!==stock.labels[s] && statusKey(labels[s])===key)??label;
}
