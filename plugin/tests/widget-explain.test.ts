import {afterEach,beforeEach,expect,it} from 'vitest';
import {installObsidianDom} from './obsidian-mock';
import {paintWidgetEditor} from '../src/widget-custom-editor';
import type {TitleKind} from '../src/media-customization';
import type {WidgetSettings,WidgetScope} from '../src/widget-settings';

beforeEach(()=>installObsidianDom());
afterEach(()=>document.body.replaceChildren());

function open(kind:TitleKind,id:string,settings:WidgetSettings,scope?:WidgetScope) {
    const root=document.body.createDiv();
    const state={selected:id,scopes:scope?{[id]:scope}:undefined};
    paintWidgetEditor(root,kind,settings,state,new AbortController().signal,()=>{},()=>()=>{},()=>{});
    const info=(key:string)=>root.querySelector<HTMLDetailsElement>('details[data-option="'+id+'.'+key+'"]')!;
    return {root,info};
}

it.each(['5','10'])('explains an explicit Movie choice against a shared %s rows and follows reset',shared=>{
    const draft={movie:{'history.rows':'5'},all:{'history.rows':shared}};
    const original=structuredClone(draft);
    const {root,info}=open('movie','history',draft,'all');
    const summary=info('rows').querySelector('summary')!;
    expect(summary.textContent).toBe('Explain this result');
    summary.click();
    expect(info('rows').open).toBe(true);
    expect(info('rows').textContent).toContain('You chose 5 rows specifically for Movies');
    expect(info('rows').textContent).toContain('shared choice of '+shared+' rows');
    expect(info('rows').textContent).toContain('keeps the explicit choice for Movies');
    expect(draft).toEqual(original);
    const scope=root.querySelector<HTMLSelectElement>('[data-fd-control="widget-scope"]')!;
    scope.value='movie';
    scope.dispatchEvent(new Event('change'));
    expect(info('rows').open).toBe(true);
    root.querySelector<HTMLButtonElement>('[aria-label^="Use shared choice for Rows"]')!.click();
    expect(info('rows').textContent).toContain('Movies inherit the shared choice of '+shared+' rows');
    expect(draft).toEqual({all:original.all});
});

it('does not activate a retained episode override for shared multi-row history',()=>{
    const {info}=open('tv-episode','history',{all:{'history.rows':'5'},'tv-episode':{'history.rows':'10'}},'all');
    expect(info('rows').textContent).toContain('does not apply to TV episodes');
    expect(info('rows').textContent).toContain('shared choice is 5 rows');
    expect(info('rows').textContent).not.toContain('10 rows');
});

it('keeps library, playlist and Movie-only settings separate',()=>{
    for(const [kind,id,key,scope,value] of [
        ['book','collection-search','layout','library','grid'],
        ['movie','playlist-members','year','playlist',false],
        ['movie','viewing-notes','excerpt','movie','120'],
    ] as const) {
        const {info}=open(kind,id,{[scope]:{[id+'.'+key]:value}});
        const message=info(key).textContent!;
        expect(message).toContain('built-in default');
        expect(message).not.toContain('shared');
        if(scope==='library')expect(message).toContain('this device');
    }
});

it('explains inactivity using the current type even while editing shared recommendations',()=>{
    const {info}=open('game','more-like-this',{game:{'more-like-this.enabled':false},all:{'more-like-this.enabled':true}},'all');
    expect(info('limit').textContent).toContain('Turn on Show recommendations');
});
