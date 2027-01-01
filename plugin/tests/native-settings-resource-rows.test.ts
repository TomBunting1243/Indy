import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Setting as NativeSetting, SettingDefinitionRender, SettingGroup as NativeGroup} from 'obsidian';
import {ButtonComponent, createMockApp, DropdownComponent, installObsidianDom, Platform, SecretComponent, Setting, SettingGroup, ToggleComponent} from './obsidian-mock';
import {SettingsPanel, isResourceSettingsRow, RESOURCE_SETTINGS_ROWS, type ResourceSettingsRowId} from '../src/settings-tab';
import {DEFAULT_SETTINGS} from '../src/settings';
import {nativeSettingsDefinitions} from '../src/native-settings-definitions';
import {NativeSettingsRowOwner} from '../src/native-settings-row-owner';
import {SETTINGS_SECTIONS, settingsRow, type SettingsRowId} from '../src/settings-catalog';
import {resourceSettingVisible} from '../src/settings-resource-capability';
import {connectFolioAppearancePreference} from '../src/folio-appearance-preference';
import {deferred, settle} from './settings-reload-harness';

vi.mock('obsidian', async original => ({
    ...await original<Record<string, unknown>>(),
    requireApiVersion: (version: string) => version === '1.13.0',
}));

const cleanups: Array<() => void> = [];
const pointer = (target: EventTarget, type: string, pointerId = 3, pointerType = 'touch') => target.dispatchEvent(Object.assign(new Event(type, {bubbles: true}),
    {pointerId, pointerType, isPrimary: true}));
const visible = (row: SettingDefinitionRender) => typeof row.visible === 'function' ? row.visible() : row.visible;
const preview = (input: HTMLInputElement, value: number) => {
    input.valueAsNumber = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
};

