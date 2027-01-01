
import {type App, DropdownComponent, Notice, Platform, Setting, SettingGroup, ToggleComponent, type ValueComponent, requireApiVersion, setIcon} from "obsidian";
import type {AutoHeader} from "./auto-header";
declare const LIBRARY_BUILD: string;
import type LibraryPlugin from "./main";
import {openMediaFolderEntry} from "./media-folder-entry";
import {DEFAULT_LAYOUTS, KIND_LABELS, buildLine, type Block, type LibrarySettings, type PageKind} from "./settings";
import {button} from "./kit/button";
import {SETTINGS_ROWS as rows, RESET_SECTION_ORDER_LABEL, type SettingsRowId} from "./settings-catalog";
import type {SettingsRenderGeneration} from "./native-settings-row-owner";
import {captureMetadataServices, mountKeylessService, mountMetadataCredential, mountMetadataStorage, type MetadataMountSnapshot} from "./metadata-services";
import type {MetadataCredentialId} from "./settings-metadata-model";
import {SettingsEdit} from "./settings-edit";
import {refreshWishlist} from "./wishlist";
import {TITLE_KINDS, titleShortcuts} from "./title-section-jump";
import {mountMotionRow} from "./motion-setting";
import {mountFolioAppearanceRow} from "./folio-appearance-setting";
import {HEADER_LINKS, linkEnabled, setLinkEnabled, type LinkMedium} from "./header-links";

const linksHint = rows.headerLinks.desc;
const wishlistLabel = rows.wishlist.name;
const sectionCommandsLabel = rows.sectionCommands.name;

// Keep the native slider alive from primary press through preview and commit.
// A scroll can also cancel the pointer but still deliver a change after touchend.
function guardCacheSlider(input: HTMLInputElement, control: HTMLElement, setPreview: (hours: number) => void, signal: AbortSignal,
    ready: () => void) {
    const win = input.ownerDocument.defaultView;
    const options = {signal, passive: true};
    let pointer: number | undefined;
    let gesture: {touch?: number; start: number; confirmed?: number; abandoned?: number} | undefined;
    // An input event previews a value. Only change submits it, sometimes
    // after a microtask checkpoint in pointerup capture. Retiring a row
    // there can invalidate its onChange even before the DOM is detached.
    let previewing = false;
    let timer: number | undefined;
    let restoring = false;
    const restore = (hours: number) => {
        // Native setValue refreshes the formatted label and can synchronously
        // call onChange. That notification must not consume the trailing change.
        restoring = true;
        try { setPreview(hours); }
        finally { restoring = false; }
    };
    const clear = () => {
        gesture = undefined;
        win?.clearTimeout(timer);
        ready();
    };
    const expire = () => {
        win?.clearTimeout(timer);
        timer = win?.setTimeout(clear, 120);
    };
    const release = () => {
        // A drag back to its starting point can end without a change event.
        if (previewing && gesture && input.valueAsNumber === gesture.start) {
            previewing = false;
            if (gesture.confirmed !== undefined && gesture.confirmed !== gesture.start) restore(gesture.confirmed);
        }
        clear();
    };
    const cancel = () => {
        if (!gesture || gesture.abandoned !== undefined) return;
        const current = gesture;
        current.abandoned = input.valueAsNumber;
        previewing = false;
        restore(current.confirmed ?? current.start);
        if (gesture === current && current.touch === undefined) expire();
    };
    signal.addEventListener("abort", clear, {once: true});
    // Capture before a host that delivers instant changes from its input handler.
    const capture = {...options, capture: true};
    input.addEventListener("input", () => { if (!restoring) previewing = true; }, capture);
    input.addEventListener("keydown", () => { if (pointer === undefined) clear(); }, options);
    input.addEventListener("pointerdown", event => {
        if (!event.isPrimary) return;
        clear();
        pointer = event.pointerId;
        gesture = {start: input.valueAsNumber};
    }, options);
    const finishPointer = (event: PointerEvent) => {
        if (event.pointerId !== pointer) return;
        pointer = undefined;
        if (event.type === "pointercancel") { cancel(); ready(); }
        else release();
    };
    input.ownerDocument.addEventListener("pointerup", finishPointer, capture);
    input.ownerDocument.addEventListener("pointercancel", finishPointer, capture);
    input.addEventListener("touchstart", event => {
        if (gesture) gesture.touch ??= event.changedTouches[0]?.identifier;
    }, options);
    const finish = (event: TouchEvent) => {
        if (!gesture || !Array.from(event.changedTouches).some(touch => touch.identifier === gesture?.touch)) return;
        const current = gesture;
        if (event.type === "touchcancel") cancel();
        if (gesture !== current) return;
        if (gesture.abandoned !== undefined) expire();
        else release();
    };
    input.addEventListener("touchcancel", finish, options);
    input.addEventListener("touchend", finish, options);
    const discard = (value: number) => {
        if (restoring || signal.aborted || !control.contains(input)) return true;
        previewing = false;
        if (gesture?.abandoned === undefined) return false;
        const {start, abandoned, confirmed = start} = gesture;
        clear();
        if (value !== start && value !== abandoned && value !== confirmed) return false;
        if (input.valueAsNumber !== confirmed) restore(confirmed);
        return true;
    };
    return {
        discard,
        active: () => pointer !== undefined || previewing || gesture?.abandoned !== undefined,
        blur(confirmed: number) {
            pointer = undefined;
            if (gesture) {
                if (gesture.abandoned === undefined && !previewing && input.valueAsNumber === gesture.start) {
                    clear();
                    return;
                }
                cancel();
                if (gesture?.abandoned !== undefined) expire();
            } else if (previewing) {
                previewing = false;
                restore(confirmed);
                clear();
            }
        },
        deferRestore(model: LibrarySettings) {
            // A prior save may settle during this drag or while its cancelled
            // change is still pending. Rebase cancellation without moving the thumb.
            if (gesture) gesture.confirmed = model.cacheMinutes.metadata / 60;
            return previewing;
        },
    };
}

export const SIMPLE_SETTINGS_ROWS = [
    'folders', 'wishlist', 'sectionCommands', 'checkup', 'templates', 'markdownNew', 'markdownGrade',
    'finishDate', 'plainView', 'automaticHeaders', 'showTitles', 'renderBlocks', 'version', 'credits',
] as const satisfies readonly SettingsRowId[];
export type SimpleSettingsRowId = typeof SIMPLE_SETTINGS_ROWS[number];
export function isSimpleSettingsRow(id: SettingsRowId): id is SimpleSettingsRowId {
    return SIMPLE_SETTINGS_ROWS.some(row => row === id);
}
export const RESOURCE_SETTINGS_ROWS = [
    'keyStorage', 'credential:jack-library-tmdb', 'tvAiring', 'credential:jack-library-igdb-client-id',
    'credential:jack-library-igdb-client-secret', 'credential:jack-library-google-books', 'openLibrary',
    'wikipedia', 'posters', 'metadataCache', 'appearance', 'motion',
] as const satisfies readonly SettingsRowId[];
export type ResourceSettingsRowId = typeof RESOURCE_SETTINGS_ROWS[number];
export function isResourceSettingsRow(id: SettingsRowId): id is ResourceSettingsRowId {
    return RESOURCE_SETTINGS_ROWS.some(row => row === id);
}
export type CompoundSettingsRowId = 'headerLinks' | 'jump';
export function isCompoundSettingsRow(id: SettingsRowId): id is CompoundSettingsRowId {
    return id === 'headerLinks' || id === 'jump';
}
type RowOwner = () => boolean;
type Cleanup = () => void;
type MountedSetting = {setting: Setting; owned?: RowOwner};

