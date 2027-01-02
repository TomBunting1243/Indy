import {afterEach,expect,it,vi} from 'vitest';
import type {SettingDefinitionItem, SettingDefinitionRender, Setting as NativeSetting, SettingGroup as NativeGroup} from 'obsidian';
import {createMockApp,installObsidianDom,Notice,Setting} from './obsidian-mock';
import {registerLibraryMediaCommands} from '../src/library-media-commands';
import {LibrarySettingTab} from '../src/settings';

const loader = vi.hoisted(() => ({chunkNow:vi.fn(),loadChunk:vi.fn()}));
const native = vi.hoisted(() => ({failUpdate:false}));
const rows = new WeakMap<object, Setting>();
vi.mock('../src/module-loader',async original=>({...await original<typeof import('../src/module-loader')>(),...loader}));
vi.mock('obsidian',async original=>{
    const actual=await original<typeof import('./obsidian-mock')>();
    class PluginSettingTab extends actual.PluginSettingTab {
        private release?:()=>void;
        getSettingDefinitions():SettingDefinitionItem[]{return [];}
        update() {
            if(native.failUpdate) throw Error('private diagnostics');
            this.release?.();
            this.containerEl.empty();
            const def=this.getSettingDefinitions()[0];
            if(!('type'in def)||def.type!=='group')throw Error('missing definition group');
            const group=new actual.SettingGroup(this.containerEl);
            const row=def.items?.[0] as SettingDefinitionRender;
            const setting=new actual.Setting(group.listEl);
            rows.set(this,setting);
            const release=row.render(setting as unknown as NativeSetting,group as unknown as NativeGroup);
            this.release=release||undefined;
        }
    }
    return {...actual,PluginSettingTab,requireApiVersion:(version:string)=>version==='1.13.0'};
});
afterEach(()=>{vi.unstubAllGlobals();vi.resetAllMocks();native.failUpdate=false;Notice.shown=[];document.body.replaceChildren();});

it.each(['cold','hot','refresh'])('reports native %s load failure without diagnostics and permits retry',async mode=>{
    installObsidianDom();
    const host=createMockApp();
    const tab=new LibrarySettingTab(host.app,{} as never);
    document.body.append(tab.containerEl);
    vi.stubGlobal('DecompressionStream',mode==='cold'?undefined:class {});
    let failHot=mode==='hot', response='Mounted';
    class SettingsPanel {
        mountNativeRow(_id:unknown,setting:NativeSetting) {if(failHot)throw Error('private diagnostics');setting.setDesc(response);}
        captureNativeUpdateFocus(){return undefined;}
        shouldDeferNativeUpdate(){return false;}
        retireNativeGeneration(){}
        hide(){}
    }
    if(mode==='cold'){
        // The real loader returns null on a cache miss. Undefined enters the hot renderer.
        loader.chunkNow.mockReturnValue(null);
        loader.loadChunk.mockRejectedValue(new Error('Library: lazy module decompression unavailable'));
    } else loader.chunkNow.mockReturnValue({SettingsPanel});
    tab.update();
    if(mode==='refresh'){native.failUpdate=true;tab.refresh();native.failUpdate=false;}
    const error=mode==='cold'
        ? 'Indy can’t load this feature. Update iOS/iPadOS to 16.4+, Android System WebView, or Obsidian.'
        : 'Indy settings couldn’t load. Close and reopen Settings to try again.';
    if(mode==='refresh')expect(Notice.shown.at(-1)?.message).toBe(error);
    else await vi.waitFor(()=>expect(rows.get(tab)?.desc).toBe(error));
    if(mode==='cold')expect(loader.loadChunk).toHaveBeenCalledOnce();
    expect((rows.get(tab)?.desc??'')+Notice.shown.map(n=>n.message).join(' ')).not.toContain('private diagnostics');
    tab.hide();
    // Same tab and owner reopen: a transient renderer failure or cold load
    // rejection is retried against the actual host's next definition cycle.
    failHot=false;response='Recovered';
    loader.chunkNow.mockReturnValue({SettingsPanel});
    tab.update();
    expect(rows.get(tab)?.desc).toBe('Recovered');
    tab.hide();
});

it.each([true,false])('reports only missing packed APIs as an update in Add from a list (missing=%s)',async missing=>{
    // A different failure must keep its own recovery advice even on the same old host.
    vi.stubGlobal('DecompressionStream',undefined);
    let command!: (checking:boolean)=>boolean;
    const host={addCommand(spec:{id:string;checkCallback:typeof command}){if(spec.id==='add-from-list')command=spec.checkCallback;}};
    const open=vi.fn().mockRejectedValue(Error(missing?'Library: lazy module decompression unavailable':'private diagnostics'));
    registerLibraryMediaCommands(host as never,()=>({definitions:[]} as never),()=>true,open,vi.fn());
    expect(command(true)).toBe(true);
    expect(open).not.toHaveBeenCalled();
    expect(Notice.shown).toHaveLength(0);
    command(false);await Promise.resolve();
    expect(open).toHaveBeenCalledOnce();
    expect(Notice.shown.map(n=>n.message)).toEqual([missing
        ? 'Indy can’t load this feature. Update iOS/iPadOS to 16.4+, Android System WebView, or Obsidian.'
        : 'Couldn’t open Add from a list. Try again.']);
});
