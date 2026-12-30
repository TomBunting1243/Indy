import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ToggleComponent,type App} from 'obsidian';
import {installObsidianDom} from './obsidian-mock';
import {defaultCustomizationDraft} from '../src/media-customization';
import {appMovieWidgets,bindWidgetSettings,checkedWidgetLayers,checkedWidgetSettings,movieWidgets,preserveDormantWidgets,
    resolveWidget,widgetChoice,widgetEnabled,widgetValues,widgetPreference,widgetSpecs,widgetScopes,type WidgetSettings} from '../src/widget-settings';
import {paintWidgetEditor,paintWidgetSample,type WidgetEditorState} from '../src/widget-custom-editor';
import {customizationIndex,matchSettings,paintCustomizationSearch} from '../src/customization-search';

beforeEach(()=>installObsidianDom());
afterEach(()=>document.body.replaceChildren());

it('resolves device scope before device shared, base scope, base shared and default, with explicit equality',()=>{
    const key='history.rows';
    const base={movie:{[key]:'10'},all:{[key]:'5'}};
    const devices={mobile:{options:{all:{[key]:'3'}}},desktop:{options:{movie:{[key]:'5'}}}};
    const mobile=()=>resolveWidget(base,devices,'mobile','movie',key);
    expect(mobile()).toEqual({value:'3',source:'all',layer:'mobile'});
    expect(resolveWidget(base,devices,'desktop','movie',key)).toEqual({value:'5',source:'movie',layer:'desktop'});
    expect(resolveWidget(base,devices,'base','movie',key)).toEqual({value:'10',source:'movie',layer:'base'});
    expect(widgetPreference(base,'movie',key)).toEqual({value:'10',source:'movie'});
    Object.assign(devices.mobile.options,{movie:{[key]:'3'}});
    expect(mobile()).toEqual({value:'3',source:'movie',layer:'mobile'});
    expect(resolveWidget(base,devices,'mobile','tv-episode',key)).toEqual({value:'all',source:'default',layer:'default'});
    expect(resolveWidget(base,undefined,'mobile','tv-season',key)).toEqual({value:'5',source:'all',layer:'base'});
});

it('validates every eligible scope and option without accepting desktop-only mobile choices',()=>{
    expect(widgetSpecs).toHaveLength(72);
    expect(widgetSpecs.flatMap(spec=>spec.options)).toHaveLength(185);
    for(const spec of widgetSpecs) for(const option of spec.options) {
        for(const scope of widgetScopes(spec,option)) {
            const key=spec.id+'.'+option.id;
            for(const device of ['desktop','mobile'] as const) {
                const entry={[device]:{options:{[scope]:{[key]:option.default}}}};
                if(device==='mobile'&&option.desktopOnly) expect(()=>checkedWidgetLayers(entry)).toThrow();
                else {
                    const devices=checkedWidgetLayers(entry);
                    expect(devices).toEqual(entry);
                    expect(resolveWidget({},devices,device,scope,key)).toEqual({value:option.default,source:scope,layer:device});
                }
            }
        }
    }
});

it('rejects malformed nested choices and protects dormant History from preset replacement',()=>{
    for(const invalid of [{},{mobile:{}},{desktop:{movie:{}}},{phone:{movie:{stills:false}}},{mobile:{movie:{runtime:true}}},
        {mobile:{movie:{genres:'true'}}},{mobile:{options:{all:{'home.add':true}}}},{mobile:{movie:{director:'show'},other:{}}},
        {desktop:{movie:{constructor:true}}},{desktop:{options:{'tv-episode':{'history.rows':'5'}}}},
        JSON.parse('{"mobile":{"movie":{"__proto__":true}}}')]) expect(()=>checkedWidgetLayers(invalid)).toThrow();
    const current=checkedWidgetSettings({'tv-episode':{'history.rows':'3','history.reverse':true,'history.grade':true}});
    const next:WidgetSettings={'tv-episode':{'history.rows':'5','history.grade':false}};
    preserveDormantWidgets(current,next);
    expect(next).toEqual({'tv-episode':{'history.rows':'3','history.reverse':true,'history.grade':false}});
    preserveDormantWidgets({},next);
    expect(next).toEqual({'tv-episode':{'history.grade':false}});
});

