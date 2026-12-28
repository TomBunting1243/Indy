import type {App} from 'obsidian';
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
export function widgetPreference(settings:WidgetSettings,scope:WidgetScope,key:string):
    {value:WidgetValue; source:WidgetScope|'default'} {
    const entry=options.get(key);
    if (!entry) throw invalid();
    const {option,scopes}=entry;
    if (scopes.includes(scope)) {
        const own=settings[scope]?.[key];
        if (accepts(option,own)) return {value:own,source:scope};
        const shared=settings.all?.[key];
        if (scopes[0]==='all' && accepts(option,shared)) return {value:shared,source:'all'};
    }
    return {value:option.default,source:'default'};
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

type Binding = {read:()=>WidgetSettings|undefined; revision:(scope:WidgetScope)=>string};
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
    return widgetPreference(binding?.read() ?? empty,scope,key).value;
}
export const widgetEnabled=(app:App|null|undefined,scope:WidgetScope,key:string) => widgetValue(app,scope,key)===true;
export const widgetChoice=(app:App|null|undefined,scope:WidgetScope,key:string) => String(widgetValue(app,scope,key));
