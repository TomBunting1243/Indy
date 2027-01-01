import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Setting as NativeSetting, SettingDefinitionRender, SettingGroup as NativeGroup} from 'obsidian';
import {ButtonComponent, createMockApp, DropdownComponent, installObsidianDom, Setting, SettingGroup, ToggleComponent} from './obsidian-mock';
import {SettingsPanel, isCompoundSettingsRow, type CompoundSettingsRowId} from '../src/settings-tab';
import {DEFAULT_SETTINGS} from '../src/settings';
import {nativeSettingsDefinitions} from '../src/native-settings-definitions';
import {NativeSettingsRowOwner} from '../src/native-settings-row-owner';
import {settingsRow, type SettingsRowId} from '../src/settings-catalog';
import {SettingsEdit} from '../src/settings-edit';
import {HEADER_LINKS, linkEnabled} from '../src/header-links';
import {titleShortcuts} from '../src/settings-layout-model';
import {deferred, settle} from './settings-reload-harness';

const cleanups: Array<() => void> = [];
function fixture() {
    installObsidianDom();
    const mock = createMockApp(), scroller = document.body.createDiv({cls: 'vertical-tab-content'}), root = scroller.createDiv();
    const fields = new Map<Setting, ToggleComponent>();
    vi.spyOn(Setting.prototype, 'addToggle').mockImplementation(function(this: Setting, build) {
        const toggle = new ToggleComponent(this.controlEl);
        toggle.toggleEl.tabIndex = 0;
        fields.set(this, toggle); build(toggle as never); return this;
    });
    vi.spyOn(Setting.prototype, 'addDropdown').mockImplementation(function(this: Setting, build) {
        build(new DropdownComponent(this.controlEl) as never); return this;
    });
    vi.spyOn(Setting.prototype, 'addButton').mockImplementation(function(this: Setting, build) {
        build(new ButtonComponent(this.controlEl) as never); return this;
    });
    const settings = structuredClone(DEFAULT_SETTINGS);
    const plugin = {
        settings, disposed: false, saveSettings: vi.fn(async () => {}),
        onExternalSettingsChange: vi.fn(async () => {}), refreshMediaPages: vi.fn(),
    };
    const panel = new SettingsPanel(mock.app, plugin as never, {containerEl: root});
    const owner = new NativeSettingsRowOwner<SettingsPanel, SettingsRowId>(() => panel, async () => panel,
        undefined, generation => panel.retireNativeGeneration(generation));
    const unavailable = vi.fn();
    const presenter = {
        ownsSlot: (_id: SettingsRowId, setting: NativeSetting) => root.contains(setting.settingEl),
        render(id: SettingsRowId, setting: NativeSetting, _group: NativeGroup, chunk: SettingsPanel,
            current: () => boolean, generation: symbol) {
            if (!isCompoundSettingsRow(id)) throw Error('Outside Stage4 fixture');
            return chunk.mountNativeCompoundRow(id, setting, generation, current);
        },
        unavailable,
    };
    let definitions = nativeSettingsDefinitions(owner, presenter);
    let group = new SettingGroup(root);
    const definitionFor = (id: CompoundSettingsRowId) => {
        const definition = definitions.find(row => 'name' in row && row.name === settingsRow(id).name) as SettingDefinitionRender | undefined;
        if (!definition?.render) throw Error('Missing actual compound render definition');
        return definition;
    };
    function mount(id: CompoundSettingsRowId) {
        const definition = definitionFor(id);
        const setting = new Setting(group.listEl).setName(definition.name);
        if (typeof definition.desc === 'string') setting.setDesc(definition.desc);
        setting.settingEl.addClass('setting-item');
        setting.controlEl.addClass('setting-item-control');
        setting.nameEl.textContent = definition.name;
        const release = definition.render(setting as unknown as NativeSetting, group as unknown as NativeGroup);
        const details = setting.controlEl.querySelector('details')!;
        const summary = details?.querySelector('summary')!;
        const select = (name: string) => details.querySelector<HTMLSelectElement>('select[aria-label="' + name + '"]')!;
        const choose = (name: string, value: string) => {
            const field = select(name); field.value = value; field.dispatchEvent(new Event('change'));
        };
        const links = (name: string) => details.querySelector<HTMLElement>('[aria-label="' + name + '"]')!;
        const items = () => [...details.querySelectorAll<HTMLElement>('.folio-layout-row')];
        const labels = () => items().map(row => row.querySelector('.folio-layout-name > span')!.textContent);
        const button = (label: string, control: string) => items()[labels().indexOf(label)].querySelector<HTMLElement>('[data-layout-control="' + control + '"]')!;
        const reset = details.querySelector<HTMLButtonElement>('[data-library-layout-focus=reset]');
        return {definition, setting, details, summary, select, choose, links, items, labels, button, reset,
            cleanup: () => release?.()};
    }
    const reindex = () => {definitions = nativeSettingsDefinitions(owner, presenter); group = new SettingGroup(root);};
    cleanups.push(() => {owner.dispose(); panel.hide();});
    return {mock, root, scroller, plugin, panel, owner, definitionFor, mount, reindex, unavailable};
}
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    vi.restoreAllMocks(); document.body.replaceChildren();
});
function shiftTab(el: HTMLElement) {
    return el.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab', shiftKey: true, bubbles: true, cancelable: true}));
}