function harness() {
    installObsidianDom();
    const fixture = createMockApp(), root = document.body.createDiv();
    const secrets: SecretComponent[] = [];
    const toggleControls = new Map<Setting, ToggleComponent>();
    const local = new Map<string, unknown>();
    const values = new Map<string,string>([['jack-library-tmdb', 'fixture-tmdb'], ['fixture-selected-id', 'fixture-value']]);
    const store = {
        getSecret: vi.fn((id: string) => values.get(id) ?? null),
        setSecret: vi.fn(),
        isEncryptionAvailable: vi.fn(() => true),
    };
    const loadLocalStorage = vi.fn((id: string) => local.get(id));
    const saveLocalStorage = vi.fn((id: string, value: unknown) => {local.set(id, value);});
    Object.assign(fixture.raw, {secretStorage: store, loadLocalStorage, saveLocalStorage});
    const adapter = vi.spyOn(fixture.raw.vault.adapter, 'read');
    const register = SecretComponent.prototype.onChange;
    vi.spyOn(SecretComponent.prototype, 'onChange').mockImplementation(function(this: SecretComponent, callback) {
        secrets.push(this); return register.call(this, callback);
    });
    vi.spyOn(Setting.prototype, 'addToggle').mockImplementation(function(this: Setting, build) {
        const toggle = new ToggleComponent(this.controlEl);
        toggleControls.set(this, toggle);
        build(toggle as never); return this;
    });
    vi.spyOn(Setting.prototype, 'addDropdown').mockImplementation(function(this: Setting, build) {
        build(new DropdownComponent(this.controlEl) as never); return this;
    });
    vi.spyOn(Setting.prototype, 'addButton').mockImplementation(function(this: Setting, build) {
        build(new ButtonComponent(this.controlEl) as never); return this;
    });
    const original = Setting.prototype.addSlider;
    const formats = new Map<Setting, (value: number) => string>();
    vi.spyOn(Setting.prototype, 'addSlider').mockImplementation(function(this: Setting, build) {
        const row = this, sliderEl = this.controlEl.createEl('input', {attr: {type: 'range'}});
        return original.call(this, control => {
            const set = control.setValue.bind(control);
            let instant = true;
            Object.assign(control, {
                sliderEl,
                setInstant(value: boolean) {instant = value; return control;},
                setDisplayFormat(format: (value: number) => string) {formats.set(row, format); return control;},
                setValue(value: number) {sliderEl.valueAsNumber = value; set(value); return control;},
            });
            const notify = () => {const value = sliderEl.valueAsNumber; set(value); void control.change?.(value as never);};
            sliderEl.oninput = () => { if (instant) notify(); };
            sliderEl.onchange = () => { if (!instant) notify(); };
            build(control);
        });
    });
    const appearance = connectFolioAppearancePreference(fixture.app, 'jack-library');
    const peer = connectFolioAppearancePreference(fixture.app, 'folio-views');
    const bindAppearance = vi.spyOn(appearance, 'bind');
    let motionEnabled = false;
    const releaseMotion = vi.fn(), motion = {
        get enabled() {return motionEnabled;},
        unsaved: false,
        choose: vi.fn((value: boolean) => {motionEnabled = value;}),
        bindSettings: vi.fn(() => releaseMotion),
    };
    const plugin = {
        settings: structuredClone(DEFAULT_SETTINGS), disposed: false, folioAppearance: appearance, motionPreference: motion,
        saveSettings: vi.fn(async () => {}), onExternalSettingsChange: vi.fn(async () => {}),
        refreshMediaPages: vi.fn(), tvAiring: {setEnabled: vi.fn()},
    };
    const panel = new SettingsPanel(fixture.app, plugin as never, {containerEl: root});
    const load = vi.fn(async () => panel);
    const owner = new NativeSettingsRowOwner<SettingsPanel, SettingsRowId>(() => panel, load,
        undefined, generation => panel.retireNativeGeneration(generation));
    const presenter = {
        visible: (id: SettingsRowId) => resourceSettingVisible(id, fixture.app, plugin),
        ownsSlot: (_id: SettingsRowId, setting: NativeSetting) => root.contains(setting.settingEl),
        render(id: SettingsRowId, setting: NativeSetting, _group: NativeGroup, chunk: SettingsPanel,
            current: () => boolean, generation: symbol) {
            if (!isResourceSettingsRow(id)) throw Error('Outside Stage3 fixture');
            return chunk.mountNativeResourceRow(id, setting, generation, current);
        },
        unavailable: vi.fn(),
    };
    let definitions = nativeSettingsDefinitions(owner, presenter);
    let groups = new Map<string, SettingGroup>();
    const definitionFor = (id: ResourceSettingsRowId) => {
        const section = SETTINGS_SECTIONS.find(section => section.kind === 'group' && section.rows.includes(id));
        if (!section || section.kind !== 'group') throw Error('Fixture row has no group');
        const group = definitions.find(def => 'type' in def && def.type === 'group' && def.heading === section.heading);
        if (!group || !('type' in group) || group.type !== 'group') throw Error('Fixture has no native definition group');
        const row = group.items?.find(item => 'name' in item && item.name === settingsRow(id).name) as SettingDefinitionRender | undefined;
        if (!row?.render) throw Error('Fixture missing native row');
        return {row, section};
    };
    const reindex = () => {
        definitions = nativeSettingsDefinitions(owner, presenter);
        groups = new Map();
    };
    function mount(id: ResourceSettingsRowId) {
        const {row, section} = definitionFor(id);
        let group = groups.get(section.heading);
        if (!group) {group = new SettingGroup(root).setHeading(section.heading); groups.set(section.heading, group);}
        const setting = new Setting(group.listEl).setName(row.name);
        if (typeof row.desc === 'string') setting.setDesc(row.desc);
        const release = row.render(setting as unknown as NativeSetting, group as unknown as NativeGroup);
        return {setting, control: toggleControls.get(setting), format: formats.get(setting), cleanup: () => release?.()};
    }
    const close = () => {owner.dispose(); panel.hide(); peer.dispose(); appearance.dispose();};
    cleanups.push(close);
    return {fixture, root, store, local, loadLocalStorage, saveLocalStorage, adapter, bindAppearance, appearance, peer, motion, releaseMotion,
        secrets, plugin, panel, owner, presenter, load, reindex, definitionFor, mount,
        // A model of the eventual host update boundary, not a native API integration test.
        updateCache() {
            if (panel.shouldDeferNativeUpdate()) return null;
            reindex();
            const row = mount('metadataCache');
            return row.setting.controlEl.querySelector('input')!;
        },
    };
}
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    vi.restoreAllMocks(); document.body.replaceChildren(); Platform.isMobile = false;
});

