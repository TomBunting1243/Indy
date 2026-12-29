import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {Component,type TFile} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {mountPageHeader,type HeaderDeps} from '../src/page-header';
import {bindWidgetSettings} from '../src/widget-settings';

const menus = vi.hoisted(() => [] as Array<{items: Array<{title: string; click?: () => unknown}>}>);
vi.mock('obsidian', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    class Item {
        title = ''; click?: () => unknown;
        setTitle(v: string) {this.title = v; return this;}
        setIcon() {return this;} setWarning() {return this;} setChecked() {return this;}
        onClick(v: () => unknown) {this.click = v; return this;}
    }
    class Menu {
        items: Item[] = [];
        constructor() {menus.push(this);}
        addItem(fn: (i: Item) => unknown) {const i = new Item(); fn(i); this.items.push(i); return this;}
        addSeparator() {return this;} showAtPosition() {return this;}
    }
    return {...actual, Menu};
});
let owner: Component;
beforeEach(() => {
    installObsidianDom();
    owner = new Component(); owner.load();
    const previous = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'appendText');
    Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value(this: HTMLElement, text: string) {this.append(text);}});
    owner.register(() => {
        if (previous) Object.defineProperty(HTMLElement.prototype, 'appendText', previous);
        else Reflect.deleteProperty(HTMLElement.prototype, 'appendText');
    });
    vi.stubGlobal('createSvg', () => Object.assign(document.createElement('svg'), {createSvg: () => document.createElement('path')}));
    vi.stubGlobal('matchMedia', () => Object.assign(new window.EventTarget(), {matches: false, addListener() {}, removeListener() {}}));
});
afterEach(() => {
    owner.unload(); menus.length = 0;
    vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren();
});

it('keeps the original actions accessible through More, checks current permissions and keeps the note untouched',async()=>{
    const h=createMockApp(),file=h.addFile('Library/Movies/Scene.md','') as unknown as TFile;
    const fm={Type:'movie',Title:'Scene',Status:'Queue',Runtime:116,Genres:['Comedy']};
    h.raw.metadataCache.getFileCache=()=>({frontmatter:fm});
    owner.register(bindWidgetSettings(h.app,{read:()=>({movie:{
        'header.cover':false,'header.banner':false,'header.facts':false,'header-actions.primary':false,
        'quick-note.shortcut':false,'title-badges.heart':false
    }}),revision:()=>''}));
    const log=vi.fn(),noteControls=vi.fn(),favorite=vi.fn(),customize=vi.fn();
    let allowed=true;
    const model={kindOf:()=> 'movie',sourceOf:()=>file,isPreview:()=>false,fmOf:()=>fm,year:()=> '2024',
        coverCandidates:()=>[],names:()=>[],runtimeText:()=> '1h 56m'};
    const deps={app:h.app,pages:async()=>model,images:{display:()=>null},customize,
        actions:{supports:()=>allowed,log,noteControls,favorite}} as unknown as HeaderDeps;
    const root=document.body.createDiv();
    await mountPageHeader(root,file,owner,deps);
    expect(root.querySelector('.library-header-cover,.library-header-primary,.lh-fact,[data-tool="Note"],.is-favorite:not([hidden])')).toBeNull();
    const more=root.querySelector<HTMLButtonElement>('.library-header-more')!;
    more.click();
    const actions=menus.at(-1)!.items;
    const invoke=(name:RegExp)=>{
        const options=actions.filter(item=>name.test(item.title));
        expect(options).toHaveLength(1);
        options[0].click?.();
    };
    invoke(/^Log watch/);invoke(/^Quick note/);invoke(/^Add to favourites/);invoke(/^Customize/);
    await vi.waitFor(()=>expect(favorite).toHaveBeenCalledWith(file,true));
    expect(log).toHaveBeenCalledWith(file);
    expect(noteControls).toHaveBeenCalledWith(file,'note',more);
    expect(customize.mock.calls[0].slice(0,2)).toEqual(['movie','header']);
    allowed=false;
    invoke(/^Log watch/);invoke(/^Quick note/);invoke(/^Add to favourites/);
    await Promise.resolve();
    for(const action of [log,noteControls,favorite])expect(action).toHaveBeenCalledTimes(1);
    expect(h.writes).toEqual([]);
});
