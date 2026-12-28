import type {App,BasesAllOptions,BasesViewConfig} from 'obsidian';
import {discoveryWidgets} from './discovery-widget-options';
import {widgetValue} from './widget-settings';

// Use a distinct native value for inheritance. Native defaults such as badge-property
// stay entirely under Obsidian's control, even when their value looks like a default.
const options=(kind:string)=>discoveryWidgets.find(spec=>spec.id==='library-'+kind)!.options;
export function presentationOptions(kind:string):BasesAllOptions[] {
    return options(kind).map(option=>({
        type:'dropdown' as const,key:'library-'+option.id,displayName:option.label,default:'inherit',
        options:{inherit:'Use Library default',...(option.choices??{yes:'Yes',no:'No'})},
    }));
}

export function basePresentation(app:App,config:BasesViewConfig|undefined,kind:string) {
    const result:Record<string,string|boolean>={};
    for(const {id,choices} of options(kind)) {
        const selected=config?.get('library-'+id);
        result[id]=typeof selected==='string'&&choices&&Object.hasOwn(choices,selected)?selected
            : !choices&&(selected==='yes'||selected==='no')?selected==='yes'
            : widgetValue(app,'library','library-'+kind+'.'+id);
    }
    return result;
}
