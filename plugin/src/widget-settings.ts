import {Platform,type App} from 'obsidian';
import type {MovieCustomization} from './movie-customization';
import type {WidgetTarget} from './customization-routes';
import {DocumentIssue} from './document-defaults';
import type {TitleKind} from './media-customization';
import {relatedWidgets} from './related-widget-options';
import {titleWidgets} from './title-widget-options';
import {specialWidgets} from './special-widget-options';
import {homeWidgets} from './home-widget-options';
import {discoveryWidgets} from './discovery-widget-options';
import {supportWidgets} from './support-widget-options';

export type WidgetScope = TitleKind | 'playlist' | 'library' | 'all';
export type WidgetValue = boolean | string;
export type WidgetSettings = Partial<Record<WidgetScope, Record<string, WidgetValue>>>;
export interface WidgetOption {
    id:string;
    label:string;
    default:WidgetValue;
    desktopOnly?:boolean;
    kinds?:readonly TitleKind[];
    choices?:Record<string,string>;
    description?:string;
}
export interface WidgetSpec {
    id:string;
    label:string;
    kinds:readonly Exclude<WidgetScope,'all'>[];
    options:readonly WidgetOption[];
    description?:string;
}

export const widgetSpecs:readonly WidgetSpec[] = [
    ...titleWidgets, ...relatedWidgets, ...specialWidgets, ...homeWidgets, ...supportWidgets, ...discoveryWidgets,
];
export function widgetScopes(spec:WidgetSpec, option?:WidgetOption):WidgetScope[] {
    const kinds = option?.kinds ?? spec.kinds;
    return kinds.length > 1 ? ['all',...kinds] : [...kinds];
}
export function widgetOptions(spec:WidgetSpec, scope:WidgetScope) {
    return spec.options.filter(option => widgetScopes(spec,option).includes(scope));
}

// The same bounded set of options drives display, the editor and disk validation.
// A per-kind choice may intentionally equal the current shared or factory default.
const options = new Map<string,{option:WidgetOption; scopes:WidgetScope[]; stored:WidgetScope[]}>();
for (const spec of widgetSpecs) {
    const stored = widgetScopes(spec);
    for (const option of spec.options) options.set(spec.id+'.'+option.id,{option,stored,scopes:option.kinds ? widgetScopes(spec,option) : stored});
}
const invalid = () => new DocumentIssue('Check the saved widget options before continuing.');
const accepts = (option:WidgetOption,value:unknown):value is WidgetValue =>
    typeof option.default==='boolean' ? typeof value==='boolean' :
        typeof value==='string' && !!option.choices && Object.hasOwn(option.choices,value);

export function setWidgetPreference(settings:WidgetSettings,scope:WidgetScope,key:string,value?:WidgetValue) {
    const entry = options.get(key);
    if (!entry?.scopes.includes(scope) || (value!==undefined && !accepts(entry.option,value))) throw invalid();
    if (value!==undefined) {
        (settings[scope] ??= {})[key]=value;
    } else if (settings[scope]) {
        delete settings[scope][key];
        if (!Object.keys(settings[scope]).length) delete settings[scope];
    }
}
export function checkedWidgetSettings(raw:unknown):WidgetSettings {
    if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw invalid();
    const settings:WidgetSettings={};
    for (const [scope,prefs] of Object.entries(raw as Record<string,unknown>)) {
        if (!prefs || typeof prefs!=='object' || Array.isArray(prefs) || !Object.keys(prefs).length) throw invalid();
        for (const [key,value] of Object.entries(prefs)) {
            // Keep old per-episode History choices on disk even when the current view cannot use them.
            const entry = options.get(key);
            if (!entry?.stored.includes(scope as WidgetScope) || !accepts(entry.option,value)) throw invalid();
            (settings[scope as WidgetScope] ??= {})[key]=value;
        }
    }
    return settings;
}
export type Device='mobile'|'desktop';
export type Layer=Device|'base';
type MovieWidgets=MovieCustomization['widgets'];
export type MovieKey=keyof MovieWidgets;
export type WidgetLayers=Partial<Record<Device,{options?:WidgetSettings;movie?:Partial<MovieWidgets>}>>;
export const movieWidgets:[MovieKey,string][]=[
    ['stills','Stills'],['playlist','Playlist'],['director','Director'],['runtime','Runtime'],['release','Release date'],['genres','Genres'],
];
export const factModes={default:'Default',show:'Show',hide:'Hide'};
export const movieDefault=(key:MovieKey)=>key==='director'||key==='runtime'?'default':true;
export const widgetDevice=():Device=>Platform.isMobile?'mobile':'desktop';

const entries=(value:unknown)=>{
    if(!value||typeof value!=='object'||Array.isArray(value)||!Object.keys(value).length||
        (Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)) throw invalid();
    return Object.entries(value as Record<string,unknown>);
};
const movieChoice=(key:MovieKey,value:unknown)=>movieDefault(key)===true?typeof value==='boolean':
    typeof value==='string'&&Object.hasOwn(factModes,value);

