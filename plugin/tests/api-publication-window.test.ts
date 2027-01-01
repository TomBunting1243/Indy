import {afterEach, expect, it, vi} from 'vitest';
import LibraryPlugin, {type LibraryGlobal} from '../src/main';
import {createMockApp, installObsidianDom, TFolder} from './obsidian-mock';

vi.mock('../src/runtime-proof', async original => ({...await original<typeof import('../src/runtime-proof')>(), verifyRuntime: async () => true}));
vi.mock('../src/plugin-live', () => ({startLive: async () => {}}));

type PublishedWindow = Window & {JackLibrary?: LibraryGlobal};
const cleanup: Array<() => void> = [];
const marker = (version: string): LibraryGlobal => ({version,api:{v1:{commands:{run:vi.fn(async () => {})}}}});
afterEach(() => {
    for (const stop of cleanup.splice(0).reverse()) stop();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});
function frame() {
    const el = document.body.appendChild(document.createElement('iframe'));
    const owner = el.contentWindow! as Window & typeof globalThis;
    installObsidianDom(owner);
    cleanup.push(() => el.remove());
    return owner as PublishedWindow & typeof globalThis;
}
async function boot(owner: PublishedWindow) {
    installObsidianDom();
    const m = createMockApp();
    const disk = JSON.stringify({productionHeader: true, productionHeaderChosen: true,
        mediaFolders:{version:1,paths:{movie:'Library/Movies',tv:'Library/TV',book:'Library/Books',game:'Library/Video Games'}}});
    const path = '.obsidian/plugins/jack-library/data.json';
    for (const p of ['Library','Library/Movies','Library/TV','Library/Books','Library/Video Games']) m.files.set(p,new TFolder(p));
    const on = m.raw.vault.on;
    const subscribe = (...args: Parameters<typeof on>) => {
        const ref = on(...args);
        return {...ref,dispose:()=>m.raw.vault.offref(ref)};
    };
    Object.assign(m.raw,{loadLocalStorage:()=>null,saveLocalStorage:vi.fn()});
    Object.assign(m.raw.vault,{on:subscribe,configDir:'.obsidian',
        getFolderByPath:(p:string)=>m.files.get(p) instanceof TFolder ? m.files.get(p) : null});
    Object.assign(m.raw.vault.adapter,{exists:async(p:string)=>p===path,read:async(p:string)=>{expect(p).toBe(path);return disk;}});
    Object.assign(m.raw.workspace,{containerEl:owner.document.body,on:subscribe});
    Object.assign(m.raw.metadataCache,{on:subscribe,offref:m.raw.vault.offref});
    const plugin = new LibraryPlugin(m.app,{id:'jack-library',name:'Indy',version:'0.0.0',minAppVersion:'1.11.4',author:'Test',description:'Synthetic'});
    Object.assign(plugin,{registerBasesView:()=>true,addCommand:vi.fn(),addSettingTab:vi.fn(),loadData:async()=>JSON.parse(disk),
        registerMarkdownCodeBlockProcessor:vi.fn(),registerMarkdownPostProcessor:vi.fn(),registerEditorExtension:vi.fn()});
    plugin.load();
    cleanup.push(()=>plugin.unload());
    expect(await plugin.readyPromise).toBe(true);
    await plugin.index.ready;
    return plugin;
}

it.each([false,true])('publishes on the actual workspace owner, not focused/global window, and %s replacement survives unload',async replace=>{
    const owner=frame(),focus=frame(),other=marker('unrelated main'),focused=marker('focused popout');
    focus.JackLibrary=focused;
    vi.stubGlobal('JackLibrary',other);
    vi.stubGlobal('activeWindow',focus);
    vi.stubGlobal('activeDocument',focus.document);
    const plugin=await boot(owner);
    const published=owner.JackLibrary;
    expect(published?.version).toBe('0.0.0');
    expect(Object.isFrozen(published)).toBe(true);
    expect(window.JackLibrary).toBe(other);
    expect(focus.JackLibrary).toBe(focused);
    await expect(published!.api.v1.commands.run('not-a-command')).rejects.toThrow('invalid command');
    vi.stubGlobal('activeWindow',window);
    vi.stubGlobal('activeDocument',document);
    await expect(published!.api.v1.commands.run('not-a-command')).rejects.toThrow('invalid command');
    const replacement=marker('new owner');
    if(replace){
        owner.JackLibrary=replacement;
        await expect(published!.api.v1.commands.run('not-a-command')).rejects.toThrow('not ready');
    }
    plugin.unload();
    expect(owner.JackLibrary).toBe(replace?replacement:undefined);
    expect(window.JackLibrary).toBe(other);
    expect(focus.JackLibrary).toBe(focused);
    await expect(published!.api.v1.commands.run('not-a-command')).rejects.toThrow('not ready');
});
