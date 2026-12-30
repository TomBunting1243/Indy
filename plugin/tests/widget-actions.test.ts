import {recordContent} from './record-layout-fixture';
import {beforeEach,expect,it,vi} from 'vitest';
import {widgetFixture} from './widget-coverage-fixtures';
import {bindWidgetActions,mountCustomize,mountDetails,requestWidgetEditor} from '../src/widget-actions';
import {movieWidgets,widgetOptions,widgetSpecs} from '../src/widget-settings';
import {mountBaseControls} from '../src/discovery-base';
import {mountTitleNoteBody} from '../src/title-note-body';
import type LibraryPlugin from '../src/main';
import type {BasesViewConfig} from 'obsidian';
import type {Destination} from '../src/customization-routes';

const {open,items}=vi.hoisted(()=>({open:vi.fn(),items:new Map<string,()=>void>()}));
vi.mock('../src/movie-custom-editor',()=>({openMovieCustomization:open}));
vi.mock('obsidian',async original=>({...await original<object>(),Menu:class {
    constructor(){items.clear();}
    onHide(){}
    showAtPosition(){}
    hide(){}
    addItem(build:(item:unknown)=>void) {
        build({setTitle:(label:string)=>({onClick:(click:()=>void)=>items.set(label,click)})});
    }
}}));

beforeEach(()=>{open.mockClear();items.clear();});
function fixture(){
    const h=widgetFixture();
    const events=new Map<string,(ev:{doc:Document})=>void>();
    Object.assign(h.app.workspace,{
        containerEl:document.body,iterateAllLeaves(){},getActiveFile:()=>null,
        on:(name:string,fn:(ev:{doc:Document})=>void)=>events.set(name,fn),offref:vi.fn()
    });
    const plugin={app:h.app,runtimeReady:true,disposed:false,settings:{mediaCustomization:{devices:{desktop:{options:{movie:{'history.rows':'3'}}}}}}} as unknown as LibraryPlugin;
    const release=bindWidgetActions(plugin);
    h.scope.register(release);
    const host=document.body.createDiv();
    return {...h,host,events,plugin,release};
}
const latest=()=>open.mock.calls.at(-1)?.[4] as Destination|undefined;
const tick=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

