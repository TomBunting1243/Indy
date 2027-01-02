import {afterEach, describe, expect, it, vi} from 'vitest';
import type {SettingDefinitionItem, SettingDefinitionRender, Setting as NativeSetting, SettingGroup as NativeGroup} from 'obsidian';
import {ButtonComponent, createMockApp, DropdownComponent, installObsidianDom, Platform, Setting, SettingGroup, ToggleComponent} from './obsidian-mock';
import {SettingsPanel} from '../src/settings-tab';
import {DEFAULT_SETTINGS, LibrarySettingTab} from '../src/settings';
import {webcrypto} from 'node:crypto';
import {SETTINGS_SECTIONS} from '../src/settings-catalog';
import {deferred, settingsReloadHarness, settle} from './settings-reload-harness';

// Models the documented 1.13 host entry: indexing calls definitions without
// rendering, open native tabs use render callbacks instead of display(),
// update can replace mounted rows, hide retires them. Real host QA is separate.
const hostState = new WeakMap<object, {open: boolean; updates: number; rows: Map<string, Setting>; releases: (() => void)[]}>();
vi.mock('obsidian', async original => {
    const actual = await original<typeof import('./obsidian-mock')>();
    class PluginSettingTab extends actual.PluginSettingTab {
        settingItems: SettingDefinitionItem[] = [];
        constructor(app: ConstructorParameters<typeof actual.PluginSettingTab>[0], plugin: unknown) {
            super(app, plugin);
            hostState.set(this, {open: false, updates: 0, rows: new Map(), releases: []});
        }
        getSettingDefinitions(): SettingDefinitionItem[] {return [];}
        update() {
            const state = hostState.get(this)!;
            state.updates++;
            this.settingItems = this.getSettingDefinitions();
            if (!state.open) return;
            for (const release of state.releases.splice(0)) release();
            this.containerEl.empty(); state.rows.clear();
            const mount = (group: SettingGroup, row: SettingDefinitionRender) => {
                if (typeof row.visible === 'function' ? !row.visible() : row.visible === false) return;
                const setting = new actual.Setting(group.listEl).setName(row.name);
                if (typeof row.desc === 'string') setting.setDesc(row.desc);
                state.rows.set(row.name, setting);
                const cleanup = row.render(setting as unknown as NativeSetting, group as unknown as NativeGroup);
                if (cleanup) state.releases.push(cleanup);
            };
            for (const def of this.settingItems) {
                if ('type' in def && def.type === 'group') {
                    const group = new actual.SettingGroup(this.containerEl).setHeading(def.heading ?? '');
                    for (const row of def.items ?? []) mount(group, row as SettingDefinitionRender);
                } else mount(new actual.SettingGroup(this.containerEl), def as SettingDefinitionRender);
            }
        }
    }
    return {...actual, PluginSettingTab, requireApiVersion: (version: string) => version === '1.13.0'};
});
const loader = vi.hoisted(() => ({chunkNow: vi.fn(), loadChunk: vi.fn()}));
vi.mock('../src/module-loader', async original => ({...await original<typeof import('../src/module-loader')>(), ...loader}));
const cleanups: Array<() => void> = [];
function harness() {
    installObsidianDom();
    vi.stubGlobal('LIBRARY_BUILD', 'native-entry-fixture');
    const fixture = createMockApp();
    const readKey = vi.fn(() => null), encryption = vi.fn(() => true);
    const loadLocalStorage = vi.fn(() => undefined), saveLocalStorage = vi.fn();
    Object.assign(fixture.raw, {secretStorage: {getSecret: readKey, setSecret: vi.fn(), isEncryptionAvailable: encryption},
        loadLocalStorage, saveLocalStorage});
    const adapter = vi.spyOn(fixture.raw.vault.adapter, 'read').mockResolvedValue(JSON.stringify({version:'1.0.2'}));
    vi.spyOn(Setting.prototype, 'addToggle').mockImplementation(function(this: Setting, build) {
        const toggle = new ToggleComponent(this.controlEl); toggle.toggleEl.tabIndex = 0; build(toggle as never); return this;
    });
    vi.spyOn(Setting.prototype, 'addDropdown').mockImplementation(function(this: Setting, build) {
        build(new DropdownComponent(this.controlEl) as never); return this;
    });
    vi.spyOn(Setting.prototype, 'addButton').mockImplementation(function(this: Setting, build) {
        build(new ButtonComponent(this.controlEl) as never); return this;
    });
    const slider = Setting.prototype.addSlider;
    vi.spyOn(Setting.prototype, 'addSlider').mockImplementation(function(this: Setting, build) {
        const sliderEl = this.controlEl.createEl('input',{attr:{type:'range'}});
        return slider.call(this, control => {
            // Desktop 1.13.4 and 1.16.2 defer onChange until native change.
            let instant = false;
            const set = control.setValue.bind(control);
            Object.assign(control, {sliderEl, setInstant(value: boolean) {instant=value;return control;},
                setDisplayFormat() {return control;}, setValue(value: number) {
                    const changed = sliderEl.valueAsNumber !== value;
                    sliderEl.valueAsNumber=value;set(value);
                    if (changed) void control.change?.(value as never);
                    return control;
                }});
            const notify = () => {const value=sliderEl.valueAsNumber;set(value);void control.change?.(value as never);};
            sliderEl.oninput = () => {if (instant) notify();};
            sliderEl.onchange = () => {if (!instant) notify();};
            build(control);
        });
    });
    const plugin = {
        settings: structuredClone(DEFAULT_SETTINGS), manifest: {version: '1.0.2', id: 'jack-library'}, disposed: false,
        saveSettings: vi.fn(async () => {}), onExternalSettingsChange: vi.fn(async () => {}),
        refreshMediaPages: vi.fn(), folioAppearance: {current: () => 'obsidian', choose: vi.fn(), subscribe: () => () => {}, bind: vi.fn(() => () => {})},
        motionPreference: {enabled: false, unsaved: false, choose: vi.fn(), bindSettings: () => () => {}},
    };
    loader.chunkNow.mockReturnValue({SettingsPanel});
    loader.loadChunk.mockResolvedValue({SettingsPanel});
    const tab = new LibrarySettingTab(fixture.app, plugin as never);
    const state = hostState.get(tab)!;
    const scroller = document.body.createDiv({cls: 'vertical-tab-content'}); scroller.append(tab.containerEl);
    const open = () => {state.open=true;tab.update();};
    const close = () => {
        state.open=false;tab.hide();
        for (const release of state.releases.splice(0)) release();
        tab.containerEl.empty();
        state.rows.clear();
    };
    cleanups.push(() => {plugin.disposed=true;close();});
    const row = (name: string) => state.rows.get(name)!;
    const cache = () => row('Metadata cache').controlEl.querySelector('input')!;
    return {fixture, tab, state, plugin, readKey, encryption, loadLocalStorage, saveLocalStorage, adapter, open, close, row, cache};
}
const pointer = (target: EventTarget, type: string, pointerType = 'touch') => target.dispatchEvent(Object.assign(new Event(type,{bubbles:true}),
    {isPrimary:true,pointerId:5,pointerType}));
