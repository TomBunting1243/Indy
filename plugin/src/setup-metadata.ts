import {type App, Modal, setIcon} from "obsidian";
import type {Medium} from "./media-lens-schemas";
import type LibraryPlugin from "./main";
import {segmented} from "./kit/segmented";
import {guideCatalog} from "./setup-guide-catalog";
import {drawGuideCover} from "./setup-guide-images";
import {guideExamples, type GuideMedium} from "./setup-guide-model";
import {metadataServices} from "./metadata-services";

type Exit = "back" | "pages" | "close";
const help = "How to get API keys";
const openLibrary = "Open Library";

function instruction(parent: HTMLElement, before: string, control: string, after: string) {
    const line = parent.createEl("p", {text: before});
    line.createEl("strong", {text: control});
    line.append(after);
}

function guide(parent: HTMLElement) {
    const section = (heading: string, label: string, href: string, instructions: string) => {
        parent.createEl("h3", {text: heading});
        parent.createEl("a", {text: label, attr: {href, target: "_blank", rel: "noopener noreferrer"}});
        parent.createEl("p", {text: instructions});
    };
    section("Movies and TV", "TMDB API settings", "https://www.themoviedb.org/settings/api",
        "Sign in and request a key if you need one. Copy the v3 API Key. Library sends it to TMDB with movie and TV requests. The API Read Access Token won’t work here.");
    section("Games", "Twitch Developer Console", "https://dev.twitch.tv/console/apps",
        "Verify your email and turn on two-factor authentication. Register a Confidential app with http://localhost as the OAuth redirect URL. In Manage, copy the Client ID and Client Secret for the same app. Library sends both to Twitch for an access token. IGDB receives the token and Client ID with game requests.");
    instruction(parent, "", "New Secret", " invalidates the previous secret. Update the secret on every device that uses it.");
    section("Books (optional)", "Google Books API setup", "https://developers.google.com/books/docs/v1/using",
        "Enable the Books API for your Google Cloud project and create an API key restricted to the Books API. Link it here to search Google Books first. Without a linked key, Library searches Open Library.");
    parent.createEl("h3", {text: "Link a secret in Obsidian"});
    const steps = parent.createEl("ol");
    for (const text of [
        "Choose Back, then Link… next to the key. Select a saved secret or choose Add secret.",
        "In ID, enter a unique name for this device, such as library-tmdb. Use lowercase letters, numbers and dashes.",
        "Paste the key in Secret, save it and select it if prompted. For IGDB, save two secrets with different IDs. The Twitch Client ID goes in Secret, just like the Client Secret.",
        "Linking checks that Obsidian has a value. Try a catalog search to check whether the service accepts your key.",
    ]) steps.createEl("li", {text});
}

function managementIntro(main: HTMLElement, assigned?: readonly Medium[]) {
    const intro = main.createDiv("metadata-overview");
    intro.createEl("h3", {text: "Catalog search is optional."});
    instruction(intro, "Choose ", "Link…", " to use a saved key or add one in Obsidian.");
    const manual = intro.createEl("details", {cls: "metadata-example"});
    manual.createEl("summary", {text: "Adding without a key"});
    instruction(manual, "Choose ", "Add without lookup", " (Manual on smaller screens).");
    const sample = guideExamples()[assigned?.[0] ?? "movie"];
    instruction(manual, "For example, enter ", sample.title, " and choose " + sample.status + ".");
    if (!assigned || assigned.includes("book")) instruction(manual, "Books use ", openLibrary, " without a key.");
    instruction(manual, "You can link keys later in ", "Settings → Library", ".");
    return intro;
}

function exampleNote(main: HTMLElement, medium: GuideMedium, signal: AbortSignal) {
    const preview = main.createDiv("ls-stage-preview metadata-note");
    const header = preview.createDiv("metadata-note-header library-kit");
    header.createEl("h3", {text: "Example note"});
    const note = preview.createDiv("metadata-note-content");
    const slot = note.createDiv({cls: "metadata-slot", attr: {"aria-hidden": "true"}});
    const cover = slot.createDiv("metadata-cover");
    drawGuideCover(cover, medium);
    const file = slot.createDiv("metadata-file");
    setIcon(file, "file-text");
    const copy = note.createDiv("metadata-copy");
    copy.createEl("strong", {cls: "ls-stage-heading", text: guideCatalog[medium].title});
    const facts = copy.createDiv({cls: "metadata-facts", attr: {"aria-live": "polite", "aria-atomic": "true"}});
    const manual = facts.createDiv({cls: "metadata-manual", text: "You enter the details."});
    const match = facts.createEl("dl", {cls: "metadata-match"});
    for (const [label, value] of guideCatalog[medium].match.slice(0, 3)) {
        const row = match.createDiv();
        row.createEl("dt", {text: label});
        row.createEl("dd", {text: value});
    }

    function show(mode: "manual" | "catalog") {
        preview.dataset.mode = mode;
        manual.setAttribute("aria-hidden", String(mode !== "manual"));
        match.setAttribute("aria-hidden", String(mode !== "catalog"));
    }
    show("catalog");
    segmented(header, {
        options: [{value: "manual", label: "Manual"}, {value: "catalog", label: "Catalog"}],
        value: "catalog", name: "Example note", signal, fill: true, onChange: show,
    });
}