export class SettingsPanel {
    private kind: PageKind = "movie";
    private linkMedium: LinkMedium = "movie";
    private folderSetup?: {dispose?: () => void};
    private folderButton?: HTMLButtonElement;
    private headerChange = 0;
    private readonly disclosures = new Map<"links" | "jump", HTMLDetailsElement>();
    private readonly disclosureOpen = new Map<"links" | "jump", boolean>();
    private nativeLayoutPending = 0;
    private nativeLayoutNeedsRefresh = false;
    private nativeLayoutView?: {current: RowOwner; dragging: () => boolean; reconcile: () => void};
    private plainRow?: MountedSetting;
    private titleRow?: MountedSetting;
    private headerRow?: {el: HTMLElement; toggle: ToggleComponent; owned?: RowOwner};
    private nativeGeneration?: SettingsRenderGeneration;
    private nativeMetadataSnapshot?: MetadataMountSnapshot;
    private restoringHeader?: ToggleComponent;
    private pageChanges = new Map<string, {restoreReopened?: () => void}>();
    private displayGeneration = 0;
    private releaseAppearance?: () => void;
    private documentEditor?: import("./document-editor").DocumentEditor;
    private templateControls?: AbortController;
    private cacheTouch?: AbortController;
    private keepCacheControl?: () => boolean;

    constructor(private readonly app: App, private plugin: LibraryPlugin & {autoHeader?: Pick<AutoHeader, 'schedule'>}, private readonly tab: {containerEl: HTMLElement; nativeUpdateReady?: () => void}) {}
    private get containerEl(): HTMLElement {return this.tab.containerEl;}

    private disclosure(parent: HTMLElement, id: "links" | "jump", title: string, hint: string) {
        const details = parent.createEl("details", {cls: "library-settings-disclosure", attr: {"data-library-disclosure": id}});
        details.open = this.disclosures.get(id)?.open ?? this.disclosureOpen.get(id) ?? false;
        this.disclosures.set(id, details);
        const summary = details.createEl("summary", {attr: {"data-library-summary": id}});
        summary.createSpan({cls: "library-disclosure-title", text: title});
        summary.createSpan({cls: "library-disclosure-hint", text: hint});
        return {details, group: new SettingGroup(details)};
    }

    // Obsidian can park reverse focus on the first setting's non-tabbable wrapper.
    // Leave movement out of either summary to the browser.
    private bindDisclosureFocus(details: HTMLDetailsElement, owned?: RowOwner): Cleanup {
        const summary = details.querySelector<HTMLElement>(":scope > summary");
        const first = details.querySelector<HTMLSelectElement>("select:not(.is-measuring, [hidden], [aria-hidden=true])");
        if (!summary || !first) return () => {};
        const keydown = (event: KeyboardEvent) => {
            if (event.key !== "Tab" || !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented
                || owned?.() === false || !details.open || first.ownerDocument.activeElement !== first) return;
            summary.focus();
            if (first.ownerDocument.activeElement !== summary) return;
            event.preventDefault();
            event.stopPropagation();
        };
        first.addEventListener("keydown", keydown, {capture: true});
        return () => first.removeEventListener("keydown", keydown, {capture: true});
    }

    hide() {
        this.retireMountedRows();
        this.closeMediaFolders();
    }

    private retireMountedRows() {
        this.keepCacheControl = undefined;
        this.cacheTouch?.abort();
        this.cacheTouch = undefined;
        this.templateControls?.abort();
        this.clearHeaderWarning();
        this.headerRow = undefined;
        this.plainRow = undefined;
        this.titleRow = undefined;
        this.nativeGeneration = undefined;
        this.nativeMetadataSnapshot = undefined;
        this.nativeLayoutView = undefined;
        this.displayGeneration++;
        this.releaseAppearance?.();
        this.releaseAppearance = undefined;
        this.nativeUpdateReady();
    }

    private nativeUpdateReady(): void {
        this.tab.nativeUpdateReady?.();
    }

    private closeMediaFolders() {
        const setup = this.folderSetup;
        this.folderSetup = undefined;
        setup?.dispose?.();
    }

    // A settings readback can rebuild an already reopened panel. Capture the
    // user's current control immediately before replacement, never at save time.
    private preserveLayoutFocus() {
        const parent = this.containerEl, doc = parent.ownerDocument, active = doc.activeElement;
        const key = active?.getAttribute("data-library-layout-focus");
        if (!key || !active || !parent.contains(active) || !parent.isConnected || !doc.hasFocus()) return;
        const kind = this.kind, scroller = parent.closest<HTMLElement>(".vertical-tab-content") ?? parent;
        const top = scroller.scrollTop;
        return () => {
            if (this.plugin.disposed || this.kind !== kind || this.containerEl !== parent || !parent.isConnected
                || parent.ownerDocument !== doc || active.isConnected || doc.activeElement !== doc.body) return;
            const target = [...parent.querySelectorAll<HTMLElement>("[data-library-layout-focus]")]
                .find(el => el.dataset.libraryLayoutFocus === key && !el.matches(".is-measuring") && !el.closest('[hidden],[inert],[aria-hidden="true"]'));
            if (!target || target.closest("details:not([open])")) return;
            scroller.scrollTop = top;
            target.focus({preventScroll: true});
        };
    }

    /** Best effort restoration after a hot native update. Never move focus
     * from the host's Settings search, another window, or a live replacement. */
    captureNativeUpdateFocus(preserveScroll = false): Cleanup | undefined {
        const parent = this.containerEl, doc = parent.ownerDocument, active = doc.activeElement;
        if (!parent.isConnected) return;
        const scroller = parent.closest<HTMLElement>(".vertical-tab-content") ?? parent;
        const top = scroller.scrollTop;
        const restoreScroll = () => {
            if (preserveScroll && !this.plugin.disposed && parent === this.containerEl && parent.isConnected) scroller.scrollTop = top;
        };
        if (!active || !parent.contains(active) || !doc.hasFocus()) return restoreScroll;
        const restoreLayout = this.preserveLayoutFocus();
        if (restoreLayout) return () => { restoreScroll(); restoreLayout(); };
        const attr = ["data-library-summary", "data-library-action", "data-fd-control", "aria-label"]
            .find(key => active.hasAttribute(key));
        const key = attr && active.getAttribute(attr);
        if (!attr || !key) return restoreScroll;
        return () => {
            restoreScroll();
            if (this.plugin.disposed || parent !== this.containerEl || !parent.isConnected || parent.ownerDocument !== doc
                || active.isConnected || doc.activeElement !== doc.body) return;
            const target = [...parent.querySelectorAll<HTMLElement>(`[${attr}]`)].find(el => el.getAttribute(attr) === key
                && !el.matches(".is-measuring") && !el.closest('[hidden],[inert],[aria-hidden="true"]')
                && (!el.closest("details:not([open])") || el.matches("summary")));
            if (!target) return;
            scroller.scrollTop = top;
            target.focus({preventScroll: true});
        };
    }