const preview = (input:HTMLInputElement,value:number) => {input.valueAsNumber=value;input.dispatchEvent(new Event('input',{bubbles:true}));};
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    vi.restoreAllMocks();vi.unstubAllGlobals();vi.resetAllMocks();document.body.replaceChildren();Platform.isMobile=false;
});

describe('actual LibrarySettingTab 1.13 entry against the public host-contract fixture', () => {
    it('indexes 28 definitions without loading a panel or reading any keys, then renders all real rows without calling legacy display', async () => {
        const h = harness();
        expect('display' in SettingsPanel.prototype).toBe(false);
        h.tab.update();
        const definitions = h.tab.getSettingDefinitions();
        expect(definitions.flatMap(def => 'type' in def && def.type === 'group' ? def.items ?? [] : [def])).toHaveLength(28);
        expect(SETTINGS_SECTIONS.length).toBe(definitions.length);
        expect(h.state.rows.size).toBe(0);
        expect(loader.chunkNow).not.toHaveBeenCalled();expect(loader.loadChunk).not.toHaveBeenCalled();
        expect(h.readKey).not.toHaveBeenCalled();expect(h.encryption).not.toHaveBeenCalled();expect(h.loadLocalStorage).not.toHaveBeenCalled();
        expect(h.adapter).not.toHaveBeenCalled();
        h.open(); await settle();
        expect(h.state.rows.size).toBe(28);
        expect('display' in LibrarySettingTab.prototype).toBe(true); // inherited native host method only
        expect(Object.hasOwn(LibrarySettingTab.prototype, 'display')).toBe(false);
        expect(loader.loadChunk).not.toHaveBeenCalled();
        expect(h.encryption).toHaveBeenCalledOnce();
        expect(h.row('Where keys are kept').desc).toContain('encrypted keychain');
        expect(h.row('Header links').controlEl.querySelector('details')).not.toBeNull();
        expect(h.row('Jump to section').controlEl.querySelector('.folio-layout-list')).not.toBeNull();
        expect(h.row('Version').desc).toContain('1.0.2 · build native-e');
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        expect(h.fixture.writes).toEqual([]);
    });

    it('shares a single cold lazy load, discards closed renders, and retries failures on a real reopen', async () => {
        const h = harness();
        loader.chunkNow.mockReturnValue(null);
        const pending = deferred<{SettingsPanel:typeof SettingsPanel}>();
        loader.loadChunk.mockReturnValueOnce(pending.promise);
        h.open(); await Promise.resolve();
        expect(loader.loadChunk).toHaveBeenCalledOnce();
        const old = h.row('Header links');
        h.close();
        pending.resolve({SettingsPanel});await settle();
        expect(old.controlEl.querySelector('details')).toBeNull();
        loader.loadChunk.mockRejectedValueOnce(Error('private diagnostic'));
        h.open();await settle();
        expect(h.row('Header links').desc).toBe('Indy settings couldn’t load. Close and reopen Settings to try again.');
        h.close();
        loader.chunkNow.mockReturnValue({SettingsPanel});
        h.open();await settle();
        expect(h.row('Header links').controlEl.querySelector('details')).not.toBeNull();
        expect(h.state.rows.size).toBe(28);
    });

    it.each([true,false])('coalesces native update and refresh requests during real row drag/save (mobile=%s)', async mobile => {
        Platform.isMobile=mobile;
        const h=harness();h.open();await settle();
        const input=h.cache(), updates=h.state.updates;
        const gate=deferred<void>(); h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        pointer(input,'pointerdown',mobile?'touch':'mouse');
        h.tab.refresh();h.tab.update();await settle();
        expect(h.state.updates).toBe(updates);expect(h.cache()).toBe(input);
        preview(input,43);
        pointer(input,'pointerup',mobile?'touch':'mouse');input.dispatchEvent(new Event('change'));
        h.tab.refresh();await settle();
        expect(h.state.updates).toBe(updates);expect(h.cache()).toBe(input);
        expect(h.plugin.saveSettings).toHaveBeenCalledOnce();
        gate.resolve();await settle();
        expect(h.state.updates).toBe(updates+1);
        expect(h.cache()).not.toBe(input);
        expect(h.cache().valueAsNumber).toBe(43);
        expect(h.plugin.settings.cacheMinutes.metadata).toBe(43*60);
    });

    it.each(['microtask', 'task', 'change first'])('keeps the desktop cache row eligible through native commit (%s)', async order => {
        const h=harness();h.open();await settle();
        const input=h.cache(), updates=h.state.updates, scroller=h.tab.containerEl.parentElement!;
        const empty=h.tab.containerEl.empty.bind(h.tab.containerEl);
        h.tab.containerEl.empty=()=>{empty();scroller.scrollTop=0;};
        input.focus();scroller.scrollTop=1014.5;
        const gate=deferred<void>();
        h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        // A host can flush change during row teardown, while the old DOM is
        // still connected but its native owner has already been released.
        let delivered=false;
        const commit=()=>{if (!delivered) {delivered=true;input.dispatchEvent(new Event('change',{bubbles:true}));}};
        if (order==='microtask') h.state.releases.push(commit);
        pointer(input,'pointerdown','mouse');preview(input,30);
        h.tab.update();h.tab.update();await settle();
        expect(h.cache()).toBe(input);expect(h.state.updates).toBe(updates);
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        if (order==='change first') {commit();await settle();}
        pointer(input,'pointerup','mouse');
        if (order==='task') await settle();
        else await Promise.resolve();
        commit();
        expect(h.plugin.saveSettings).toHaveBeenCalledOnce();
        h.tab.update();await settle();
        expect(h.cache()).toBe(input);expect(h.cache().valueAsNumber).toBe(30);
        expect(h.state.updates).toBe(updates);expect(document.activeElement).toBe(input);
        gate.resolve();await settle();
        expect(h.state.updates).toBe(updates+1);expect(h.cache()).not.toBe(input);
        expect(h.cache().valueAsNumber).toBe(30);expect(h.plugin.settings.cacheMinutes.metadata).toBe(1800);
        expect(scroller.scrollTop).toBe(1014.5);expect(document.activeElement).toBe(h.cache());
        expect(h.plugin.saveSettings).toHaveBeenCalledOnce();
    });

    it.each(['own save', 'external edit'])('keeps only a verified desktop cache readback while acknowledgement is held (%s)', async mode => {
        vi.stubGlobal('crypto',webcrypto);
        const store=settingsReloadHarness(), gate=deferred<void>(), published=deferred<void>();
        try {
            await store.reload();
            const h=harness();
            Object.defineProperty(h.plugin,'settings',{get:()=>store.context.settings});
            Object.assign(store.context,{settingTab:h.tab});
            h.plugin.saveSettings.mockImplementationOnce(async()=>{
                await store.context.mediaFolderSettings.saveOrdinary();
                published.resolve();await gate.promise;
            });
            h.open();await settle();
            const input=h.cache(), model=h.plugin.settings, updates=h.state.updates;
            pointer(input,'pointerdown','mouse');preview(input,30);
            pointer(input,'pointerup','mouse');await settle();
            input.dispatchEvent(new Event('change'));await published.promise;
            expect(JSON.parse(store.disk()).cacheMinutes.metadata).toBe(1800);
            if (mode==='external edit') store.externalText(JSON.stringify({...JSON.parse(store.disk()),unknown:'new'}));
            await store.reload();
            if (mode==='own save') {
                h.tab.update();await settle();
                expect(h.plugin.settings).toBe(model);expect(h.cache()).toBe(input);
                expect(h.state.updates).toBe(updates);
            } else {
                expect(h.plugin.settings).not.toBe(model);expect(h.cache()).not.toBe(input);
            }
            gate.resolve();await settle();
            expect(h.state.updates).toBe(updates+1);expect(h.cache().valueAsNumber).toBe(30);
            expect(h.plugin.saveSettings).toHaveBeenCalledOnce();expect(store.writes).toHaveLength(1);
            h.close();await store.reload();
            expect(h.plugin.settings.cacheMinutes.metadata).toBe(1800);
        } finally {gate.resolve();await store.dispose();}
    });

    it.each(['click', 'back to start', 'cancel', 'blur', 'model', 'hide'])('settles a desktop cache preview without a write (%s)', async end => {
        const h=harness();h.open();await settle();
        const input=h.cache(), updates=h.state.updates;
        pointer(input,'pointerdown','mouse');
        if (end!=='click') preview(input,30);
        h.tab.update();
        if (end==='back to start') {
            input.dispatchEvent(new KeyboardEvent('keydown',{key:'Shift'}));
            preview(input,24);
        }
        if (end==='cancel' || end==='blur') {
            if (end==='cancel') pointer(input,'pointercancel','mouse');
            else window.dispatchEvent(new Event('blur'));
            expect(input.valueAsNumber).toBe(24);
            await Promise.resolve();
            input.valueAsNumber=30;input.dispatchEvent(new Event('change'));
        } else {
            pointer(document,'pointerup','mouse');
            if (end==='model' || end==='hide') {
                await settle();
                expect(h.cache()).toBe(input);
                if (end==='model') {
                    h.plugin.settings=structuredClone(h.plugin.settings);
                    h.plugin.settings.cacheMinutes.metadata=15*60;
                    h.tab.update();
                } else h.close();
                input.dispatchEvent(new Event('change'));
            }
        }
        await settle();
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        expect(h.state.updates).toBe(updates+(end==='hide'?0:1));
        if (end!=='hide') expect(h.cache().valueAsNumber).toBe(end==='model'?15:24);
    });

    it('restores a focused replacement control and scroll on native refresh, never steals host search focus', async () => {
        const h=harness();h.open();await settle();
        const old=h.cache(), scroller=h.tab.containerEl.parentElement!;
        const empty=h.tab.containerEl.empty.bind(h.tab.containerEl);
        h.tab.containerEl.empty=()=>{empty();scroller.scrollTop=0;};
        old.focus(); expect(document.activeElement).toBe(old);
        scroller.scrollTop=129; h.tab.refresh();await settle();
        expect(h.cache()).not.toBe(old);
        expect(document.activeElement).toBe(h.cache());
        expect(scroller.scrollTop).toBe(129);
        const search=document.body.createEl('input');search.focus();
        h.tab.refresh();await settle();
        expect(document.activeElement).toBe(search);
    });

    it('holds a canceled touch gesture through its trailing native change and replays once without a save', async () => {
        Platform.isMobile=true;
        const h=harness();h.open();await settle();
        const input=h.cache(), updates=h.state.updates;
        pointer(input,'pointerdown');preview(input,63);
        h.tab.refresh();pointer(input,'pointercancel');
        await settle();expect(h.cache()).toBe(input);expect(h.state.updates).toBe(updates);
        expect(input.valueAsNumber).toBe(24);
        input.valueAsNumber=63;input.dispatchEvent(new Event('change'));await settle();
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        expect(h.state.updates).toBe(updates+1);expect(h.cache().valueAsNumber).toBe(24);
    });

    it.each([false,true])('replays a canceled drag with no trailing change after the existing short grace period (mobile=%s)', async mobile => {
        Platform.isMobile=mobile;
        const h=harness();h.open();await settle();
        const input=h.cache(), updates=h.state.updates;
        pointer(input,'pointerdown',mobile?'touch':'mouse');preview(input,62);
        h.tab.refresh();pointer(input,'pointercancel',mobile?'touch':'mouse');
        expect(h.state.updates).toBe(updates);
        await new Promise(resolve=>setTimeout(resolve,170));
        expect(h.state.updates).toBe(updates+1);expect(h.cache().valueAsNumber).toBe(24);
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('retires an invalidated drag after external model replacement; no stale callback or deferred update touches later model', async () => {
        Platform.isMobile=true;
        const h=harness();h.open();await settle();
        const input=h.cache(), updates=h.state.updates;
        pointer(input,'pointerdown');preview(input,55);h.tab.refresh();
        h.plugin.settings=structuredClone(h.plugin.settings);h.plugin.settings.cacheMinutes.metadata=15*60;
        h.tab.refresh();
        expect(h.state.updates).toBe(updates+1);expect(h.cache().valueAsNumber).toBe(15);
        input.dispatchEvent(new Event('change'));pointer(input,'pointerup');await settle();
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();expect(h.state.updates).toBe(updates+1);
        expect(h.cache().valueAsNumber).toBe(15);
    });

    it('does not replay a deferred native update into a hidden tab after a storage acknowledgement', async () => {
        Platform.isMobile=false;
        const h=harness();h.open();await settle();
        const updates=h.state.updates;
        const gate=deferred<void>();h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        const input=h.cache();pointer(input,'pointerdown','mouse');preview(input,38);
        input.dispatchEvent(new Event('change'));
        expect(h.plugin.saveSettings).toHaveBeenCalledOnce();
        h.tab.refresh();h.close();
        gate.resolve();await settle();
        expect(h.state.updates).toBe(updates);expect(h.tab.containerEl.children).toHaveLength(0);
        h.open();await settle();
        expect(h.state.updates).toBe(updates+1);expect(h.cache().valueAsNumber).toBe(38);
    });

    it('coalesces host refresh during native compound reorder, preserves open state and confirmed order on replay', async () => {
        const h=harness();h.open();await settle();
        const initial=h.row('Jump to section').controlEl.querySelector('details')!;
        initial.open=true;
        const rows=()=>[...h.row('Jump to section').controlEl.querySelectorAll<HTMLElement>('.folio-layout-row')];
        const labels=()=>rows().map(row=>row.querySelector('.folio-layout-name > span')!.textContent);
        const before=labels(), updates=h.state.updates;
        const gate=deferred<void>();h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        const [from,to]=rows();
        from.dispatchEvent(new Event('dragstart'));h.tab.refresh();await settle();
        expect(h.state.updates).toBe(updates);
        to.dispatchEvent(new Event('dragover',{cancelable:true}));to.dispatchEvent(new Event('drop',{cancelable:true}));from.dispatchEvent(new Event('dragend'));
        h.tab.update();await settle();expect(h.state.updates).toBe(updates);
        gate.resolve();await settle();
        expect(h.state.updates).toBe(updates+1);expect(labels().slice(0,2)).toEqual([before[1],before[0]]);
        expect(h.row('Jump to section').controlEl.querySelector('details')!.open).toBe(true);
    });
});