export function checkedWidgetLayers(raw:unknown):WidgetLayers {
    const result:WidgetLayers={};
    for(const [device,layer] of entries(raw)) {
        if(device!=='mobile'&&device!=='desktop') throw invalid();
        const checked:NonNullable<WidgetLayers[Device]>=result[device]={};
        for(const [area,settings] of entries(layer)) {
            if(area==='options') {
                const prefs:WidgetSettings=checked.options={};
                for(const [scope,values] of entries(settings)) {
                    for(const [key,value] of entries(values)) {
                        if(device==='mobile'&&options.get(key)?.option.desktopOnly) throw invalid();
                        setWidgetPreference(prefs,scope as WidgetScope,key,value as WidgetValue);
                        if(value===undefined) throw invalid();
                    }
                }
            } else if(area==='movie') {
                const movie:Partial<MovieWidgets>=checked.movie={};
                for(const [key,value] of entries(settings)) {
                    if(!movieWidgets.some(([k])=>k===key)||!movieChoice(key as MovieKey,value)) throw invalid();
                    Object.assign(movie,{[key]:value});
                }
            } else throw invalid();
        }
    }
    return result;
}

// Preserve dormant legacy data from the active settings, never from a preset.
export function preserveDormantWidgets(current:WidgetSettings,next:WidgetSettings) {
    for(const [key,{scopes,stored}] of options) for(const scope of stored) {
        if(scopes.includes(scope)) continue;
        const old=current[scope]?.[key];
        if(old!==undefined) (next[scope]??={})[key]=old;
        else if(next[scope]) {
            delete next[scope][key];
            if(!Object.keys(next[scope]).length) delete next[scope];
        }
    }
}

export interface WidgetResult {value:WidgetValue;source:WidgetScope|'default';layer:Layer|'default'}
export function resolveWidget(base:WidgetSettings,devices:WidgetLayers|undefined,device:Layer,scope:WidgetScope,key:string):WidgetResult {
    const entry=options.get(key);
    if(!entry) throw invalid();
    const {option,scopes}=entry;
    if(scopes.includes(scope)&&!(device==='mobile'&&option.desktopOnly)) {
        for(let layer:Layer=device;;layer='base') {
            const prefs:WidgetSettings|undefined=layer==='base'?base:devices?.[layer]?.options;
            const own=prefs?.[scope]?.[key];
            if(accepts(option,own)) return {value:own,source:scope,layer};
            const shared=prefs?.all?.[key];
            if(scopes[0]==='all'&&accepts(option,shared)) return {value:shared,source:'all',layer};
            if(layer==='base') break;
        }
    }
    return {value:option.default,source:'default',layer:'default'};
}
export function widgetPreference(settings:WidgetSettings,scope:WidgetScope,key:string) {
    const {value,source}=resolveWidget(settings,undefined,'base',scope,key);
    return {value,source};
}
export function resolveMovieWidget<K extends MovieKey>(base:MovieWidgets,devices:WidgetLayers|undefined,device:Layer,key:K) {
    const choice=device==='base'?undefined:devices?.[device]?.movie?.[key];
    return choice!==undefined&&movieChoice(key,choice)?{value:choice,layer:device}:{value:base[key],layer:'base' as const};
}
export function resolveMovieWidgets(base:MovieWidgets,devices:WidgetLayers|undefined,device:Layer):MovieWidgets {
    if(device==='base'||!devices?.[device]?.movie) return base;
    const result={...base};
    for(const [key] of movieWidgets) Object.assign(result,{[key]:resolveMovieWidget(base,devices,device,key).value});
    return result;
}
export function widgetLayer(devices:WidgetLayers|undefined,target:WidgetTarget):Layer {
    const device=widgetDevice(),layer=devices?.[device];
    if(!layer) return 'base';
    if('movie' in target) return layer.movie?.[target.movie]!==undefined?device:'base';
    const spec=widgetSpecs.find(item=>item.id===target.id);
    return spec&&widgetOptions(spec,target.scope).some(option=>
        (!target.option||option.id===target.option)&&resolveWidget({},devices,device,target.scope,target.id+'.'+option.id).layer===device)
        ? device:'base';
}

// Project the resolved values in registry order. Changing the source of an
// identical value (an explicit override, for example) changes no mounted UI.
export function widgetValues(app: App, scope: WidgetScope, include: (key: string) => boolean) {
    const values: WidgetValue[] = [];
    for (const [key, {scopes}] of options) {
        if (scopes.includes(scope) && include(key)) values.push(widgetValue(app, scope, key));
    }
    return values;
}

type Binding = {devices?:()=>WidgetLayers|undefined; device?:()=>Layer; read:()=>WidgetSettings|undefined; revision:(scope:WidgetScope)=>string};
const bindings = new WeakMap<App,Binding>();
const empty:WidgetSettings={};
export function bindWidgetSettings(app:App,binding:Binding) {
    bindings.set(app,binding);
    return () => {if(bindings.get(app)===binding) bindings.delete(app);};
}
export function widgetRevision(app:App, scope:WidgetScope):string {
    return bindings.get(app)?.revision(scope) ?? '';
}
export function widgetValue(app:App|null|undefined,scope:WidgetScope,key:string):WidgetValue {
    const binding = app && bindings.get(app);
    return resolveWidget(binding?.read()??empty,binding?.devices?.(),binding?.device?.()??widgetDevice(),scope,key).value;
}
export function appMovieWidgets(app:App|null|undefined,widgets:MovieWidgets) {
    const binding=app&&bindings.get(app);
    return resolveMovieWidgets(widgets,binding?.devices?.(),binding?.device?.()??widgetDevice());
}
export const widgetEnabled=(app:App|null|undefined,scope:WidgetScope,key:string) => widgetValue(app,scope,key)===true;
export const widgetChoice=(app:App|null|undefined,scope:WidgetScope,key:string) => String(widgetValue(app,scope,key));
