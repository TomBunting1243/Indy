import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Setting as NativeSetting, SettingDefinitionRender, SettingGroup as NativeGroup} from 'obsidian';
import {ButtonComponent, createMockApp, DropdownComponent, installObsidianDom, Setting, SettingGroup, ToggleComponent} from './obsidian-mock';
import {SettingsPanel, isSimpleSettingsRow, SIMPLE_SETTINGS_ROWS, type SimpleSettingsRowId} from '../src/settings-tab';
import {DEFAULT_SETTINGS} from '../src/settings';
import {nativeSettingsDefinitions} from '../src/native-settings-definitions';
import {NativeSettingsRowOwner} from '../src/native-settings-row-owner';
import {SETTINGS_SECTIONS, settingsRow, type SettingsRowId} from '../src/settings-catalog';
import {bindWishlist, watchWishlist} from '../src/wishlist';

const modal = vi.hoisted(() => ({open: vi.fn(), dispose: vi.fn(), template: vi.fn()}));
vi.mock('../src/media-folder-entry', () => ({openMediaFolderEntry: modal.open}));
vi.mock('../src/document-editor', () => ({DocumentEditor: class {
    isEditingTemplate = false;
    constructor(private readonly _plugin: unknown, private readonly invoker: () => HTMLElement | null) {}
    open() {this.isEditingTemplate = true; modal.template(this.invoker());}
}}));

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => {resolve = yes; reject = no;});
    return {promise, resolve, reject};
}

function harness() {
    installObsidianDom();
    vi.stubGlobal('LIBRARY_BUILD', 'native-fixture');
    const fixture = createMockApp(), root = document.body.createDiv();
    const toggles = new Map<Setting, ToggleComponent>(), dropdowns = new Map<Setting, DropdownComponent>();
    vi.spyOn(Setting.prototype, 'addToggle').mockImplementation(function(this: Setting, build) {
        const control = new ToggleComponent(this.controlEl);
        toggles.set(this, control); build(control as never); return this;
    });
    vi.spyOn(Setting.prototype, 'addDropdown').mockImplementation(function(this: Setting, build) {
        const control = new DropdownComponent(this.controlEl);
        dropdowns.set(this, control); build(control as never); return this;
    });
    vi.spyOn(Setting.prototype, 'addButton').mockImplementation(function(this: Setting, build) {
        build(new ButtonComponent(this.controlEl) as never); return this;
    });
    const adapter = vi.spyOn(fixture.app.vault.adapter, 'read').mockResolvedValue(JSON.stringify({version: '1.0.2'}));
    const plugin = {
        settings: structuredClone(DEFAULT_SETTINGS), manifest: {version: '1.0.2', id: 'jack-library'},
        disposed: false, saveSettings: vi.fn(async () => {}), onExternalSettingsChange: vi.fn(async () => {}), openCheckup: vi.fn(),
        refreshMediaPages: vi.fn(), refreshSectionCommands: vi.fn(), autoHeader: {schedule: vi.fn()},
    };
    const panel = new SettingsPanel(fixture.app, plugin as never, {containerEl: root});
    const owner = new NativeSettingsRowOwner<SettingsPanel, SettingsRowId>(() => panel, async () => panel,
        undefined, generation => panel.retireNativeGeneration(generation));
    const presenter = {
        ownsSlot: (_id: SettingsRowId, setting: NativeSetting) => root.contains(setting.settingEl),
        render(id: SettingsRowId, setting: NativeSetting, _group: NativeGroup, chunk: SettingsPanel,
            current: () => boolean, generation: symbol) {
            if (!isSimpleSettingsRow(id)) throw Error('Complex groups are not part of stage 2');
            return chunk.mountNativeSimpleRow(id, setting, generation, current);
        },
        unavailable: vi.fn(),
    };
    let definitions = nativeSettingsDefinitions(owner, presenter);
    let groups = new Map<string, SettingGroup>();
    function reindex() {
        definitions = nativeSettingsDefinitions(owner, presenter);
        groups = new Map();
    }
    function mount(id: SimpleSettingsRowId) {
        const section = SETTINGS_SECTIONS.find(section => section.kind === 'group' && section.rows.includes(id));
        if (!section || section.kind !== 'group') throw Error('Fixture row has no group');
        const definition = definitions.find(def => 'type' in def && def.type === 'group' && def.heading === section.heading);
        if (!definition || !('type' in definition) || definition.type !== 'group') throw Error('Fixture has no native definition group');
        let group = groups.get(section.heading);
        if (!group) {group = new SettingGroup(root).setHeading(section.heading); groups.set(section.heading, group);}
        const row = definition.items?.find(item => 'name' in item && item.name === settingsRow(id).name) as SettingDefinitionRender | undefined;
        if (!row?.render) throw Error('Fixture has no native definition row');
        const setting = new Setting(group.listEl);
        setting.setName(row.name);
        if (typeof row.desc === 'string') setting.setDesc(row.desc);
        const cleanup = row.render(setting as unknown as NativeSetting, group as unknown as NativeGroup);
        return {setting, field: toggles.get(setting), dropdown: dropdowns.get(setting), cleanup: () => cleanup?.(),
            button: () => setting.controlEl.querySelector('button')!};
    }
    const folder = {current: undefined as (() => boolean) | undefined, done: undefined as (() => void) | undefined};
    modal.open.mockReset().mockImplementation((_app, _plugin, _root, current, done) => {
        folder.current = current; folder.done = done; return modal.dispose;
    });
    modal.dispose.mockClear(); modal.template.mockClear();
    const release = bindWishlist(fixture.app, () => plugin.settings.wishlistEnabled);
    const wishlistChanged = vi.fn();
    const unsubscribe = watchWishlist(fixture.app, wishlistChanged);
    const close = () => { owner.hide(); panel.hide(); unsubscribe(); release(); };
    return {fixture, root, plugin, adapter, presenter, mount, reindex, owner, panel, folder, wishlistChanged, close};
}
afterEach(() => {vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren();});