    /** Exactly one real renderer per indexed definition. The module itself
     * stays lazy: only an actual native render asks for this dispatcher. */
    mountNativeRow(id: SettingsRowId, setting: Setting, generation: SettingsRenderGeneration,
        current: RowOwner): Cleanup {
        if (isSimpleSettingsRow(id)) return this.mountNativeSimpleRow(id, setting, generation, current);
        if (isResourceSettingsRow(id)) return this.mountNativeResourceRow(id, setting, generation, current);
        if (isCompoundSettingsRow(id)) return this.mountNativeCompoundRow(id, setting, generation, current);
        throw new Error('Unexpected native Settings row');
    }

    /** Native Settings owns each Setting and the outer container;
     * neither simple renderer creates a nested Setting or clears the host. */
    mountNativeSimpleRow(id: SimpleSettingsRowId, setting: Setting, generation: SettingsRenderGeneration,
        current: RowOwner): Cleanup {
        return this.mountNativeOwnedRow(setting, generation, current, owned => this.mountSimpleRow(id, setting, owned));
    }

    /** Real resource rows share credential mounts with guided setup. */
    mountNativeResourceRow(id: ResourceSettingsRowId, setting: Setting, generation: SettingsRenderGeneration,
        current: RowOwner): Cleanup {
        return this.mountNativeOwnedRow(setting, generation, current, owned => this.mountResourceRow(id, setting, owned));
    }

    /** A native render definition owns the entire genuine
     * disclosure. The native API provides aliases, not a matched-query callback. */
    mountNativeCompoundRow(id: CompoundSettingsRowId, setting: Setting, generation: SettingsRenderGeneration,
        current: RowOwner): Cleanup {
        return this.mountNativeOwnedRow(setting, generation, current, owned => {
            // Keep the native anchor row and its indexed metadata. The existing
            // details summary is the visible name/description, not a duplicate.
            setting.settingEl.addClass("library-native-disclosure-row");
            setting.infoEl?.addClass("library-native-disclosure-info");
            setting.controlEl.addClass("library-native-disclosure-control");
            const release = id === 'headerLinks' ? this.mountHeaderLinksDisclosure(setting.controlEl, owned)
                : this.mountLayoutDisclosure(setting.controlEl, owned);
            return () => {
                release?.();
                setting.settingEl.removeClass("library-native-disclosure-row");
                setting.infoEl?.removeClass("library-native-disclosure-info");
                setting.controlEl.removeClass("library-native-disclosure-control");
            };
        });
    }

    // The native host update path consults this before replacing
    // controls; an indexing-only pass is harmless and should never retire rows.
    shouldDeferNativeUpdate(): boolean {
        return this.nativeGeneration !== undefined && ((this.keepCacheControl?.() ?? false)
            || this.nativeLayoutPending > 0 || (this.nativeLayoutView?.current() && this.nativeLayoutView.dragging()) === true);
    }

    private releaseDisclosure(id: "links" | "jump", details: HTMLDetailsElement, releaseFocus: Cleanup) {
        releaseFocus();
        if (this.disclosures.get(id) === details) {
            this.disclosureOpen.set(id, details.open);
            this.disclosures.delete(id);
        }
        details.remove(); // only the plugin-owned child, never the native Setting
    }

    private beginNativeLayoutChange(owned?: RowOwner): Cleanup {
        if (!owned) return () => {};
        this.nativeLayoutPending++;
        return () => {
            if (!owned()) this.nativeLayoutNeedsRefresh = true;
            this.nativeLayoutPending--;
            this.reconcileNativeLayout();
            this.nativeUpdateReady();
        };
    }

    private reconcileNativeLayout() {
        const view = this.nativeLayoutView;
        if (!this.nativeLayoutNeedsRefresh || this.nativeLayoutPending || !view?.current() || view.dragging()) return;
        this.nativeLayoutNeedsRefresh = false;
        view.reconcile();
    }

    private mountNativeOwnedRow(setting: Setting, generation: SettingsRenderGeneration, current: RowOwner,
        render: (owned: RowOwner) => Cleanup | void): Cleanup {
        if (!current() || this.plugin.disposed) return () => {};
        if (this.nativeGeneration !== generation) {
            if (this.nativeGeneration !== undefined) this.retireMountedRows();
            this.nativeGeneration = generation;
            this.displayGeneration++;
            this.containerEl.addClass("folio-settings");
        }
        const root = this.containerEl, display = this.displayGeneration;
        // Shared appearance CSS belongs to the mounted host generation, not a
        // particular row, because native settings may render rows out of order.
        this.releaseAppearance ??= this.plugin.folioAppearance?.bind(root);
        let released = false;
        const owned = () => !released && current() && !this.plugin.disposed
            && this.nativeGeneration === generation && display === this.displayGeneration
            && root === this.containerEl && setting.settingEl.isConnected && root.contains(setting.settingEl);
        let cleanup: Cleanup | void;
        try { cleanup = render(owned); }
        catch (error) { released = true; throw error; }
        return () => {
            if (released) return;
            released = true;
            cleanup?.();
        };
    }

    retireNativeGeneration(generation: SettingsRenderGeneration): void {
        if (this.nativeGeneration === generation) this.retireMountedRows();
    }

    private mountSimpleRow(id: SimpleSettingsRowId, setting: Setting, owned: RowOwner): Cleanup | void {
        switch (id) {
            case 'folders': return this.mountMediaFolders(setting, owned);
            case 'wishlist': return this.mountWishlist(setting, owned);
            case 'sectionCommands': return this.mountSectionCommands(setting, owned);
            case 'checkup': return this.mountCheckup(setting, owned);
            case 'templates': return this.mountNoteTemplates(setting, owned);
            case 'markdownNew': return this.mountPagePreference(setting, 'markdownOnlyNewNotes', rows.markdownNew.name, rows.markdownNew.desc, owned);
            case 'markdownGrade': return this.mountPagePreference(setting, 'writeMarkdownGrade', rows.markdownGrade.name, rows.markdownGrade.desc, owned);
            case 'finishDate': return this.mountFinishDate(setting, owned);
            case 'plainView': return this.mountPlainView(setting, owned);
            case 'automaticHeaders': return this.mountHeader(setting, owned);
            case 'showTitles': return this.mountShowTitles(setting, owned);
            case 'renderBlocks': return this.mountRenderBlocks(setting, owned);
            case 'version': return this.mountVersion(setting, owned);
            case 'credits': return this.mountCredits(setting);
        }
    }

    private mountWishlist(setting: Setting, owned?: RowOwner): void {
        setting.setName(wishlistLabel).setDesc(rows.wishlist.desc);
        setting.addToggle(toggle => {
            toggle.toggleEl?.setAttribute("aria-label", wishlistLabel);
            this.pageControl(setting, "wishlistEnabled", toggle, model => model.wishlistEnabled,
                (model, value) => { model.wishlistEnabled = value; }, undefined, owned);
        });
    }

    private mountSectionCommands(setting: Setting, owned?: RowOwner): void {
        setting.setName(sectionCommandsLabel).setDesc(rows.sectionCommands.desc);
        setting.addToggle(toggle => {
            toggle.toggleEl?.setAttribute("aria-label", sectionCommandsLabel);
            this.pageControl(setting, "collectionSectionCommands", toggle, model => model.collectionSectionCommands,
                (model, value) => { model.collectionSectionCommands = value; }, undefined, owned);
        });
    }