describe('unexposed native resource setting mounts', () => {
    it('indexes all metadata and appearance controls without key reads, encryption checks, persistence or row construction', () => {
        const h = harness();
        h.loadLocalStorage.mockClear(); // constructing actual preferences legitimately reads their device choices
        for (const id of RESOURCE_SETTINGS_ROWS) expect(visible(h.definitionFor(id).row)).toBe(true);
        h.reindex();
        expect(h.root.children.length).toBe(0);
        expect(h.store.getSecret).not.toHaveBeenCalled();
        expect(h.store.isEncryptionAvailable).not.toHaveBeenCalled();
        expect(h.loadLocalStorage).not.toHaveBeenCalled();
        expect(h.saveLocalStorage).not.toHaveBeenCalled();
        expect(h.adapter).not.toHaveBeenCalled();
        expect(h.load).not.toHaveBeenCalled();
        expect(h.bindAppearance).not.toHaveBeenCalled();
        expect(h.motion.bindSettings).not.toHaveBeenCalled();
        Object.defineProperty(h.fixture.raw, 'secretStorage', {configurable: true, get() {throw Error('Unavailable');}});
        for (const id of RESOURCE_SETTINGS_ROWS) expect(visible(h.definitionFor(id).row)).toBe(!id.startsWith('credential:'));
        expect(resourceSettingVisible('appearance', h.fixture.app, {})).toBe(false);
        expect(resourceSettingVisible('motion', h.fixture.app, {motionPreference: h.motion})).toBe(false);
        expect(h.mount('keyStorage').setting.desc).toContain('Update Obsidian to enter keys.');
        expect(h.mount('credential:jack-library-tmdb').setting.desc).toContain('Couldn’t check the key.');
        expect(h.secrets).toHaveLength(0);
        expect(h.store.getSecret).not.toHaveBeenCalled();
    });

    it('mounts twelve actual host rows in catalogue order and captures encryption only once across the generation', () => {
        const h = harness();
        const mounted = RESOURCE_SETTINGS_ROWS.map(id => h.mount(id));
        expect(mounted.map(row => row.setting.name)).toEqual(RESOURCE_SETTINGS_ROWS.map(id => settingsRow(id).name));
        expect([...h.root.children].map(group => group.children.length)).toEqual([10,2]);
        expect(mounted.every(({setting}) => setting.settingEl.children.length === 2
            && setting.settingEl.firstElementChild === setting.infoEl && setting.settingEl.lastElementChild === setting.controlEl)).toBe(true);
        expect(h.store.isEncryptionAvailable).toHaveBeenCalledOnce();
        expect(h.store.getSecret.mock.calls).toEqual([['jack-library-tmdb'], ['jack-library-igdb-client-id'], ['jack-library-igdb-client-secret']]);
        expect(h.secrets.map(key => key.value)).toEqual(['jack-library-tmdb', 'jack-library-igdb-client-id', 'jack-library-igdb-client-secret','']);
        expect(mounted[0].setting.desc).toContain('encrypted keychain');
        expect(mounted[1].setting.desc).toContain('Using a saved key on this device');
        expect(h.bindAppearance).toHaveBeenCalledExactlyOnceWith(h.root);
        expect(h.motion.bindSettings).toHaveBeenCalledExactlyOnceWith(document);
        expect(h.root.hasAttribute('data-folio-appearance')).toBe(true);
        expect(h.root.hasAttribute('data-library-settings')).toBe(true);
        expect(h.store.setSecret).not.toHaveBeenCalled();
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        expect(h.saveLocalStorage).not.toHaveBeenCalled();
        expect(h.presenter.unavailable).not.toHaveBeenCalled();
        expect(h.fixture.writes).toEqual([]);
        expect(mounted[9].format?.(1)).toBe('1 hour');
        expect(mounted[9].format?.(72)).toBe('72 hours');
        expect(mounted[9].setting.controlEl.querySelector('.library-cache-hours')).toBeNull();
    });

    it('links and unlinks selected key identifiers through the original persistence path while retired callbacks are inert', () => {
        const h = harness(), first = h.mount('credential:jack-library-tmdb'), old = h.secrets[0];
        old.change?.('fixture-selected-id');
        expect(h.saveLocalStorage).toHaveBeenCalledExactlyOnceWith('jack-library.secret-link.v1.jack-library-tmdb', 'fixture-selected-id');
        expect(first.setting.desc).toContain('in keychain');
        const oldUnlink = first.setting.controlEl.querySelector('button')!;
        h.reindex();
        const replacement = h.mount('credential:jack-library-tmdb'), current = h.secrets[1];
        expect(current.value).toBe('fixture-selected-id');
        expect(h.store.isEncryptionAvailable).toHaveBeenCalledTimes(2);
        const before = h.saveLocalStorage.mock.calls.length;
        old.change?.(''); oldUnlink.click(); first.cleanup();
        expect(h.saveLocalStorage).toHaveBeenCalledTimes(before);
        expect(first.setting.settingEl.isConnected).toBe(true); // native host still owns the old DOM
        replacement.setting.controlEl.querySelector('button')!.click();
        expect(h.saveLocalStorage).toHaveBeenLastCalledWith('jack-library.secret-link.v1.jack-library-tmdb', '!unlinked');
        expect(replacement.setting.desc).toContain('not set');
        expect(current.value).toBe('');
        expect(h.store.setSecret).not.toHaveBeenCalled();
    });

    it('shares TV-airing and poster save/side-effect semantics with legacy settings', async () => {
        const h = harness(), tv = h.mount('tvAiring').control!, posters = h.mount('posters').control!;
        const gate = deferred<void>(); h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        tv.onClick(); expect(h.plugin.tvAiring.setEnabled).not.toHaveBeenCalled();
        gate.resolve(); await settle();
        expect(h.plugin.settings.checkTvEpisodes).toBe(true);
        expect(h.plugin.tvAiring.setEnabled).toHaveBeenCalledExactlyOnceWith(true);
        posters.onClick(); await settle();
        expect(h.plugin.settings.downloadNewPosters).toBe(true);
        expect(h.plugin.refreshMediaPages).toHaveBeenCalledTimes(2);
        expect(h.fixture.writes).toEqual([]);
    });

    it('updates shared appearance without losing the native selector and releases per-row owners and root binding safely', () => {
        const h = harness(), old = h.mount('appearance'), motion = h.mount('motion');
        const oldSelect = old.setting.controlEl.querySelector('select')!;
        h.peer.choose('apple');
        expect(oldSelect.value).toBe('apple');
        expect(h.root.getAttribute('data-folio-appearance')).toBe('apple');
        const next = h.mount('appearance'), select = next.setting.controlEl.querySelector('select')!;
        oldSelect.value = 'obsidian'; oldSelect.dispatchEvent(new Event('change')); old.cleanup();
        expect(h.appearance.current()).toBe('apple');
        select.value = 'obsidian'; select.dispatchEvent(new Event('change'));
        expect(h.peer.current()).toBe('obsidian');
        const newMotion = h.mount('motion');
        motion.control!.onClick(); motion.cleanup();
        expect(h.motion.choose).not.toHaveBeenCalled();
        expect(h.releaseMotion).toHaveBeenCalledOnce();
        expect(h.root.hasAttribute('data-library-settings')).toBe(true);
        newMotion.control!.onClick();
        expect(h.motion.choose).toHaveBeenCalledExactlyOnceWith(true);
        expect(h.bindAppearance).toHaveBeenCalledOnce();
        h.owner.hide();
        expect(h.root.hasAttribute('data-library-settings')).toBe(false);
        expect(h.root.hasAttribute('data-folio-appearance')).toBe(false);
        expect(h.releaseMotion).toHaveBeenCalledTimes(2);
        expect(next.setting.settingEl.isConnected).toBe(true);
        h.peer.choose('apple');
        expect(select.value).toBe('obsidian'); // retired subscription is gone even though DOM remains
    });

    it.each([true,false])('keeps a simulated native host update out of a cache drag and pending save (mobile=%s)', async mobile => {
        Platform.isMobile = mobile;
        const h = harness(), cache = h.mount('metadataCache');
        const input = cache.setting.controlEl.querySelector('input')!;
        expect(h.panel.shouldDeferNativeUpdate()).toBe(false);
        pointer(input, 'pointerdown', 3, mobile ? 'touch' : 'mouse');
        expect(h.updateCache()).toBeNull();
        const gate = deferred<void>(); h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        preview(input, 47);
        expect(h.updateCache()).toBeNull();
        expect(input.getAttribute('aria-valuetext')).toBe('47 hours');
        pointer(input, 'pointerup', 4); // unrelated pointer must not end the drag
        expect(h.updateCache()).toBeNull();
        pointer(input, 'pointerup', 3);
        input.dispatchEvent(new Event('change'));
        expect(h.updateCache()).toBeNull();
        expect(h.plugin.saveSettings).toHaveBeenCalledOnce();
        gate.resolve(); await settle();
        expect(h.panel.shouldDeferNativeUpdate()).toBe(false);
        expect(h.plugin.settings.cacheMinutes.metadata).toBe(47 * 60);
        const newInput = h.updateCache()!;
        expect(newInput).not.toBe(input);
        expect(newInput.valueAsNumber).toBe(47);
        cache.cleanup();
        pointer(newInput, 'pointerdown');
        expect(h.updateCache()).toBeNull();
        window.dispatchEvent(new Event('blur'));
        expect(h.panel.shouldDeferNativeUpdate()).toBe(false);
        expect(h.fixture.writes).toEqual([]);
    });

    it('cancels mobile scroll preview without saving, and does not accept late callbacks from a retired slider', async () => {
        Platform.isMobile = true;
        const h = harness(), cache = h.mount('metadataCache'), input = cache.setting.controlEl.querySelector('input')!;
        pointer(input, 'pointerdown'); preview(input, 56);
        expect(h.updateCache()).toBeNull();
        pointer(input, 'pointercancel');
        expect(input.valueAsNumber).toBe(24);
        input.valueAsNumber = 56; input.dispatchEvent(new Event('change')); await settle();
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        const newInput = h.updateCache()!;
        expect(newInput.valueAsNumber).toBe(24);
        preview(input, 61); input.dispatchEvent(new Event('change')); await settle();
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        expect(newInput.valueAsNumber).toBe(24);
    });
});