describe('unexposed native simple setting row mounts', () => {
    it('mounts all fourteen real rows into host-provided Setting objects and keeps indexing inert', async () => {
        const h = harness();
        expect(h.root.children.length).toBe(0);
        expect(h.adapter).not.toHaveBeenCalled();
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        const mounted = SIMPLE_SETTINGS_ROWS.map(id => h.mount(id));
        expect(mounted.map(item => item.setting.name)).toEqual(SIMPLE_SETTINGS_ROWS.map(id => settingsRow(id).name));
        // Native info/description plus one control container; no legacy Setting is nested.
        expect([...h.root.children].map(group => group.children.length)).toEqual([4, 4, 4, 2]);
        expect(mounted.every(({setting}) => setting.settingEl.children.length === 2
            && setting.settingEl.firstElementChild === setting.infoEl && setting.settingEl.lastElementChild === setting.controlEl)).toBe(true);
        expect(h.presenter.unavailable).not.toHaveBeenCalled();
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        await settle();
        expect(h.adapter).toHaveBeenCalledExactlyOnceWith(`${h.fixture.app.vault.configDir}/plugins/jack-library/manifest.json`);
        const version = mounted[SIMPLE_SETTINGS_ROWS.indexOf('version')].setting;
        expect(version.desc).toContain('1.0.2 · build native-f');
        const credits = mounted[SIMPLE_SETTINGS_ROWS.indexOf('credits')].setting.descEl;
        expect([...credits.querySelectorAll('a')].map(link => link.href)).toEqual(['https://www.themoviedb.org/', 'https://openlibrary.org/', 'https://www.igdb.com/', 'https://books.google.com/']);
        expect(h.fixture.writes).toEqual([]);
        h.close();
    });

    it('mounts actual provider nodes in the native descEl even when the older host setDesc coerces a fragment to text', () => {
        const h = harness();
        // Obsidian 1.13.4 Setting.setDesc delegates to descEl.setText.
        // Reproduce the precise coercion rather than a fake host accepting fragments.
        const old = Setting.prototype.setDesc;
        const coercion = vi.spyOn(Setting.prototype, 'setDesc').mockImplementation(function(this: Setting, desc) {
            this.descEl.textContent = String(desc);
            return old.call(this, desc);
        });
        const probe = new Setting(h.root);
        const fragment = document.createDocumentFragment();
        fragment.append(document.createElement('a'));
        probe.setDesc(fragment as unknown as string);
        expect(probe.descEl.textContent).toBe('[object DocumentFragment]');
        coercion.mockClear();
        const {setting} = h.mount('credits');
        expect(coercion).not.toHaveBeenCalled();
        expect(setting.descEl.isConnected).toBe(true);
        expect(setting.descEl.parentElement).toBe(setting.infoEl);
        const links = [...setting.descEl.querySelectorAll('a')];
        expect(links.map(link => link.href)).toEqual(['https://www.themoviedb.org/', 'https://openlibrary.org/', 'https://www.igdb.com/', 'https://books.google.com/']);
        expect(links.every(link => link.ownerDocument === setting.settingEl.ownerDocument
            && link.target === '_blank' && link.relList.contains('noopener') && link.relList.contains('noreferrer'))).toBe(true);
        expect(links[0].querySelector('[role="img"][aria-label="TMDB"]')).not.toBeNull();
        expect(setting.descEl.textContent).not.toContain('[object DocumentFragment]');
        expect(setting.descEl.children).toHaveLength(4);
        h.close();
    });

    it('commits real wishlist, command and logging preferences through existing save/confirmation and side effects', async () => {
        const h = harness();
        const wishlist = h.mount('wishlist').field!, commands = h.mount('sectionCommands').field!;
        const markdown = h.mount('markdownNew').field!, grade = h.mount('markdownGrade').field!;
        const date = h.mount('finishDate').dropdown!;
        const gate = deferred<void>();
        h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        wishlist.onClick();
        expect(h.plugin.settings.wishlistEnabled).toBe(false);
        expect(h.wishlistChanged).not.toHaveBeenCalled();
        expect(wishlist.disabled).toBe(true);
        gate.resolve(); await settle();
        expect(h.plugin.settings.wishlistEnabled).toBe(true);
        expect(h.wishlistChanged).toHaveBeenCalledOnce();
        expect(h.plugin.refreshMediaPages).toHaveBeenCalledOnce();
        expect(wishlist.disabled).toBe(false);
        commands.onClick(); await settle();
        expect(h.plugin.settings.collectionSectionCommands).toBe(true);
        expect(h.plugin.refreshSectionCommands).toHaveBeenCalledOnce();
        expect(h.plugin.refreshMediaPages).toHaveBeenCalledOnce();
        markdown.onClick(); await settle(); grade.onClick(); await settle();
        date.selectEl.value = 'release'; date.selectEl.dispatchEvent(new Event('change')); await settle();
        expect(h.plugin.settings).toMatchObject({markdownOnlyNewNotes: true, writeMarkdownGrade: false, plainMarkdown: false, defaultFinishDate: 'release'});
        expect(h.fixture.writes).toEqual([]);
        h.close();
    });

    it('updates media hints in arbitrary native render order only on confirmed writes', async () => {
        const h = harness();
        const title = h.mount('showTitles'), plain = h.mount('plainView');
        const header = h.mount('automaticHeaders'), blocks = h.mount('renderBlocks');
        const gate = deferred<void>();
        h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        header.field!.onClick();
        expect(title.setting.desc).not.toContain('Shown when headers are on.');
        gate.resolve(); await settle();
        expect(title.setting.desc).toContain('Shown when headers are on.');
        expect(h.plugin.autoHeader.schedule).toHaveBeenCalledOnce();
        plain.field!.onClick(); await settle();
        expect(plain.setting.desc).toContain('Your choices below are saved.');
        expect(title.setting.desc).not.toContain('Shown when headers are on.');
        title.field!.onClick(); await settle(); blocks.field!.onClick(); await settle();
        expect(h.plugin.settings).toMatchObject({productionHeader: false, productionHeaderChosen: true, plainMarkdown: true, showMediaTitles: false, renderBlocks: false});
        expect(h.fixture.writes).toEqual([]);
        h.close();
    });

    it('keeps the accepted save and its side effects, refreshes a replacement row, never restores a retired control', async () => {
        const h = harness();
        const gate = deferred<void>(); h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        const old = h.mount('wishlist');
        old.field!.onClick();
        const restoreOld = vi.spyOn(old.field!, 'setValue');
        const replacement = h.mount('wishlist');
        expect(replacement.field!.getValue()).toBe(false);
        expect(old.setting.settingEl.isConnected).toBe(true); // host has deliberately not yet detached the old row
        gate.resolve(); await settle();
        expect(h.plugin.settings.wishlistEnabled).toBe(true);
        expect(replacement.field!.getValue()).toBe(true);
        expect(restoreOld).not.toHaveBeenCalled();
        expect(h.wishlistChanged).toHaveBeenCalledOnce();
        expect(h.plugin.saveSettings).toHaveBeenCalledOnce();
        old.cleanup();
        replacement.field!.onClick(); await settle();
        expect(h.plugin.settings.wishlistEnabled).toBe(false);
        h.close();
    });

    it('a failed native change reverts the live choice using the existing readback boundary', async () => {
        const h = harness(), grade = h.mount('markdownGrade').field!;
        h.plugin.saveSettings.mockRejectedValueOnce(Error('fixture failure'));
        grade.onClick(); await settle();
        expect(h.plugin.settings.writeMarkdownGrade).toBe(true);
        expect(grade.getValue()).toBe(true);
        expect(grade.disabled).toBe(false);
        expect(h.plugin.onExternalSettingsChange).toHaveBeenCalledOnce();
        expect(h.fixture.writes).toEqual([]);
        h.close();
    });

    it('finishes a header save from an older generation in the current row, not the retired DOM', async () => {
        const h = harness();
        const old = h.mount('automaticHeaders');
        const gate = deferred<void>(); h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        old.field!.onClick();
        const restoreOld = vi.spyOn(old.field!, 'setValue');
        h.reindex();
        const title = h.mount('showTitles'), replacement = h.mount('automaticHeaders');
        expect(replacement.field!.getValue()).toBe(true);
        gate.resolve(); await settle();
        expect(h.plugin.settings.productionHeader).toBe(false);
        expect(replacement.field!.getValue()).toBe(false);
        expect(title.setting.desc).toContain('Shown when headers are on.');
        expect(restoreOld).not.toHaveBeenCalled();
        expect(h.plugin.autoHeader.schedule).toHaveBeenCalledOnce();
        expect(h.plugin.refreshMediaPages).toHaveBeenCalledOnce();
        h.close();
    });

    it('ignores retired connected actions and a late version read', async () => {
        const h = harness();
        const oldCheck = h.mount('checkup');
        const newCheck = h.mount('checkup');
        oldCheck.button().click();
        expect(h.plugin.openCheckup).not.toHaveBeenCalled();
        newCheck.button().click();
        expect(h.plugin.openCheckup).toHaveBeenCalledOnce();
        const gate = deferred<string>(); h.adapter.mockReturnValueOnce(gate.promise);
        const oldVersion = h.mount('version');
        h.adapter.mockResolvedValueOnce(JSON.stringify({version:'1.0.3'}));
        const currentVersion = h.mount('version');
        gate.resolve(JSON.stringify({version:'1.0.9'})); await settle();
        expect(oldVersion.setting.desc).not.toContain('1.0.9');
        expect(currentVersion.setting.desc).toContain('Version 1.0.3 is installed. Restart Obsidian to load it.');
        h.close();
    });

    it('keeps an open folder dialog through a native row generation refresh, focuses the new invoker, disposes on actual hide', () => {
        const h = harness(), old = h.mount('folders');
        old.button().click();
        expect(modal.open).toHaveBeenCalledOnce();
        expect(h.folder.current?.()).toBe(true);
        h.reindex();
        const next = h.mount('folders');
        old.button().click(); next.button().click();
        expect(modal.open).toHaveBeenCalledOnce();
        expect(modal.dispose).not.toHaveBeenCalled();
        expect(h.folder.current?.()).toBe(true);
        h.folder.done?.();
        expect(document.activeElement).toBe(next.button());
        next.button().click();
        expect(modal.open).toHaveBeenCalledTimes(2);
        h.close();
        expect(modal.dispose).toHaveBeenCalledOnce();
        expect(h.folder.current?.()).toBe(false);
    });

    it('does not open a retired template row after its lazy import; current row keeps its real invoker', async () => {
        const h = harness(), old = h.mount('templates');
        old.button().click();
        old.cleanup();
        await settle();
        expect(modal.template).not.toHaveBeenCalled();
        old.setting.settingEl.remove();
        const next = h.mount('templates');
        next.button().click();
        await vi.waitFor(() => expect(modal.template).toHaveBeenCalledExactlyOnceWith(next.button()));
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        h.close();
    });
});