    private mountCheckup(setting: Setting, owned?: RowOwner): void {
        setting.setName(rows.checkup.name).setDesc(rows.checkup.desc).addButton(button => {
            button.buttonEl?.setAttribute("data-library-action", "open-checkup");
            button.setButtonText("Open").onClick(() => {
                if (owned?.() !== false && !this.plugin.disposed) void this.plugin.openCheckup();
            });
        });
    }

    private mountFinishDate(setting: Setting, owned?: RowOwner): void {
        setting.setName(rows.finishDate.name).setDesc(rows.finishDate.desc);
        setting.addDropdown(dropdown => {
            dropdown.addOption("today", "Today").addOption("release", "Release date");
            dropdown.selectEl?.setAttribute("aria-label", rows.finishDate.name);
            this.pageControl(setting, "defaultFinishDate", dropdown, model => model.defaultFinishDate,
                (model, value) => { model.defaultFinishDate = value === "release" ? "release" : "today"; }, undefined, owned);
        });
    }

    private mountPagePreference(setting: Setting, key: "plainMarkdown" | "markdownOnlyNewNotes" | "writeMarkdownGrade" | "showMediaTitles",
        name: string, desc: string, owned?: RowOwner): void {
        setting.setName(name).setDesc(desc).addToggle(toggle => {
            toggle.toggleEl?.setAttribute("aria-label", name);
            this.pageControl(setting, key, toggle,
                model => key === "showMediaTitles" ? model.showMediaTitles !== false : model[key],
                (model, value) => {
                    if (key !== "showMediaTitles") model[key] = value;
                    else if (value) delete model.showMediaTitles;
                    else model.showMediaTitles = false;
                }, undefined, owned);
        });
    }

    private mountHeaderLinksDisclosure(parent: HTMLElement, owned?: RowOwner): Cleanup | void {
        const generation = this.displayGeneration;
        const {details, group} = this.disclosure(parent, "links", rows.headerLinks.name, linksHint);
        const list = group.listEl;
        list.addClass("library-link-settings");
        const media = {movie: "Movies", tv: "TV", book: "Books", game: "Games"};
        const picker = (name: string, desc: string, choices: Record<string, string>) => {
            const row = new Setting(list).setName(name).setDesc(desc);
            const dropdown = new DropdownComponent(row.controlEl).addOptions(choices);
            dropdown.selectEl.setAttribute("aria-label", name);
            return {row, dropdown};
        };
        const style = picker(rows.linkStyle.name, rows.linkStyle.desc, {text: "Text", icons: "Icons"});
        this.pageControl(style.row, "linkIcons", style.dropdown, model => model.linkIcons ? "icons" : "text",
            (model, value) => {
                if (value === "icons") model.linkIcons = true;
                else delete model.linkIcons;
            }, undefined, owned);

        // Detach only the switches. A pending save keeps its original control and medium.
        const pages = new Map<LinkMedium, HTMLElement[]>();
        const show = (medium: LinkMedium) => {
            pages.get(this.linkMedium)?.forEach(row => row.remove());
            this.linkMedium = medium;
            if (!pages.has(medium)) pages.set(medium, HEADER_LINKS[medium].map(label => {
                const row = new Setting(list).setName(label);
                row.addToggle(toggle => {
                    toggle.toggleEl?.setAttribute("aria-label", label + " for " + media[medium]);
                    this.pageControl(row, medium + "/" + label, toggle, model => linkEnabled(model, medium, label),
                        (model, value) => setLinkEnabled(model, medium, label, value), undefined, owned);
                });
                return row.settingEl;
            }));
            list.append(...pages.get(medium)!);
        };
        picker(rows.linkMedium.name, rows.linkMedium.desc, media).dropdown
            .setValue(this.linkMedium).onChange(value => {
                if (owned?.() !== false && generation === this.displayGeneration && parent.contains(list) && Object.hasOwn(media, value)) show(value as LinkMedium);
            });
        show(this.linkMedium);
        if (owned) {
            this.updateMediaHints();
            for (const measure of details.querySelectorAll<HTMLSelectElement>("select.is-measuring")) measure.tabIndex = -1;
            const releaseFocus = this.bindDisclosureFocus(details, owned);
            return () => this.releaseDisclosure("links", details, releaseFocus);
        }
    }

    private pageControl<T>(setting: Setting, key: string, control: ValueComponent<T> & {onChange(fn: (value: T) => Promise<void>): unknown},
        read: (model: LibrarySettings) => T, edit: (model: LibrarySettings, value: T) => void,
        gesture?: {discard(value: T): boolean; deferRestore(model: LibrarySettings): boolean}, owned?: RowOwner) {
        const settings = this.plugin.settings, generation = this.displayGeneration;
        control.setValue(read(settings));
        let restoring = false;
        const restore = () => {
            if (owned?.() === false || gesture?.deferRestore(settings)) return;
            restoring = true;
            try { control.setValue(read(settings)); }
            finally { restoring = false; }
        };
        // Reopening mobile Settings binds a new control while the old save is
        // pending. Update that row in place so a fresh cache drag survives.
        const previous = this.pageChanges.get(key);
        if (previous && (Platform.isMobile || owned)) previous.restoreReopened = () => {
            if (generation === this.displayGeneration && settings === this.plugin.settings && owned?.() !== false) restore();
        };
        control.onChange(async value => {
            if (restoring || this.plugin.disposed || settings !== this.plugin.settings || generation !== this.displayGeneration
                || owned?.() === false || !setting.settingEl.isConnected || !this.containerEl.contains(setting.settingEl)) return;
            if (gesture?.discard(value)) { if (owned) this.nativeUpdateReady(); return; }
            this.clearHeaderWarning();
            const commandsOnly = key === "collectionSectionCommands";
            // The existing internal "mobile-cache" marker admits only the
            // verified, one-use echo of this slider's own write on either host.
            const request = new SettingsEdit(model => edit(model, value), gesture ? "mobile-cache" : undefined);
            const pending: {restoreReopened?: () => void} = {};
            this.pageChanges.set(key, pending);
            const latest = () => !this.plugin.disposed && this.pageChanges.get(key) === pending;
            const current = () => latest() && this.plugin.settings === settings;
            // Disabling a native select takes keyboard focus away from it.
            if (typeof value === "boolean") control.setDisabled(true);
            try {
                await request.save(this.plugin);
                if (!current()) return;
                request.confirm(settings);
                if (key === "plainMarkdown") this.updateMediaHints();
                if (key === "wishlistEnabled") refreshWishlist(this.app);
                if (key === "checkTvEpisodes") this.plugin.tvAiring?.setEnabled(settings.checkTvEpisodes === true);
            } catch {
                if (!current()) return;
                // Publication may have succeeded before the adapter rejected its acknowledgement.
                restore();
                try {
                    await this.plugin.onExternalSettingsChange();
                } catch {
                    // expected: keep the last confirmed choice if storage is unavailable.
                }
                if (latest()) {
                    if (!commandsOnly && this.plugin.settings !== settings) this.plugin.refreshMediaPages?.();
                    new Notice(this.plugin.settings === settings
                        ? "Indy couldn’t confirm the change. Reload Indy and check the setting."
                        : "Indy reloaded settings after a save error. Check the setting.");
                }
                return;
            } finally {
                if (current()) {
                    restore();
                    if (owned?.() !== false) control.setDisabled(false);
                    if (!commandsOnly) this.plugin.refreshMediaPages?.();
                    if (generation !== this.displayGeneration || owned?.() === false) {
                        if (Platform.isMobile || owned) pending.restoreReopened?.();
                        else this.plugin.settingTab?.refresh();
                    }
                }
                if (latest()) this.pageChanges.delete(key);
                if (owned && key === "metadata") this.nativeUpdateReady();
            }
            if (commandsOnly) this.plugin.refreshSectionCommands?.();
        });
    }

