import {Setting, SettingGroup, type App, type SettingDefinitionItem, type SettingDefinitionRender} from 'obsidian';
import type LibraryPlugin from '../src/main';
import {SettingsPanel} from '../src/settings-tab';
import {nativeSettingsDefinitions} from '../src/native-settings-definitions';
import {NativeSettingsRowOwner} from '../src/native-settings-row-owner';
import {SETTINGS_SECTIONS, SETTINGS_GROUP_HEADINGS as headings, type SettingsRowId} from '../src/settings-catalog';
import {resourceSettingVisible} from '../src/settings-resource-capability';

/** Models Obsidian's native row host for the existing behavioral suites. The
 * historical fixture method names are test selection hooks, not a shipped
 * settings renderer. Every actual control is constructed via the real
 * definition's render callback and NativeSettingsRowOwner. */
export class NativeSettingsPanelFixture extends SettingsPanel {
    private readonly owner: NativeSettingsRowOwner<SettingsPanel, SettingsRowId>;
    private definitions: SettingDefinitionItem[] = [];
    private readonly groupByList = new Map<HTMLElement, SettingGroup>();
    private inDisplay = false;
    private renderError?: unknown;

    constructor(private hostApp: App, private hostPlugin: LibraryPlugin,
        private hostTab: {containerEl: HTMLElement; nativeUpdateReady?: () => void}) {
        super(hostApp, hostPlugin, hostTab);
        this.owner = new NativeSettingsRowOwner<SettingsPanel, SettingsRowId>(
            () => this, async () => this, undefined, generation => this.retireNativeGeneration(generation));
    }

    private cycle() {
        this.owner.hide();
        this.groupByList.clear();
        this.definitions = nativeSettingsDefinitions(this.owner, {
            visible: id => resourceSettingVisible(id, this.hostApp, this.hostPlugin),
            ownsSlot: (_id, setting) => this.hostTab.containerEl.contains(setting.settingEl),
            render: (id, setting, _group, panel, current, generation) => panel.mountNativeRow(id, setting, generation, current),
            unavailable: (_id, _setting, error) => {this.renderError = error;},
        });
    }

    private withCycle(render: () => void) {
        if (!this.inDisplay) this.cycle();
        render();
    }

    private group(parent: HTMLElement, heading?: string): SettingGroup {
        const group = new SettingGroup(parent);
        if (heading) group.setHeading(heading);
        this.groupByList.set(group.listEl, group);
        return group;
    }

    private row(id: SettingsRowId, group: SettingGroup) {
        const sectionIndex = SETTINGS_SECTIONS.findIndex(section => section.kind === 'group' ? section.rows.includes(id) : section.row === id);
        const section = SETTINGS_SECTIONS[sectionIndex];
        if (!section) throw Error('Not a native fixture definition');
        const def = this.definitions[sectionIndex];
        const row = (section.kind === 'group'
            ? ('type' in def && def.type === 'group' ? def.items?.[section.rows.indexOf(id)] : undefined)
            : def) as SettingDefinitionRender | undefined;
        if (!row?.render) throw Error('Missing native fixture render');
        if (typeof row.visible === 'function' ? !row.visible() : row.visible === false) return;
        const setting = new Setting(group.listEl);
        // Keep the fixture group's inspector bookkeeping without using the
        // base mock's hardcoded Setting constructor (some suites supply a
        // richer actual Obsidian Setting mock for native controls).
        const mockGroup = group as typeof group & {settings?: Setting[]};
        mockGroup.settings?.push(setting);
        // The host supplies definition metadata before the renderer. Mock state
        // is assigned directly so earlier suites' setName spies still count
        // the real renderer calls (rather than duplicate host initialization).
        Object.assign(setting, {name: row.name, desc: row.desc ?? ''});
        this.renderError = undefined;
        row.render(setting, group);
        if (this.renderError) throw this.renderError;
    }

    private groupRows(parent: HTMLElement, heading: string) {
        const section = SETTINGS_SECTIONS.find(section => section.kind === 'group' && section.heading === heading);
        if (!section || section.kind !== 'group') throw Error('Missing native fixture group');
        const ids = section.rows.filter(id => resourceSettingVisible(id, this.hostApp, this.hostPlugin));
        if (!ids.length) return;
        const group = this.group(parent, heading);
        for (const id of ids) this.row(id, group);
    }

    private one(parent: HTMLElement, id: SettingsRowId) {
        const group = this.groupByList.get(parent) ?? this.group(parent);
        this.row(id, group);
    }

    mediaFolders(parent: HTMLElement) {this.withCycle(() => this.one(parent, 'folders'));}
    connections(parent: HTMLElement) {this.withCycle(() => this.groupRows(parent, headings.metadata));}
    noteTemplates(parent: HTMLElement) {this.withCycle(() => this.one(parent, 'templates'));}
    pagePreference(parent: HTMLElement, key: 'markdownOnlyNewNotes' | 'writeMarkdownGrade') {
        this.withCycle(() => this.one(parent, key === 'markdownOnlyNewNotes' ? 'markdownNew' : 'markdownGrade'));
    }
    behaviour(parent: HTMLElement) {this.withCycle(() => this.groupRows(parent, headings.media));}
    headerLinks(parent: HTMLElement) {this.withCycle(() => this.one(parent, 'headerLinks'));}
    layout(parent: HTMLElement) {this.withCycle(() => this.one(parent, 'jump'));}
    about(parent: HTMLElement) {this.withCycle(() => this.groupRows(parent, headings.about));}

    display() {
        if (this.shouldDeferNativeUpdate()) return;
        const root = this.hostTab.containerEl;
        const restore = this.captureNativeUpdateFocus(true);
        this.cycle();
        root.empty();
        this.inDisplay = true;
        try {
            const collections = this.group(root, headings.collections);
            this.mediaFolders(collections.listEl);
            for (const id of ['wishlist', 'sectionCommands', 'checkup'] as const) this.row(id, collections);
            this.connections(root);
            const notes = this.group(root, headings.notes);
            this.noteTemplates(notes.listEl);
            this.pagePreference(notes.listEl, 'markdownOnlyNewNotes');
            this.pagePreference(notes.listEl, 'writeMarkdownGrade');
            this.row('finishDate', notes);
            this.groupRows(root, headings.appearance);
            this.behaviour(root);
            this.headerLinks(root);
            this.layout(root);
            this.about(root);
        } finally {
            this.inDisplay = false;
            restore?.();
        }
    }

    refresh() {this.display();}
    override hide() {
        this.owner.hide();
        this.groupByList.clear();
        this.definitions = [];
        super.hide();
    }
}