it('resolves per app without projecting device choices back into the editable Movie profile',()=>{
    const app={} as App;
    const draft=defaultCustomizationDraft();
    const base=draft.profiles.movie.widgets;
    base.director='hide';
    const release=bindWidgetSettings(app,{read:()=>draft.options,device:()=>'mobile',revision:()=>'',
        devices:()=>({mobile:{options:{movie:{'header.cover':false,'history.rows':'3'}},movie:{director:'default',stills:false}}})});
    expect(widgetChoice(app,'movie','history.rows')).toBe('3');
    expect(widgetEnabled(app,'movie','header.cover')).toBe(false);
    expect(widgetValues(app,'movie',key=>key==='header.cover')).toEqual([false]);
    expect(appMovieWidgets(app,base)).toMatchObject({director:'default',stills:false});
    expect(base).toMatchObject({director:'hide',stills:true});
    release();
    expect(widgetEnabled(app,'movie','header.cover')).toBe(true);
});

it('edits and prunes the selected layer, keeps equal switches and previews device choices',()=>{
    const draft=defaultCustomizationDraft();
    draft.profiles.movie.widgets.runtime='hide';
    draft.options={all:{'history.rows':'5'},movie:{'history.rows':'10'}};
    const state:WidgetEditorState={selected:'history',example:'long'};
    const root=document.body.createDiv(),sample=document.body.createDiv();
    const find=(key:string)=>root.querySelector<HTMLSelectElement>('[data-fd-control="'+key+'"]')!;
    const select=(key:string,value:string)=>{const el=find(key);el.value=value;el.dispatchEvent(new Event('change'));};
    const preview=()=>{sample.empty();paintWidgetSample(sample,'movie',draft.options,state,'Queue',draft.devices);};
    paintWidgetEditor(root,'movie',draft.options,state,new AbortController().signal,preview,
        (parent,label,key,value,change)=>{
            const toggle=new ToggleComponent(parent).setValue(value).onChange(change);
            toggle.toggleEl.dataset.fdControl=key;
            return ()=>{};
        },(_el,_title,_warning,_label,apply)=>apply(),draft);
    select('widget-device','mobile');
    expect(draft.devices).toBeUndefined();
    for(const [key] of movieWidgets) expect(find(key)).toBeTruthy();
    select('runtime','default');
    expect(draft.devices?.mobile?.movie?.runtime).toBe('default');
    expect(draft.profiles.movie.widgets.runtime).toBe('hide');
    select('widget-scope','all');
    select('history.rows','3');
    expect(root.querySelector('details[data-option="history.rows"]')?.textContent).toContain('Resetting the shared choice restores 10 rows');
    select('widget-scope','movie');
    expect(sample.textContent).toContain('Up to 3 shown initially');
    root.querySelector<HTMLButtonElement>('details[data-option="history.grade"] button')!.click();
    expect(draft.devices?.mobile?.options?.movie).toEqual({'history.grade':true});
    root.querySelector<HTMLButtonElement>('.mc-box .fd-btn--secondary')!.click();
    select('widget-scope','all');
    select('history.rows','');
    select('runtime','');
    expect(draft.devices).toBeUndefined();
    expect(draft.options.movie?.['history.rows']).toBe('10');
});