    private mountMediaFolders(setting: Setting, owned?: RowOwner): Cleanup {
        const {controlEl} = setting.setName(rows.folders.name).setDesc(rows.folders.desc);
        const button = this.folderButton = controlEl.createEl('button', {text: "Choose folders…", type: 'button',
            attr: {'data-library-action': 'choose-media-folders'}});
        button.onclick = () => { if (owned?.() !== false && !this.plugin.disposed) this.openMediaFolders(); };
        return () => {
            button.onclick = null;
            if (this.folderButton !== button) return;
            this.folderButton = undefined;
            // A host row refresh is not closing Settings. Keep an active folder
            // dialog until actual hide; its close will focus the newly mounted button.
        };
    }

    private openMediaFolders() {
        if (this.folderSetup || !this.containerEl.isConnected) return;
        const setup: NonNullable<SettingsPanel['folderSetup']> = {};
        this.folderSetup = setup;
        setup.dispose = openMediaFolderEntry(this.app, this.plugin, this.containerEl, () => this.folderSetup === setup, () => {
            this.folderSetup = undefined;
            if (this.containerEl.isConnected) this.folderButton?.focus();
        });
    }

    private resourceSnapshot(): MetadataMountSnapshot {
        return this.nativeMetadataSnapshot ??= captureMetadataServices(this.app);
    }

    private mountResourceRow(id: ResourceSettingsRowId, setting: Setting, owned: RowOwner): Cleanup | void {
        switch (id) {
            case 'keyStorage': return mountMetadataStorage(setting, this.resourceSnapshot());
            case 'credential:jack-library-tmdb':
            case 'credential:jack-library-igdb-client-id':
            case 'credential:jack-library-igdb-client-secret':
            case 'credential:jack-library-google-books':
                return mountMetadataCredential(setting, this.app, this.resourceSnapshot(),
                    id.slice('credential:'.length) as MetadataCredentialId, owned);
            case 'openLibrary':
            case 'wikipedia': return mountKeylessService(setting, id);
            case 'tvAiring': return this.mountTvAiring(setting, owned);
            case 'posters': return this.mountPosters(setting, owned);
            case 'metadataCache': return this.mountMetadataCache(setting, owned);
            case 'appearance':
                if (this.plugin.folioAppearance) return mountFolioAppearanceRow(setting, this.plugin.folioAppearance, owned);
                break;
            case 'motion':
                if (this.plugin.folioAppearance && this.plugin.motionPreference) {
                    return mountMotionRow(setting, this.plugin.motionPreference, this.containerEl, owned);
                }
                break;
        }
    }

    private mountTvAiring(setting: Setting, owned?: RowOwner): void {
        const name = rows.tvAiring.name;
        setting.setName(name).setDesc(rows.tvAiring.desc).addToggle(toggle => {
            toggle.toggleEl?.setAttribute("aria-label", name);
            this.pageControl(setting, "checkTvEpisodes", toggle,
                model => model.checkTvEpisodes === true, (model, value) => { model.checkTvEpisodes = value; }, undefined, owned);
        });
    }

    private mountPosters(setting: Setting, owned?: RowOwner): void {
        setting.setName(rows.posters.name).setDesc(rows.posters.desc).addToggle(toggle => {
            toggle.toggleEl?.setAttribute("aria-label", rows.posters.name);
            this.pageControl(setting, "downloadNewPosters", toggle, model => model.downloadNewPosters,
                (model, value) => { model.downloadNewPosters = value; }, undefined, owned);
        });
    }

    private mountMetadataCache(setting: Setting, owned: RowOwner): Cleanup {
        this.cacheTouch?.abort();
        const controller = this.cacheTouch = new AbortController();
        const name = rows.metadataCache.name;
        let keep: (() => boolean) | undefined;
        setting.setName(name).setDesc(rows.metadataCache.desc).addSlider(slider => {
            const hours = (value: number) => value === 1 ? "1 hour" : value + " hours";
            slider.setLimits(1, 72, 1);
            const input = slider.sliderEl;
            input?.setAttribute("aria-label", name);
            // Older versions of Obsidian only show a tooltip while dragging.
            let output: HTMLElement | undefined;
            // Keep the older-host display fallback until the approved minimum is raised.
            if (typeof slider.setDisplayFormat === "function" && requireApiVersion("1.13.0")) slider.setDisplayFormat(hours);
            else output = setting.controlEl.createSpan({cls: "library-cache-hours"});
            const display = (value: number) => {
                input?.setAttribute("aria-valuetext", hours(value));
                if (output) output.textContent = hours(value);
            };
            const signal = controller.signal;
            input?.addEventListener("input", () => display(input.valueAsNumber), {signal});
            if (input && Platform.isMobile) slider.setInstant(false);
            const gesture = input && guardCacheSlider(input, setting.controlEl, value => {
                slider.setValue(value);
                display(value);
            }, signal, () => this.nativeUpdateReady());
            if (input) {
                input.ownerDocument.defaultView?.addEventListener("blur", () => {
                    gesture.blur(this.plugin.settings.cacheMinutes.metadata / 60);
                    this.nativeUpdateReady();
                }, {signal});
                const model = this.plugin.settings;
                keep = this.keepCacheControl = () => !signal.aborted && owned()
                    && !this.plugin.disposed && model === this.plugin.settings
                    && input.isConnected && setting.controlEl.contains(input) && this.containerEl.contains(input)
                    && (gesture.active() || this.pageChanges.has("metadata"));
            }
            this.pageControl(setting, "metadata", slider, model => {
                const value = model.cacheMinutes.metadata / 60;
                display(value);
                return value;
            }, (model, value) => { model.cacheMinutes.metadata = value * 60; }, gesture, owned);
        });
        return () => {
            controller.abort();
            if (this.cacheTouch === controller) this.cacheTouch = undefined;
            if (this.keepCacheControl === keep) this.keepCacheControl = undefined;
            this.nativeUpdateReady();
        };
    }

    private mountNoteTemplates(setting: Setting, owned?: RowOwner): Cleanup {
        this.templateControls?.abort();
        const controller = this.templateControls = new AbortController();
        setting.setName(rows.templates.name).setDesc(rows.templates.desc);
        setting.controlEl.addClass("library-kit");
        const invoker = () => this.containerEl.querySelector<HTMLElement>('[data-fd-control="arrange-note-templates"]');
        const arrange = button(setting.controlEl, {
            kind: "secondary", label: "Arrange…", identity: "arrange-note-templates", signal: controller.signal,
            onClick: () => {
                if (owned?.() === false || this.documentEditor?.isEditingTemplate || this.plugin.disposed) return;
                arrange.disabled = true;
                void import("./document-editor").then(({DocumentEditor}) => {
                    if (controller.signal.aborted || owned?.() === false || this.plugin.disposed || this.documentEditor?.isEditingTemplate) return;
                    this.documentEditor = new DocumentEditor(this.plugin, invoker);
                    this.documentEditor.open();
                }).catch(() => {
                    if (!controller.signal.aborted && owned?.() !== false && !this.plugin.disposed) new Notice("Indy couldn’t open Note templates. Try again.");
                }).finally(() => {if (owned?.() !== false) arrange.disabled = false;});
            },
        });
        return () => {controller.abort(); if (this.templateControls === controller) this.templateControls = undefined;};
    }

