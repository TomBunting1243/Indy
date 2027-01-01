import { App, Notice, PluginSettingTab, requireApiVersion, moment as obsidianMoment, type SettingDefinitionItem } from "obsidian";
import type momentFactory from "moment";
import type LibraryPlugin from "./main";
import type {MediaFolderSelection} from "./media-folders";
import {chunkNow, loadChunk} from "./module-loader";
import {nativeSettingsDefinitions} from "./native-settings-definitions";
import {NativeSettingsRowOwner} from "./native-settings-row-owner";
import {type SettingsRowId} from "./settings-catalog";
import {resourceSettingVisible} from "./settings-resource-capability";
type SettingsChunk = typeof import("./chunks/settings-tab");

const moment = obsidianMoment as unknown as typeof momentFactory;

/* ------------------------------------------------------------ model */

export {BLOCKS, DEFAULT_LAYOUTS, KIND_LABELS, type Block, type PageKind} from './settings-layout-model';
import {DEFAULT_LAYOUTS, type Block, type PageKind} from './settings-layout-model';

export interface LibrarySettings {
    documentTemplates?: import("./document-defaults").DocumentDefaults;
    mediaFolders?: MediaFolderSelection;
    layouts: Record<PageKind, Block[]>;
    cacheMinutes: { metadata: number; plex: number };
    checkTvEpisodes?: boolean;
    renderBlocks: boolean;
    plainMarkdown: boolean;
    markdownOnlyNewNotes: boolean;
    downloadNewPosters: boolean;
    writeMarkdownGrade: boolean;
    wishlistEnabled: boolean;
    collectionSectionCommands: boolean;
    defaultFinishDate: import("./finish-date-default").FinishDateDefault;
    /** Only the opt-out needs a stored value. */
    showMediaTitles?: false;
    linkIcons?: true;
    headerLinks?: Record<string, boolean>;
    liveDecorations: { desktop: boolean; mobile: boolean };
    hoverCards: boolean;
    /** G8: draw the page header on real Library media notes (needs a registered production bridge). */
    productionHeader: boolean;
    /** Retained for readers that use the explicit-choice marker. */
    productionHeaderChosen?: boolean;


    hidden: Record<string, string[]>;
    /** The catch-up sheets' answers that aren't the note's to hold ("no ending", "date unknown"), by note path. Synced plugin
     *  data, so the queues follow him to the phone and no note carries a queue's bookkeeping. */
    sorted: Record<string, string[]>;
    moreLikeHidden: Record<string, string[]>;
    /** Confirmed Wikipedia article (or none), by note path. Article text remains device-local. */
    titleWikipedia: Record<string, string[]>;
    schemaVersion: 1;
}
export const DEFAULT_SETTINGS: LibrarySettings = {
    layouts: DEFAULT_LAYOUTS,
    cacheMinutes: { metadata: 1440, plex: 2 },
    checkTvEpisodes: false,
    renderBlocks: true,
    plainMarkdown: false,
    markdownOnlyNewNotes: false,
    downloadNewPosters: false,
    writeMarkdownGrade: true,
    wishlistEnabled: false,
    collectionSectionCommands: false,
    defaultFinishDate: "today",
    liveDecorations: { desktop: true, mobile: false },
    hoverCards: true,
    productionHeader: true,
    hidden: {},
    sorted: {},
    moreLikeHidden: {},
    titleWikipedia: {},
    schemaVersion: 1
};

export {METADATA_CREDENTIALS} from './settings-metadata-model';

/* ------------------------------------------------------------ tab */

export class LibrarySettingTab extends PluginSettingTab {
    private panel: import("./settings-tab").SettingsPanel | null = null;
    private showing = false;
    private deferredNativeUpdate = false;
    private replayQueued = false;
    private updatingNative = false;
    private preserveNativeScroll = false;
    private readonly nativeOwner = new NativeSettingsRowOwner<SettingsChunk, SettingsRowId>(
        () => chunkNow<SettingsChunk>("settings-tab"),
        () => loadChunk<SettingsChunk>("settings-tab"),
        undefined, generation => this.panel?.retireNativeGeneration(generation),
    );

    constructor(app: App, private plugin: LibraryPlugin) {
        super(app, plugin);
    }

    getSettingDefinitions(): SettingDefinitionItem[] {
        if (this.plugin.disposed) return [];
        // Obsidian calls this during indexing as well as actual display. No
        // settings chunk, key/store reads, panel or generation retirement here.
        return nativeSettingsDefinitions(this.nativeOwner, {
            visible: id => resourceSettingVisible(id, this.app, this.plugin),
            ownsSlot: (_id, setting) => !this.plugin.disposed
                && setting.settingEl.ownerDocument === this.containerEl.ownerDocument && this.containerEl.contains(setting.settingEl),
            render: (id, setting, _group, chunk, current, generation) => {
                this.showing = true;
                const panel = this.panel ??= new chunk.SettingsPanel(this.app, this.plugin, this);
                return panel.mountNativeRow(id, setting, generation, current);
            },
            unavailable: (_id, setting) => {
                this.showing = true;
                setting.setDesc(this.loadError());
            },
        });
    }

    private loadError(): string {
        return typeof DecompressionStream !== "function"
            ? "This version of Obsidian can’t load Indy settings. Update Obsidian and try again."
            : "Indy settings couldn’t load. Close and reopen Settings to try again.";
    }

    update(): void {
        if (this.plugin.disposed || this.updatingNative) return;
        if (this.panel?.shouldDeferNativeUpdate()) {
            this.deferredNativeUpdate = true;
            return;
        }
        this.deferredNativeUpdate = false;
        const restoreFocus = this.panel?.captureNativeUpdateFocus(this.preserveNativeScroll);
        this.preserveNativeScroll = false;
        this.updatingNative = true;
        try { if (requireApiVersion("1.13.0")) { super.update(); restoreFocus?.(); } }
        catch { if (this.showing) new Notice(this.loadError()); }
        finally { this.updatingNative = false; }
    }

    // Called when an owned gesture, save or retirement may have released the
    // guard. Coalesce native update requests; never replace controls mid-event.
    nativeUpdateReady(): void {
        if (!this.deferredNativeUpdate || this.replayQueued || !this.showing || this.plugin.disposed) return;
        this.replayQueued = true;
        queueMicrotask(() => {
            this.replayQueued = false;
            if (!this.deferredNativeUpdate || !this.showing || this.plugin.disposed || this.panel?.shouldDeferNativeUpdate()) return;
            this.update();
        });
    }

    refresh() {
        if (!this.showing) return;
        this.preserveNativeScroll = true;
        this.update();
    }

    hide() {
        this.showing = false;
        this.deferredNativeUpdate = false;
        this.preserveNativeScroll = false;
        if (this.plugin.disposed) this.nativeOwner.dispose();
        else this.nativeOwner.hide();
        this.panel?.hide();
    }


}

export function buildLine(version: string, installedAt?: string, build?: string): string {
    const when = installedAt ? moment(installedAt) : null;
    const line = build ? `${version} · build ${build.slice(0, 8)}` : version;
    return when?.isValid() ? `${line} · installed ${when.format(when.year() === moment().year() ? "D MMM, HH:mm" : "D MMM YYYY, HH:mm")}` : line;
}