describe('unexposed native compound disclosures', () => {
    it('indexes real aliases without rendering or writing, then mounts the single genuine disclosure inside each native anchor', () => {
        const h = fixture();
        expect(h.definitionFor('headerLinks').aliases).toEqual([...new Set(['Link style','Show links for', ...Object.values(HEADER_LINKS).flat()])]);
        const aliases = h.definitionFor('jump').aliases!;
        expect(aliases).toContain('Menu preview'); expect(aliases).toContain('Reset order'); expect(aliases).toContain('Screenshots');
        expect(h.root.querySelector('details')).toBeNull();
        expect(h.plugin.saveSettings).not.toHaveBeenCalled();
        const links = h.mount('headerLinks'), jump = h.mount('jump');
        expect(h.unavailable).not.toHaveBeenCalled();
        expect([links.summary.textContent, jump.summary.textContent]).toEqual([
            'Header linksChoose which links and actions appear on each collection’s titles.',
            'Jump to sectionChoose and reorder shortcuts in the Reading view menu.',
        ]);
        expect(links.details.open).toBe(false); expect(jump.details.open).toBe(false);
        expect(h.root.querySelectorAll('details')).toHaveLength(2);
        for (const row of [links, jump]) {
            expect(row.setting.settingEl.classList.contains('library-native-disclosure-row')).toBe(true);
            expect(row.setting.controlEl.classList.contains('library-native-disclosure-control')).toBe(true);
            expect(row.setting.controlEl.children.length).toBe(1);
            expect(row.definition.name).toBe(row.setting.name);
        }
        expect(links.select('Show links for').value).toBe('movie');
        expect(links.links('Letterboxd for Movies')).not.toBeNull();
        expect(links.links('Goodreads for Books')).toBeNull();
        expect(jump.select('Page type').value).toBe('movie');
        expect(jump.labels()).toEqual(titleShortcuts('movie', DEFAULT_SETTINGS.layouts.movie).map(row => row.label));
        expect(h.mock.writes).toEqual([]);
    });

    it('preserves open state, selected medium and real per-medium preference writes across native row replacement', async () => {
        const h = fixture(), first = h.mount('headerLinks');
        first.details.open = true;
        first.choose('Show links for', 'book');
        first.choose('Link style', 'icons'); await settle();
        expect(h.plugin.settings.linkIcons).toBe(true);
        expect(first.links('Wikipedia for Books')).not.toBeNull();
        expect(first.links('Letterboxd for Movies')).toBeNull();
        const gate = deferred<void>(), oldControl = first.links('Wikipedia for Books');
        h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        oldControl.click();
        expect(h.plugin.saveSettings).toHaveBeenCalledTimes(2);
        const next = h.mount('headerLinks');
        expect(first.details.isConnected).toBe(false);
        expect(first.setting.settingEl.isConnected).toBe(true); // host anchor not removed by plugin
        expect(next.details.open).toBe(true);
        expect(next.select('Show links for').value).toBe('book');
        gate.resolve(); await settle();
        expect(next.links('Wikipedia for Books').classList.contains('is-enabled')).toBe(false);
        expect(linkEnabled(h.plugin.settings, 'book', 'Wikipedia')).toBe(false);
        next.choose('Show links for', 'movie');
        expect(linkEnabled(h.plugin.settings, 'movie', 'Wikipedia')).toBe(true);
        expect(next.links('Wikipedia for Movies').classList.contains('is-enabled')).toBe(true);
        oldControl.click(); first.choose('Show links for', 'game'); first.cleanup();
        expect(h.plugin.saveSettings).toHaveBeenCalledTimes(2);
        expect(next.select('Show links for').value).toBe('movie');
        expect(h.root.querySelectorAll('details[data-library-disclosure=links]')).toHaveLength(1);
        h.owner.hide();
        expect(next.details.isConnected).toBe(false);
        h.reindex();
        const reopened = h.mount('headerLinks');
        expect(reopened.details.open).toBe(true);
        expect(reopened.select('Show links for').value).toBe('movie');
        expect(h.mock.writes).toEqual([]);
    });

    it('keeps native reverse Tab within the genuine open summary, not an empty duplicate header', () => {
        const h = fixture(), l = h.mount('headerLinks'), j = h.mount('jump');
        l.details.open = true; j.details.open = true;
        for (const [row, field] of [[l, l.select('Link style')], [j, j.select('Page type')]] as const) {
            field.focus();
            expect(document.activeElement).toBe(field);
            expect(shiftTab(field)).toBe(false);
            expect(document.activeElement).toBe(row.summary);
            row.details.open = false;
            expect(shiftTab(field)).toBe(true);
        }
    });

    it('uses actual shortcut reorder and toggle persistence; preserves other kinds and hidden block slots', async () => {
        const h = fixture();
        h.plugin.settings.layouts.movie = [{id:'hero',on:true},{id:'notes',on:true},{id:'plex',on:true},{id:'details',on:true},{id:'review',on:true}];
        const j = h.mount('jump');
        j.details.open = true;
        const notes = j.button('Notes','down');
        notes.focus();
        notes.click(); await settle();
        expect(j.labels()).toEqual(['Details','Notes','Review']);
        expect(h.plugin.settings.layouts.movie.map(block => block.id)).toEqual(['hero','details','plex','notes','review']);
        expect(document.activeElement).toBe(j.button('Notes','down'));
        j.button('Notes','toggle').click(); await settle();
        expect(h.plugin.settings.layouts.movie.find(block => block.id === 'notes')?.on).toBe(false);
        j.choose('Page type','game');
        expect(j.select('Page type').value).toBe('game');
        expect(j.labels()).toEqual(titleShortcuts('game', DEFAULT_SETTINGS.layouts.game).map(row => row.label));
        expect(h.plugin.saveSettings).toHaveBeenCalledTimes(2);
        const next = h.mount('jump');
        expect(j.details.isConnected).toBe(false);
        expect(next.details.open).toBe(true);
        expect(next.select('Page type').value).toBe('game');
        expect(h.mock.writes).toEqual([]);
    });

    it('keeps an accepted reset across a replacement generation and reconciles only the current view after confirmation', async () => {
        const h = fixture();
        h.plugin.settings.layouts.movie = [{id:'notes',on:false},{id:'details',on:true},{id:'review',on:true}];
        const gate = deferred<void>();
        h.plugin.saveSettings.mockImplementationOnce(async () => {
            const request = SettingsEdit.take(h.plugin.settings)!;
            await gate.promise;
            request.confirm(h.plugin.settings); // same confirmation ownership as storage queue
        });
        const first = h.mount('jump'); first.details.open = true;
        const old = first.button('Details','toggle');
        first.reset!.click();
        expect(h.panel.shouldDeferNativeUpdate()).toBe(true);
        expect(first.labels()).toEqual(['Notes','Details','Review']);
        // Simulate an externally initiated host rebuild not subject to our eventual update guard.
        h.reindex();
        const replacement = h.mount('jump');
        expect(replacement.details.open).toBe(true);
        expect(replacement.labels()).toEqual(['Notes','Details','Review']);
        h.scroller.scrollTop = 117;
        // Buttons have native focusability in this fixture; direct mock toggles do not.
        replacement.button('Details','down').focus();
        expect(document.activeElement).toBe(replacement.button('Details','down'));
        gate.resolve(); await settle();
        expect(h.panel.shouldDeferNativeUpdate()).toBe(false);
        expect(replacement.labels()).toEqual(titleShortcuts('movie', DEFAULT_SETTINGS.layouts.movie).map(row => row.label));
        expect(document.activeElement).toBe(replacement.button('Details','down'));
        expect(h.scroller.scrollTop).toBe(117);
        expect(h.plugin.settings.layouts.movie.find(block => block.id === 'notes')?.on).toBe(false);
        old.click(); first.cleanup();
        expect(h.plugin.saveSettings).toHaveBeenCalledOnce();
        expect(h.root.querySelectorAll('details[data-library-disclosure=jump]')).toHaveLength(1);
        expect(h.mock.writes).toEqual([]);
    });

    it('uses normal readback on a rejected retired native layout edit, leaves the replacement at confirmed state', async () => {
        const h = fixture(), first = h.mount('jump');
        first.details.open = true;
        const gate = deferred<void>(); h.plugin.saveSettings.mockReturnValueOnce(gate.promise.then(() => {throw Error('Fixture storage rejection');}));
        const old = first.button('Details','toggle');
        old.click();
        expect(h.panel.shouldDeferNativeUpdate()).toBe(true);
        const next = h.mount('jump'); // same definition cycle, host row replacement
        expect(next.button('Details','toggle').classList.contains('is-enabled')).toBe(true);
        gate.resolve(); await settle();
        expect(h.plugin.onExternalSettingsChange).toHaveBeenCalledOnce();
        expect(h.panel.shouldDeferNativeUpdate()).toBe(false);
        expect(next.button('Details','toggle').classList.contains('is-enabled')).toBe(true);
        expect(h.plugin.settings.layouts.movie.find(block => block.id === 'details')?.on).toBe(true);
        old.click(); first.cleanup(); await settle();
        expect(h.plugin.saveSettings).toHaveBeenCalledOnce();
        expect(h.mock.writes).toEqual([]);
    });

    it('keeps a drag and pending reorder out of a simulated native refresh and releases the guard on settle', async () => {
        const h = fixture(), j = h.mount('jump');
        j.details.open = true;
        const prior = j.labels();
        const gate = deferred<void>(); h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
        const [from,to] = j.items();
        from.dispatchEvent(new Event('dragstart'));
        expect(h.panel.shouldDeferNativeUpdate()).toBe(true);
        to.dispatchEvent(new Event('dragover', {cancelable:true}));
        to.dispatchEvent(new Event('drop', {cancelable:true}));
        from.dispatchEvent(new Event('dragend'));
        expect(h.panel.shouldDeferNativeUpdate()).toBe(true);
        expect(h.plugin.saveSettings).toHaveBeenCalledOnce();
        gate.resolve(); await settle();
        expect(h.panel.shouldDeferNativeUpdate()).toBe(false);
        expect(j.labels().slice(0,2)).toEqual([prior[1],prior[0]]);
        expect(h.mock.writes).toEqual([]);
    });
});