    private mountLayoutDisclosure(parent: HTMLElement, owned?: RowOwner): Cleanup | void {
        const generation = this.displayGeneration, settings = this.plugin.settings;
        const current = () => generation === this.displayGeneration && (owned ? owned() : parent === this.containerEl)
            && !this.plugin.disposed && this.plugin.settings === settings;
        const save = async (edit: (model: LibrarySettings) => void, latest = () => true, restore?: () => void) => {
            this.clearHeaderWarning();
            const request = new SettingsEdit(edit);
            try {
                await request.save(this.plugin);
            } catch {
                if ((!owned && !current()) || this.plugin.disposed || this.plugin.settings !== settings || !latest()) return false;
                if (current()) restore?.();
                // A rejected acknowledgement can follow publication. Reload through
                // the existing guarded path, never write a guessed rollback.
                try {
                    await this.plugin.onExternalSettingsChange();
                } catch {
                    // expected: the previous confirmed value stays visible if the store is unreadable.
                }
                if (!this.plugin.disposed && latest()) {
                    new Notice(this.plugin.settings === settings
                        ? "Indy couldn’t confirm the change. Reload Indy and check the setting."
                        : "Indy reloaded settings after a save error. Check the setting.");
                }
                return false;
            }
            if (this.plugin.disposed || this.plugin.settings !== settings || !latest()) return false;
            // The storage queue normally confirms before its reply. An
            // accepted edit must not be undone solely because a native row was
            // replaced while its acknowledgement was pending.
            if (owned || current()) request.confirm(settings);
            return true;
        };
        const {details, group} = this.disclosure(parent, "jump", rows.jump.name, rows.jump.desc);
        const scroller = parent.closest<HTMLElement>(".vertical-tab-content") ?? this.containerEl;
        let preview: Setting, selection = 0;
        group.addSetting(setting => {
            setting.setName(rows.pageType.name).setDesc(rows.pageType.desc);
            setting.addDropdown(dropdown => {
                dropdown.selectEl?.setAttribute("aria-label", rows.pageType.name);
                dropdown.selectEl?.setAttribute("data-library-layout-focus", "type");
                TITLE_KINDS.forEach(kind => { dropdown.addOption(kind, kind === "tv-show" ? "TV show" : KIND_LABELS[kind]); });
                dropdown.setValue(this.kind).onChange(value => {
                    if (!current()) return;
                    selection++;
                    this.kind = value as PageKind;
                    showPage();
                    dropdown.selectEl.focus({preventScroll: true});
                    if (owned) {this.reconcileNativeLayout(); this.nativeUpdateReady();}
                });
            });
            setting.addButton(button => {
                button.buttonEl?.setAttribute("data-library-layout-focus", "reset");
                button.setButtonText(RESET_SECTION_ORDER_LABEL).onClick(() => {
                    if (current()) page.reset(button.buttonEl);
                });
            });
        });
        group.addSetting(setting => {
            preview = setting.setName(rows.menuPreview.name);
            preview.settingEl.setAttribute("aria-live", "polite");
        });

        // Switching kinds is local to this group. Keep pending switches and their
        // save guards alive until the actual Settings display is retired.
        const buildPage = (kind: PageKind) => {
            const defaults = titleShortcuts(kind, DEFAULT_LAYOUTS[kind]);
            const labels = new Map(defaults.map(row => [row.id, row.label]));
            const shortcut = (block: Block) => labels.has(block.id);
            const blocks = settings.layouts[kind].filter(shortcut).map(block => ({...block}));
            const list = group.listEl.createDiv({ cls: "folio-layout-list", attr: { role: "list" } });
            const active = () => current() && list.parentElement === group.listEl;
            const updatePreview = () => {
                if (!active()) return;
                const shortcuts = titleShortcuts(kind, blocks);
                preview.setDesc(shortcuts.map(row => row.id === "summary" ? "Summary (when visible)" : row.label).join(" · ") || "No section shortcuts selected.");
            };
            let moving = false, dragFrom = -1;
            const cancelDrag = () => {
                dragFrom = -1;
                list.querySelectorAll(".is-dragging, .is-drop").forEach(row => row.classList.remove("is-dragging", "is-drop"));
            };
            const reorder = async (order: (visible: Block[]) => Block[], focus: () => void) => {
                if (!active() || moving) return;
                moving = true;
                const finish = this.beginNativeLayoutChange(owned ? current : undefined);
                try {
                    const selected = selection, doc = parent.ownerDocument, initialFocus = doc.activeElement;
                    const saved = await save(model => {
                        // Fill only shortcut slots. A sparse older layout may need more
                        // headings on Reset, which belong after its last existing slot.
                        const layout = model.layouts[kind], ordered = order(layout.filter(shortcut));
                        let next = 0;
                        model.layouts[kind] = layout.map(block => shortcut(block) ? ordered[next++] : block).concat(ordered.slice(next));
                    });
                    if (!saved || !current()) return;
                    pages.delete(kind);
                    if (!active()) return;
                    const focused = doc.activeElement;
                    const restoreFocus = this.preserveLayoutFocus();
                    showPage();
                    if (restoreFocus) restoreFocus();
                    else if (selected === selection && initialFocus === doc.body && focused === doc.body && doc.activeElement === doc.body) focus();
                } finally { moving = false; finish(); }
            };
            const reset = (button: HTMLButtonElement) => {
                const focus = () => button.focus({preventScroll: true});
                if (blocks.length === defaults.length && blocks.every((block, i) => block.on && block.id === defaults[i].id)) {
                    focus();
                    return;
                }
                void reorder(visible => {
                    // Read the confirmed values at save time, including an earlier queued toggle.
                    const hidden = new Set(visible.filter(block => !block.on).map(block => block.id));
                    return defaults.map(({id}) => ({id, on: !hidden.has(id)}));
                }, focus);
            };
            const move = (from: number, to: number, control: string) => {
                if (from < 0 || from >= blocks.length || to < 0 || to >= blocks.length || from === to) return;
                const id = blocks[from].id;
                void reorder(visible => {
                    const source = visible.findIndex(block => block.id === id);
                    if (source < 0) return visible;
                    const [item] = visible.splice(source, 1);
                    visible.splice(to, 0, item);
                    return visible;
                }, () => {
                    page.list.children[to]?.querySelector<HTMLElement>(`[data-layout-control="${control}"]`)?.focus({preventScroll: true});
                });
            };
            blocks.forEach((block, index) => {
                const label = labels.get(block.id)!;
                const row = list.createDiv({ cls: `folio-layout-row${block.on ? "" : " is-off"}`, attr: { role: "listitem", draggable: String(!Platform.isMobile) } });
                const grip = row.createSpan({ cls: "folio-layout-grip", attr: { "aria-hidden": "true" } });
                setIcon(grip, "grip-vertical");
                const name = row.createDiv({ cls: "folio-layout-name" });
                name.createSpan({ text: label });
                const controls = row.createDiv({ cls: "folio-layout-controls" });
                // Visually hidden names instead of aria-label: Obsidian turns aria-label into a hover tooltip.
                const up = controls.createEl("button", { cls: "clickable-icon" });
                setIcon(up, "chevron-up");
                up.createSpan({ cls: "folio-sr", text: `Move ${label} up` });
                up.dataset.layoutControl = "up";
                up.setAttribute("aria-disabled", String(index === 0));
                up.addEventListener("click", () => move(index, index - 1, "up"));
                const down = controls.createEl("button", { cls: "clickable-icon" });
                setIcon(down, "chevron-down");
                down.createSpan({ cls: "folio-sr", text: `Move ${label} down` });
                down.dataset.layoutControl = "down";
                down.setAttribute("aria-disabled", String(index === blocks.length - 1));
                down.addEventListener("click", () => move(index, index + 1, "down"));
                let toggleChange = 0;
                const show = (on: boolean) => {
                    block.on = on;
                    row.toggleClass("is-off", !on);
                    updatePreview();
                };
                const toggle = new ToggleComponent(controls).setValue(block.on).onChange(async on => {
                    // setValue can itself notify. A detached page must keep its last displayed choice.
                    if (on === block.on || (owned && !current())) return;
                    if (!active() || moving) {toggle.setValue(block.on); return;}
                    const change = ++toggleChange;
                    show(on);
                    const finish = this.beginNativeLayoutChange(owned ? current : undefined);
                    try { await save(model => {
                        const target = model.layouts[kind].find(item => item.id === block.id);
                        if (target) target.on = on;
                    }, () => change === toggleChange, () => {
                        const confirmed = settings.layouts[kind].find(item => item.id === block.id);
                        if (!confirmed) return;
                        show(confirmed.on);
                        toggle.setValue(confirmed.on);
                    }); } finally { finish(); }
                });
                toggle.toggleEl.dataset.layoutControl = "toggle";
                for (const el of [up, down, toggle.toggleEl]) el.dataset.libraryLayoutFocus = block.id + "/" + el.dataset.layoutControl;
                toggle.toggleEl.setAttribute("aria-description", "Only changes the Reading view menu.");
                toggle.toggleEl.createSpan({ cls: "folio-sr", text: `Show ${label}` });
                row.addEventListener("dragstart", () => { if (active()) { dragFrom = index; row.addClass("is-dragging"); } });
                row.addEventListener("dragend", () => { cancelDrag(); if (owned) {this.reconcileNativeLayout(); this.nativeUpdateReady();} });
                row.addEventListener("dragover", event => {
                    if (dragFrom < 0) return;
                    event.preventDefault();
                    row.addClass("is-drop");
                });
                row.addEventListener("dragleave", () => row.removeClass("is-drop"));
                row.addEventListener("drop", event => {
                    if (dragFrom < 0) return;
                    event.preventDefault();
                    const from = dragFrom, focused = list.ownerDocument.activeElement as HTMLElement | null;
                    cancelDrag();
                    move(from, index, focused && list.children[from].contains(focused) ? focused.dataset.layoutControl ?? "toggle" : "toggle");
                    if (owned) {this.reconcileNativeLayout(); this.nativeUpdateReady();}
                });
            });
            return {list, updatePreview, reset, cancelDrag, dragging: () => dragFrom >= 0};
        };
        const pages = new Map<PageKind, ReturnType<typeof buildPage>>();
        let page: ReturnType<typeof buildPage>;
        const showPage = () => {
            const scrollTop = scroller.scrollTop;
            page?.cancelDrag();
            const next = pages.get(this.kind) ?? buildPage(this.kind);
            if (page && page !== next) page.list.replaceWith(next.list);
            page = next;
            pages.set(this.kind, page);
            page.updatePreview();
            scroller.scrollTop = scrollTop;
        };
        showPage();
        if (owned) {
            for (const measure of details.querySelectorAll<HTMLSelectElement>("select.is-measuring")) measure.tabIndex = -1;
            const releaseFocus = this.bindDisclosureFocus(details, owned);
            const view = {
                current,
                dragging: () => !!page?.dragging(),
                reconcile: () => {
                    if (!current()) return;
                    const restore = this.preserveLayoutFocus();
                    pages.clear();
                    showPage();
                    restore?.();
                },
            };
            this.nativeLayoutView = view;
            // If an accepted edit completed while there was no mounted view,
            // this new mount already reads the confirmed model.
            if (!this.nativeLayoutPending) this.nativeLayoutNeedsRefresh = false;
            return () => {
                page?.cancelDrag();
                if (this.nativeLayoutView === view) this.nativeLayoutView = undefined;
                this.releaseDisclosure("jump", details, releaseFocus);
                this.nativeUpdateReady();
            };
        }
    }

