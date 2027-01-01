import type {Setting, SettingDefinitionItem, SettingDefinitionRender, SettingGroup} from 'obsidian';
import {SETTINGS_SECTIONS, type SettingsRowId, settingsRow} from './settings-catalog';
import type {NativeSettingsRowOwner, SettingsRenderGeneration} from './native-settings-row-owner';

interface NativeSettingsPresenter<Chunk> {
    /** Must only inspect cheap in-memory capability state, even when indexed. */
    visible?: (id: SettingsRowId) => boolean;
    ownsSlot(id: SettingsRowId, setting: Setting, group: SettingGroup): boolean;
    render(id: SettingsRowId, setting: Setting, group: SettingGroup, chunk: Chunk,
        current: () => boolean, generation: SettingsRenderGeneration): void | (() => void);
    unavailable(id: SettingsRowId, setting: Setting, error: unknown): void;
}

/** Public 1.13.0 definition shape. Indexing creates only descriptors;
 * actual host render callbacks own the lazy presenter lifecycle. */
export function nativeSettingsDefinitions<Chunk>(owner: NativeSettingsRowOwner<Chunk, SettingsRowId>,
    presenter: NativeSettingsPresenter<Chunk>): SettingDefinitionItem[] {
    const cycle = owner.definitionCycle();
    const row = (id: SettingsRowId): SettingDefinitionRender => {
        const metadata = settingsRow(id);
        return {
            name: metadata.name,
            ...(metadata.desc !== undefined ? {desc: metadata.desc} : {}),
            ...(metadata.aliases ? {aliases: [...metadata.aliases]} : {}),
            ...(presenter.visible ? {visible: () => presenter.visible?.(id) ?? true} : {}),
            render: (setting, group) => owner.mount(cycle, id, {
                ownsSlot: () => presenter.ownsSlot(id, setting, group),
                render: (chunk, current, generation) => presenter.render(id, setting, group, chunk, current, generation),
                unavailable: error => presenter.unavailable(id, setting, error),
            }),
        };
    };
    return SETTINGS_SECTIONS.map(section => section.kind === 'group'
        ? {type: 'group', heading: section.heading, items: section.rows.map(row)}
        : row(section.row));
}
