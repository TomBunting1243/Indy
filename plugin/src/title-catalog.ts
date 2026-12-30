import type {TitleKind,TitleProfile} from './media-customization';
import {maxMovieFields,movieFieldId,movieFieldKey,reservedMovieProperty,type MovieFieldType} from './movie-customization';
import {mediaFields,type MediaField} from './media-fields';
import {DocumentIssue} from './document-defaults';

export interface TitleRead {
    propertyName:string;
    type:MovieFieldType;
    id:string;
    target?:string;
}

export const readKey=(name:string)=>movieFieldKey(name.normalize('NFKD').replace(/\p{M}/gu,''));
const unsafeIds=new Set([...Object.getOwnPropertyNames(Object.prototype),'prototype','toJSON'].map(movieFieldKey));
const dangerous=(id:string)=>unsafeIds.has(movieFieldKey(id));
export function readId(name:string,used:ReadonlySet<string>):string {
    const base=movieFieldId(name);
    let id=base;
    for(let n=2;used.has(id)||dangerous(id);n++) {
        const suffix='_'+String(n);
        id=base.slice(0,64-suffix.length)+suffix;
    }
    return id;
}

// Key ownership is independent of its value. Cache only built-in spellings,
// never the names discovered in the vault.
const spellings=new Map<TitleKind,Set<string>>();
function knownNames(kind:TitleKind) {
    let names=spellings.get(kind);
    if(!names) {
        names=new Set(mediaFields(kind).flatMap(f=>[f.key,...f.aliases]).map(readKey));
        spellings.set(kind,names);
    }
    return names;
}
export function canReadProperty(name:string,profile?:TitleProfile):boolean {
    if(typeof name!=='string'||!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,63}$/u.test(name)||name.trim()!==name||
        name.normalize('NFKC')!==name.normalize('NFC')||/[\p{Default_Ignorable_Code_Point}]/u.test(name)||
        /\p{Script=Latin}/u.test(name)&&/[\p{Script=Greek}\p{Script=Cyrillic}]/u.test(name)) return false;
    const key=readKey(name);
    const ascii=key.replace(/[^a-z0-9]/gu,'');
    if(reservedMovieProperty(name)||reservedMovieProperty(key)||
        /^(?:plex|radarr|sonarr|omdb|googlebooks|readwise|obsidian|dataview|templater|plugin|metadata|provenance|internal|private|ep\d|episode\d|s\d+e\d|auth(?:entication|orization|$)|basicauth|bearer|sessionid|sessioncookie|cookies?|arr(?:status|id|config)|keys?$)|(?:api|secrets?|tokens?|config(?:js|json|path)?|mediasync(?:json|config|path)?|url|uri|path|filename|schemaversion)$/u.test(ascii)||
        /^(?:arr|api|auth|service|source|schema|vault|cache|sync|system|provider|import|plugin|hidden|config|file|path|url|secret|token|password|credential|session|user|local|data|server)(?:[ _-]|$)/iu.test(name)) return false;
    return !profile||!(profile.fields.some(f=>readKey(f.key)===key)||profile.reads?.some(r=>readKey(r.propertyName)===key)||
        knownNames(profile.kind).has(key));
}

// Deliberately allowlist single-purpose catalog inputs. New fields default to
// their original spellings until their domain and ownership have been checked.
const targets=new Set(['runtime','genres','director','writer','starring','production_companies','distributor',
    'release_date','author','publisher','pages','current_page','format','developer','platforms','game_modes','network','created_by']);
export function acceptsAlias(field:MediaField,type:MovieFieldType):boolean {
    return targets.has(field.id)&&(field.kind==='minutes'?'number':field.kind)===type;
}

const examples={text:'Sam', number:'3', checkbox:'true', date:'2026-10-16', list:'Sam, Jo'};
export function validateReads(profile:TitleProfile,previous?:TitleProfile) {
    const {reads,kind}=profile;
    if(reads===undefined) return;
    const invalid=()=>new DocumentIssue('Check the property names, types and mappings. Use a different property for each field.');
    if(!Array.isArray(reads)||reads.length>maxMovieFields) throw invalid();
    const ids=new Set<string>(),keys=new Set<string>();
    const base={...profile,reads:undefined};
    for(const read of reads) {
        if(!read||typeof read!=='object'||Array.isArray(read)||!Object.hasOwn(read,'id')||
            !Object.hasOwn(read,'propertyName')||!Object.hasOwn(read,'type')||
            Object.keys(read).length!==(Object.hasOwn(read,'target')?4:3)) throw invalid();
        const {id,propertyName,type,target}=read;
        if(typeof id!=='string'||!/^[a-z][a-z0-9_]{0,63}$/u.test(id)||dangerous(id)||ids.has(id)||
            typeof type!=='string'||!Object.hasOwn(examples,type)||!canReadProperty(propertyName,base)) throw invalid();
        const key=readKey(propertyName);
        if(keys.has(key)) throw invalid();
        keys.add(key);
        ids.add(id);
        if('target' in read) {
            const field=mediaFields(kind).find(f=>f.id===target);
            if(!field||!acceptsAlias(field,type)) throw invalid();
        }
        const old=previous?.reads?.find(r=>r.id===id);
        if(old&&(old.propertyName!==propertyName||old.type!==type||old.target!==target)) throw invalid();
    }
}

export function titleFields(profile:TitleProfile):readonly MediaField[] {
    const {kind,reads,fields}=profile;
    const result=mediaFields(kind).filter(f=>f.source!=='Personal writing');
    for(const read of reads??[]) {
        const {id,type,propertyName:key,target}=read;
        if(target) {
            const i=result.findIndex(f=>f.id===target);
            if(i>=0&&!result[i].aliases.includes(key)) result[i]={...result[i],aliases:[...result[i].aliases,key]};
        } else result.push({id:'property.'+id,key,label:key,kind:type,example:examples[type],aliases:[],source:'From my notes',details:true});
    }
    if(kind==='book') result.push({id:'remaining_pages',key:'Remaining pages',label:'Remaining pages',
        kind:'number',example:'232',aliases:[],source:'Calculated',details:true});
    if(kind==='movie') for(const {id,key,type} of fields) result.push({
        id:'field.'+id,key,label:key,kind:type,example:examples[type],aliases:[],source:'My properties',details:false,
    });
    return result;
}