    private mountPlainView(setting: Setting, owned?: RowOwner): Cleanup {
        this.mountPagePreference(setting, "plainMarkdown", rows.plainView.name, rows.plainView.desc, owned);
        const row = {setting, owned};
        this.plainRow = row;
        this.updateMediaHints();
        return () => { if (this.plainRow === row) this.plainRow = undefined; };
    }

    private mountHeader(setting: Setting, owned?: RowOwner): Cleanup {
        const settings = this.plugin.settings, generation = this.displayGeneration, parent = this.containerEl;
        const name = rows.automaticHeaders.name;
        let mounted: typeof this.headerRow;
        setting.setName(name).setDesc(rows.automaticHeaders.desc).addToggle(toggle => {
            toggle.toggleEl?.setAttribute("aria-label", name);
            const row = {el: setting.settingEl, toggle, owned};
            this.headerRow = mounted = row;
            toggle.setValue(settings.productionHeader).onChange(value => {
                if (toggle === this.restoringHeader || owned?.() === false || generation !== this.displayGeneration
                    || parent !== this.containerEl || row !== this.mountedHeader()) return;
                void this.changeHeader(settings, value);
            });
        });
        return () => {
            if (mounted && this.headerRow === mounted) {
                this.clearHeaderWarning();
                this.headerRow = undefined;
            }
        };
    }

    private mountShowTitles(setting: Setting, owned?: RowOwner): Cleanup {
        this.mountPagePreference(setting, "showMediaTitles", rows.showTitles.name, rows.showTitles.desc, owned);
        const row = {setting, owned};
        this.titleRow = row;
        this.updateMediaHints();
        return () => { if (this.titleRow === row) this.titleRow = undefined; };
    }