function guidedIntro(main: HTMLElement, media: readonly Medium[], signal: AbortSignal, preferred?: GuideMedium) {
    const intro = main.createDiv("ls-stage-work metadata-intro");
    intro.createDiv({cls: "metadata-saved", text: "Folders saved.", attr: {role: "status"}});
    intro.createEl("h3", {text: "You can add titles by hand. No key needed."});
    instruction(intro, "In Add, choose ", "Add without lookup", " (Manual on smaller screens).");
    if (media.includes("book")) intro.createEl("p", {text: openLibrary + " works without a key."});
    instruction(intro, "You can link keys later in ", "Settings → Library", ".");

    const medium = preferred && media.includes(preferred) ? preferred : media[0] ?? "movie";
    exampleNote(main, medium, signal);

    const keys = main.createEl("details", {cls: "metadata-keys"});
    const summary = keys.createEl("summary", {text: "Link catalog keys"});
    const providers = [];
    if (media.includes("movie") || media.includes("tv")) providers.push("TMDB");
    if (media.includes("game")) providers.push("IGDB");
    if (media.includes("book")) providers.push("Google Books");
    summary.createSpan({cls: "metadata-providers", text: providers.join(" · ")});
    instruction(keys, "Choose ", "Link…", " to use a saved key or add one in Obsidian.");
    return keys;
}

export function openSetupMetadata(parent: HTMLElement, plugin: {app: App} & Partial<Pick<LibraryPlugin, "folioAppearance">>,
    active: () => boolean, afterSave: boolean, done: (action: Exit) => void, assigned?: readonly Medium[],
    preferred?: GuideMedium): () => void {
    let alive = true, exit: Exit = "close";
    const current = () => alive && parent.isConnected && active();
    const modal = new Modal(plugin.app);
    modal.shouldRestoreSelection = false;
    modal.modalEl.addClass("library-setup-metadata");
    if (afterSave) modal.modalEl.addClass("is-guided-setup");
    const title = afterSave ? "Catalog search" : "Metadata services";
    modal.setTitle(title);
    const release = plugin.folioAppearance?.bind(modal.modalEl);
    const content = modal.contentEl;
    const main = content.createDiv(afterSave ? "ls-stage metadata-guided" : "metadata-layout");
    const media: readonly Medium[] = assigned ?? ["movie", "tv", "game", "book"];
    const Controller = main.ownerDocument.defaultView?.AbortController ?? AbortController;
    const previewEvents = afterSave ? new Controller() : undefined;
    const keys = previewEvents ? guidedIntro(main, media, previewEvents.signal, preferred) : undefined;
    const intro = keys ?? managementIntro(main, assigned);
    const instructions = intro.createEl("button", {type: "button", cls: "metadata-help", text: help});
    const services = (keys ?? main).createDiv("metadata-catalogs");
    const details = content.createDiv("metadata-guide");
    details.hidden = true;
    const available = () => current() && !main.hidden && main.isConnected && (!keys || keys.open);
    // Native toggle events can coalesce a close and reopen. Watch the open
    // attribute for the lifetime of each picker so its callbacks stay retired.
    let session: MutationObserver | undefined;
    const retireKeys = () => {
        if (!session) return;
        session.disconnect();
        session = undefined;
        services.replaceChildren();
    };
    const mountKeys = () => {
        if (!keys || !available() || !services.isConnected || session) return;
        const observer = new MutationObserver(retireKeys);
        session = observer;
        observer.observe(keys, {attributeFilter: ["open"]});
        metadataServices(services, plugin.app, () => {
            if (session !== observer) return false;
            // A delayed selection may arrive before the observer microtask.
            if (observer.takeRecords().length) retireKeys();
            return session === observer && available() && services.isConnected;
        }, {assigned: media});
    };
    if (keys) keys.addEventListener("toggle", mountKeys);
    else metadataServices(services, plugin.app, available, {});
    const footer = modal.modalEl.createDiv("metadata-actions");
    const back = footer.createEl("button", {type: "button", text: "Back"});
    const next = footer.createEl("button", {type: "button", cls: "mod-cta", text: afterSave ? "Continue" : "Done"});
    let scroll = 0;
    instructions.onclick = () => {
        if (!available()) return;
        scroll = content.scrollTop;
        retireKeys();
        if (!details.childElementCount) {
            guide(details);
            if (!assigned || assigned.includes("tv")) instruction(details, "For daily episode checks, turn on ", "Check for new TV episodes", " in Settings → Library → Metadata services.");
        }
        main.hidden = next.hidden = true;
        details.hidden = false;
        modal.setTitle(help);
        content.scrollTop = 0;
        back.focus({preventScroll: true});
    };
    back.onclick = () => {
        if (!current()) return;
        if (!details.hidden) {
            details.hidden = true;
            main.hidden = next.hidden = false;
            modal.setTitle(title);
            mountKeys();
            content.scrollTop = scroll;
            instructions.focus({preventScroll: true});
            return;
        }
        exit = "back";
        modal.close();
    };
    next.onclick = () => {
        if (!current() || next.hidden) return;
        exit = afterSave ? "pages" : "close";
        modal.close();
    };
    modal.onClose = () => {
        const notify = current();
        alive = false;
        previewEvents?.abort();
        retireKeys();
        release?.();
        if (notify) done(exit);
    };
    modal.open();
    return () => {
        if (!alive) return;
        alive = false;
        modal.close();
    };
}