it('routes every eligible widget scope and Movie choice through the delegated control',async()=>{
    const {app,host}=fixture();
    await import('../src/movie-custom-editor');
    const targets=widgetSpecs.flatMap(spec=>spec.kinds.filter(scope=>widgetOptions(spec,scope).length).map(scope=>({id:spec.id,scope})));
    expect(widgetSpecs).toHaveLength(72);
    expect(widgetSpecs.flatMap(spec=>spec.options)).toHaveLength(185);
    expect(movieWidgets).toHaveLength(6);
    for(const target of [...targets,...movieWidgets.map(([movie])=>({movie}))]){
        const row=host.createDiv();
        mountCustomize(app,row,target);
        row.querySelector('button')!.click();
        await tick();
    }
    await vi.waitFor(()=>expect(open).toHaveBeenCalledTimes(targets.length+movieWidgets.length));
    expect(open.mock.calls.map(args=>args[4].widget)).toEqual([...targets,...movieWidgets.map(([movie])=>({movie}))]);
    expect(open.mock.calls.find(args=>args[4].widget.id==='history'&&args[3]==='movie')?.[4].layer).toBe('desktop');
});
it('guards stale paints, clones, unmounted actions, duplicate clicks and app disposal',async()=>{
    const {app,host,release}=fixture();
    mountCustomize(app,host,'history','movie');
    const first=host.querySelector('button')!;
    const clone=host.appendChild(first.cloneNode(true)) as HTMLButtonElement;
    clone.click();
    first.click();
    mountCustomize(app,host,'history','tv-episode');
    host.append(first); first.click();
    await tick();
    expect(open).not.toHaveBeenCalled();
    const active=host.querySelectorAll('button')[1];
    active.click();active.click();
    await vi.waitFor(()=>expect(open).toHaveBeenCalledTimes(1));
    expect(latest()?.kind).toBe('tv-episode');
    release(); active.click(); await tick();
    expect(open).toHaveBeenCalledTimes(1);
});
it('retires menu choices and separates the season and episode scopes',async()=>{
    const {app,host}=fixture();
    let current=true;
    const parts=['tv-episodes',{id:'episode-review',scope:'tv-episode' as const}];
    mountCustomize(app,host,parts,'tv-season',()=>current);
    host.querySelector('button')!.click();
    expect([...items.keys()]).toEqual(['Episodes','Episode review']);
    current=false; items.get('Episode review')!(); await tick();
    expect(open).not.toHaveBeenCalled();
    current=true;
    requestWidgetEditor(app,host,parts,'tv-season',()=>current);
    items.get('Episode review')!();
    await vi.waitFor(()=>expect(latest()?.widget).toEqual({id:'episode-review',scope:'tv-episode'}));
    mountDetails(app,host,'movie',()=>true,true);
    host.querySelector('button')!.click();
    expect([...items.keys()]).toContain('Runtime');
    items.get('Runtime')!();
    await vi.waitFor(()=>expect(latest()?.widget).toEqual({movie:'runtime'}));
});
it('drops a popout across a pending import and refuses ineligible scopes',async()=>{
    const {app,host,events}=fixture();
    mountCustomize(app,host,'reading-log','game');
    expect(host.childElementCount).toBe(0);
    events.get('window-open')!({doc:document});
    mountCustomize(app,host,'reading-log','book');
    const control=host.querySelector('button')!;
    control.click();
    events.get('window-close')!({doc:document});
    control.click(); await tick();
    expect(open).not.toHaveBeenCalled();
});
it('exposes only checked explicit Base choices and retires stale context',async()=>{
    const {app,host}=fixture();
    let current=true;
    const config={get:(key:string)=>key==='library-size'?'small':'unrecognized'} as unknown as BasesViewConfig;
    mountBaseControls(app,host,config,'posters',()=>current);
    host.querySelector('button')!.click();
    await vi.waitFor(()=>expect(latest()?.context?.()?.overrides).toEqual({'library-posters.size':'Smaller'}));
    current=false;
    expect(latest()?.context?.()).toBeUndefined();
});
it('mounts an actual generated Book Details section and leaves authored Details alone',async()=>{
    const {app,host,scope,file}=fixture();
    const target=file('Library/Books/Example.md');
    const draw=(text:string)=>mountTitleNoteBody(host,{app,scope,file:target,kind:'book',current:()=>true,text,fm:{Type:'book',Status:'Queue',Author:['Lee','Sue']}});
    draw('');
    host.querySelector<HTMLButtonElement>('[aria-label="Customize Details…"]')!.click();
    await vi.waitFor(()=>expect(latest()?.widget).toEqual({id:'details',scope:'book'}));
    draw('## Details\n\nMy own notes');
    expect(host.querySelector('.library-customize')).toBeNull();
});

it('returns focus only to a unique replacement in the invoking pane',async()=>{
    const {app,host}=fixture();
    host.addClass('workspace-leaf');
    const row=host.createDiv();
    mountCustomize(app,row,'reading-log','book');
    row.querySelector('button')!.click();
    await tick();
    const restore=latest()!.returnTo!;
    row.remove();
    const other=document.body.createDiv({cls:'workspace-leaf'});
    mountCustomize(app,other,'reading-log','book');
    expect(restore()).toBeNull();
    const next=host.createDiv();
    mountCustomize(app,next,'reading-log','book');
    expect(restore()).toBe(next.querySelector('button'));
    mountCustomize(app,host.createDiv(),'reading-log','book');
    expect(restore()).toBeNull();
});

it.each(['movie', 'book'])('keeps %s events and Details in the second grid cell with Customize enabled', kind => {
    const {app, host, scope, file} = fixture();
    const fm = {Type: kind, 'Date Completed': '2026-12-11', TimesCompleted: 1, Genres: ['Drama'], Author: ['Lee']};
    const options = {app, scope, file: file('Example.md'), kind, current: () => true, fm};
    const label = kind === 'movie' ? 'History' : 'Reading log';
    mountTitleNoteBody(host, {...options, text: ''});
    expect(recordContent(host, label).querySelector('time')?.dateTime).toBe('2026-12-11');
    expect(recordContent(host, 'Details').querySelector('dd')?.textContent).toBe(kind === 'movie' ? 'Drama' : 'Lee');

    mountTitleNoteBody(host, {...options, text: '## ' + label + '\n\n## Details'});
    expect(host.querySelector('h2')).toBeNull();
    expect(host.querySelectorAll('section > .library-record-heading:has(> button.library-customize) + .title-record')).toHaveLength(2);
    expect(host.querySelector('time')?.dateTime).toBe('2026-12-11');
    expect(host.querySelector('dd')?.textContent).toBe(kind === 'movie' ? 'Drama' : 'Lee');
});