    private mountRenderBlocks(setting: Setting, owned?: RowOwner): Cleanup {
        const generation = this.displayGeneration, parent = this.containerEl;
        const name = rows.renderBlocks.name;
        let cleanup: Cleanup | undefined;
        setting.setName(name).setDesc(rows.renderBlocks.desc).addToggle(toggle => {
            toggle.toggleEl?.setAttribute("aria-label", name);
            this.pageControl(setting, "renderBlocks", toggle,
                model => model.renderBlocks, (model, value) => { model.renderBlocks = value; }, undefined, owned);
            const control = toggle.toggleEl;
            // Obsidian's forward traversal from this switch can skip Header links.
            const keydown = (event: KeyboardEvent) => {
                const doc = control.ownerDocument;
                if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey
                    || event.defaultPrevented || doc.activeElement !== control || generation !== this.displayGeneration
                    || owned?.() === false || parent !== this.containerEl || !parent.isConnected || !parent.contains(control)) return;
                const summary = this.disclosures.get("links")?.querySelector<HTMLElement>(":scope > summary");
                if (!summary || !parent.contains(summary) || summary.closest('[hidden],[inert],[aria-hidden="true"]')) return;
                const visible = summary.checkVisibility?.({checkOpacity: true, checkVisibilityCSS: true})
                    ?? (summary.getClientRects().length > 0 && doc.defaultView?.getComputedStyle(summary).visibility === "visible");
                if (!visible) return;
                summary.focus();
                if (doc.activeElement !== summary) return;
                event.preventDefault();
                event.stopPropagation();
            };
            control?.addEventListener("keydown", keydown, {capture: true});
            cleanup = () => control?.removeEventListener("keydown", keydown, {capture: true});
        });
        return () => cleanup?.();
    }

    private updateMediaHints(): void {
        const rendered = (row?: MountedSetting) => row && row.owned?.() !== false && this.containerEl.contains(row.setting.settingEl) ? row.setting : undefined;
        const plain = rendered(this.plainRow), titles = rendered(this.titleRow);
        const summary = this.disclosures.get("links")?.querySelector(".library-disclosure-hint");
        const linked = summary && this.containerEl.contains(summary) ? summary : undefined;
        if (!plain && !titles && !linked) return;
        const settings = this.plugin.settings;
        const hint = !settings.plainMarkdown && !settings.productionHeader ? " Shown when headers are on." : "";
        plain?.setDesc(settings.plainMarkdown
            ? "Plain view hides headers, widgets and links on media notes. Your choices below are saved." : rows.plainView.desc);
        titles?.setDesc(rows.showTitles.desc + hint);
        if (linked) linked.textContent = linksHint + hint;
    }

    private mountedHeader() {
        const row = this.headerRow;
        return row?.el.isConnected && row.owned?.() !== false && this.containerEl.contains(row.el) && row.el.contains(row.toggle.toggleEl) ? row : undefined;
    }

    private clearHeaderWarning() {
        this.headerRow?.el.querySelector(".library-header-save-warning")?.remove();
    }

    private async changeHeader(settings: LibrarySettings, value: boolean) {
        if (this.plugin.disposed || settings !== this.plugin.settings) return;
        const change = ++this.headerChange;
        this.clearHeaderWarning();
        const current = () => !this.plugin.disposed && settings === this.plugin.settings && change === this.headerChange;
        // Settings can reopen while the save or its readback is pending. Resolve
        // the live switch each time, suppressing only its synchronous setValue callback.
        const syncHeader = () => {
            const toggle = this.mountedHeader()?.toggle;
            if (!toggle || !current()) return;
            this.restoringHeader = toggle;
            try { toggle.setValue(settings.productionHeader); }
            finally { this.restoringHeader = undefined; }
            return toggle;
        };
        const {productionHeader, productionHeaderChosen} = settings;
        const request = new SettingsEdit(model => {
            model.productionHeader = value;
            model.productionHeaderChosen = true;
        });
        try {
            await request.save(this.plugin);
            if (current()) request.confirm(settings);
        } catch {
            if (!current()) return;
            // The adapter can reject on either side of publication. Reconcile through the
            // normal guarded reload, without writing an assumed previous value to disk.
            const blocked = syncHeader();
            blocked?.setDisabled(true);
            try {
                await this.plugin.onExternalSettingsChange();
            } catch {
                // Keep an acknowledged image intact during reload. Only fall back
                // if the read itself fails and storage has fenced further saves.
                if (current() && request.confirmed) {
                    settings.productionHeader = productionHeader;
                    if (productionHeaderChosen === undefined) delete settings.productionHeaderChosen;
                    else settings.productionHeaderChosen = productionHeaderChosen;
                    syncHeader();
                }
            } finally {
                if (current() && blocked && blocked === this.mountedHeader()?.toggle) blocked.setDisabled(false);
            }
            if (!this.plugin.disposed && change === this.headerChange) {
                const message = settings === this.plugin.settings
                    ? "Indy couldn’t confirm the page header change. Reload Indy and check the setting."
                    : "Indy reloaded settings after a save error. Check the page header switch.";
                // Reload rebuilds the panel. Report beside the live switch, never the detached toggle.
                const row = this.mountedHeader()?.el;
                if (!row) {
                    new Notice(message);
                } else {
                    const info = row.querySelector<HTMLElement>(".setting-item-info") ?? row;
                    const warning = info.createDiv({cls: "library-header-save-warning", attr: {role: "alert"}});
                    warning.createEl("strong", {text: message});
                    warning.scrollIntoView?.({block: "nearest", inline: "nearest"});
                }
            }
            return;
        }
        if (current()) {
            syncHeader();
            this.updateMediaHints();
            this.plugin.autoHeader?.schedule();
            this.plugin.refreshMediaPages?.();
        }
    }

    private mountVersion(setting: Setting, owned?: RowOwner): void {
        const running = this.plugin.manifest as typeof this.plugin.manifest & { plugin_runtime?: { installedAt?: string } };
        setting.setName(rows.version.name).setDesc(buildLine(running.version, running.plugin_runtime?.installedAt, LIBRARY_BUILD));
        void (async () => {
            try {
                const synced = JSON.parse(await this.app.vault.adapter.read(`${this.app.vault.configDir}/plugins/${running.id}/manifest.json`)) as { version?: string; plugin_runtime?: { installedAt?: string } };
                if (owned?.() !== false && synced.version && synced.version !== running.version) setting.setDesc(`${buildLine(running.version, running.plugin_runtime?.installedAt, LIBRARY_BUILD)} · Version ${synced.version} is installed. Restart Obsidian to load it.`);
            } catch { /* the running build is still shown */ }
        })();
    }

    private mountCredits(setting: Setting): void {
        const win = setting.settingEl.ownerDocument.defaultView!;
        setting.setName(rows.credits.name);
        setting.settingEl.addClass("library-provider-credits");
        const credits = win.createFragment();
        const tmdb = win.createDiv({cls: "library-tmdb-credit"});
        const external = {target: "_blank", rel: "noopener noreferrer"};
        tmdb.createEl("a", {attr: {...external, href: "https://www.themoviedb.org/"}})
            .createSpan({cls: "library-tmdb-logo", attr: {role: "img", "aria-label": "TMDB"}});
        tmdb.createSpan({text: "This product uses the TMDB API but is not endorsed or certified by TMDB."});
        const books = win.createDiv();
        books.createEl("a", {attr: {...external, href: "https://openlibrary.org/"}, text: "Book data and covers from Open Library."});
        const games = win.createDiv();
        games.createEl("a", {attr: {...external, href: "https://www.igdb.com/"}, text: "Game data provided by IGDB."});
        const google = win.createDiv();
        google.createEl("a",{attr:{...external,href:"https://books.google.com/"},text:"Optional book data from Google Books."});
        credits.append(tmdb, books, games, google);
        setting.descEl.replaceChildren(credits);
    }
}