it('indexes each concrete option and approved property once and respects shared TV labels',()=>{
    const draft=defaultCustomizationDraft();
    draft.profiles.book.reads=[{id:'page_alt',propertyName:'Páginas leídas',type:'number',target:'current_page'}];
    draft.profiles['tv-show'].labels.Queue='Next up';
    const rows=customizationIndex(draft,'tv-episode');
    const find=(text:string)=>matchSettings(rows,text,'tv-episode');
    expect(find('tv episode history rows')).toHaveLength(0);
    expect(find('tv episode history grade')[0].to.focus).toBe('history.grade');
    expect(find('paginas_leidas')[0].to.focus).toBe('property-current_page');
    expect(find('tv status next up').map(row=>row.to)).toEqual([{kind:'tv-episode',area:'status',focus:'label-Queue'}]);
    expect(find('movie widget details runtime')[0].to.widget).toEqual({movie:'runtime'});
    expect(find('movie favorite')).toEqual(find('movie favourite'));
    expect(find('movie rating')).toEqual(find('movie grade'));
    for(const spec of widgetSpecs) for(const option of spec.options) for(const scope of option.kinds??spec.kinds) {
        expect(rows.filter(({to:{widget}})=>widget&&'id' in widget&&widget.id===spec.id&&widget.scope===scope&&widget.option===option.id)).toHaveLength(1);
    }
});

it('pages search results, routes keyboard selection and refuses stale labels and listeners',()=>{
    const root=document.body.createDiv(),draft=defaultCustomizationDraft();
    const host=new AbortController(),go=vi.fn(),close=vi.fn();
    const input=paintCustomizationSearch(root,draft,'book',host.signal,go,close,'widget');
    const buttons=()=>[...root.querySelectorAll('button')];
    expect(buttons()).toHaveLength(14);
    buttons()[12].click();
    expect(buttons()).toHaveLength(26);
    const key=(key:string)=>input.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));
    key('ArrowDown');
    expect(document.activeElement).toBe(buttons()[0]);
    input.value='book status queue';
    input.dispatchEvent(new Event('input'));
    expect(root.querySelector('[role=status]')?.textContent).toBe('1 matching setting');
    draft.profiles.book.labels.Queue='Someday';
    buttons()[0].focus();
    buttons()[0].click();
    expect(go).not.toHaveBeenCalled();
    expect(root.textContent).toContain('setting changed');
    expect(document.activeElement).toBe(root.querySelector('[role=status]'));
    key('Enter');
    expect(go).toHaveBeenCalledWith({kind:'book',area:'status',focus:'label-Queue'});
    key('Escape');
    expect(close).toHaveBeenCalledOnce();
    host.abort();
    buttons()[0].click();
    expect(go).toHaveBeenCalledOnce();
});

it.each(['unchanged','query','status','mapping','spelling','unavailable','closed'])('rechecks native results after loading the editor (%s)',scenario=>{
    const draft=defaultCustomizationDraft(),host=new AbortController(),go=vi.fn();
    const root=document.body.createDiv(),input=root.createEl('input');
    draft.profiles.book.reads=[{id:'page_alt',propertyName:'Pages read',type:'number',target:'current_page'}];
    input.value=['mapping','spelling'].includes(scenario)?'book properties current_page':'book status queue';
    paintCustomizationSearch(root,draft,'book',host.signal,go,vi.fn(),input.value,input,()=>{
        if(unavailable) throw Error('Unavailable');
        return draft;
    });
    let unavailable=false;
    root.querySelector('button')!.click();
    expect(go).toHaveBeenCalledOnce();
    const valid=go.mock.calls[0][1] as ()=>boolean;
    if(scenario==='query') {input.value='book';input.dispatchEvent(new Event('input'));}
    if(scenario==='status') draft.profiles.book.labels.Queue='Soon';
    if(scenario==='mapping') draft.profiles.book.reads[0].propertyName='Progress';
    if(scenario==='spelling') draft.profiles.book.reads[0].propertyName='Pages-read';
    if(scenario==='closed') host.abort();
    unavailable=scenario==='unavailable';
    expect(valid()).toBe(scenario==='unchanged');
    if(['mapping','spelling','status','unavailable'].includes(scenario)) expect(root.textContent).toContain('setting changed');
});
