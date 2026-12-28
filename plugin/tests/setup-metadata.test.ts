import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {createMockApp, installObsidianDom, SecretComponent, Setting} from "./obsidian-mock";
import {requestUrl} from "obsidian";
import {openSetupMetadata} from "../src/setup-metadata";
import type {Medium} from "../src/media-lens-schemas";
import {linkedSecret} from "../src/keys";

vi.mock("obsidian", async original => {
    const base = await original<object>();
    class Modal {
        modalEl = document.createElement("div");
        titleEl = this.modalEl.createEl("h2");
        contentEl = this.modalEl.createDiv("modal-content");
        constructor() { this.modalEl.createEl("button", {text: "×"}).onclick = () => this.close(); }
        open() { document.body.append(this.modalEl); }
        close() { this.modalEl.remove(); this.onClose(); }
        onClose() {}
        setTitle(text: string) { this.titleEl.textContent = text; }
    }
    return {...base, Modal, requestUrl: vi.fn()};
});
beforeEach(() => { installObsidianDom(); });
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.mocked(requestUrl).mockClear(); });
const button = (label: string) => [...document.querySelectorAll("button")].find(el => el.textContent === label)!;

function setup(saved = false, assigned?: readonly Medium[], preferred?: Medium) {
    const {raw, app, writes, events, opened} = createMockApp();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const links = new Map<string,string>();
    const save = vi.fn((key: string, value: string) => links.set(key, value));
    const setSecret = vi.fn();
    const load = vi.fn((id: string) => links.get(id));
    const getSecret = vi.fn((id: string) => id === "saved-id" ? "fixture-value" : null);
    const storage = vi.fn(() => ({getSecret, setSecret}));
    Object.assign(raw, {loadLocalStorage: load, saveLocalStorage: save});
    Object.defineProperty(raw, "secretStorage", {get: storage});
    const controls: SecretComponent[] = [];
    const init = SecretComponent.prototype.setValue;
    vi.spyOn(SecretComponent.prototype, "setValue").mockImplementation(function(this: SecretComponent, id) {
        if (!this.containerEl.firstChild) {
            this.containerEl.createEl("button", {text: "Link…"});
            controls.push(this);
        }
        return init.call(this, id);
    });
    const rows = vi.spyOn(Setting.prototype, "setName");
    const done = vi.fn();
    let active = true;
    const dispose = openSetupMetadata(document.body, {app}, () => active, saved, done, assigned, preferred);
    function expectUntouched() {
        expect(rows).not.toHaveBeenCalled();
        expect(controls).toHaveLength(0);
        expect(storage).not.toHaveBeenCalled();
        expect(load).not.toHaveBeenCalled();
        expect(getSecret).not.toHaveBeenCalled();
    }
    function expectNoEffects() {
        expect(save).not.toHaveBeenCalled();
        expect(setSecret).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
        expect(requestUrl).not.toHaveBeenCalled();
        expect({writes, events, opened}).toEqual({writes: [], events: [], opened: []});
    }
    return {app, controls, done, save, setSecret, rows, dispose, expectUntouched, expectNoEffects, deactivate: () => { active = false; }};
}

it.each([[true,"Continue","pages"], [false,"Done","close"], [true,"Back","back"], [true,"×","close"]] as const)(
    "allows empty setup saved=%s through %s", (saved, label, action) => {
        const {done, dispose, expectUntouched, expectNoEffects} = setup(saved);
        expect(document.querySelector("h2")?.textContent).toBe(saved ? "Catalog search" : "Metadata services");
        expect(document.body.textContent?.includes("Folders saved.")).toBe(saved);
        expect(document.querySelector("dialog,input,textarea")).toBeNull();
        button(label).click();
        dispose();
        expect(done.mock.calls).toEqual([[action]]);
        if (saved) expectUntouched();
        expectNoEffects();
        expect(document.body.children).toHaveLength(0);
    });

it("keeps the guide local and restores focus, scroll and native controls", () => {
    const {controls, done, save} = setup();
    expect(document.querySelector(".metadata-keys")).toBeNull();
    const manual = document.querySelector<HTMLDetailsElement>(".metadata-example")!;
    expect(manual.open).toBe(false);
    manual.querySelector("summary")!.click();
    expect(manual.open).toBe(true);
    expect(manual.textContent).toContain("Choose Add without lookup (Manual on smaller screens).");
    expect(manual.textContent).toContain("For example, enter Vertigo and choose Backlog.");
    expect(document.body.textContent).toContain("Catalog search is optional.");
    const help = button("How to get API keys");
    const content = document.querySelector<HTMLElement>(".modal-content")!;
    content.scrollTop = 61;
    expect(document.links.length).toBe(0);
    expect(document.body.textContent).not.toContain("OMDb");
    help.click();
    expect([...document.links].map(a => a.href)).toEqual([
        "https://www.themoviedb.org/settings/api", "https://dev.twitch.tv/console/apps", "https://developers.google.com/books/docs/v1/using",
    ]);
    expect(content.textContent).toContain("v3 API Key");
    expect(content.textContent).toContain("Library sends it to TMDB with movie and TV requests.");
    expect(content.textContent).toContain("Library sends both to Twitch for an access token. IGDB receives the token and Client ID with game requests.");
    expect(content.textContent).toContain("Linking checks that Obsidian has a value.");
    expect(content.textContent).toContain("Twitch Client ID goes in Secret");
    expect(button("Done").hidden).toBe(true);
    controls[0].change?.("saved-id");
    expect(save).not.toHaveBeenCalled();
    button("Back").click();
    expect(done).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(help);
    expect(content.scrollTop).toBe(61);
    expect(controls).toHaveLength(4);
});

it("confirms only secret IDs, handles refusals and ignores stale pickers", () => {
    const {app, rows, controls, setSecret, done, save, dispose, deactivate} = setup();
    expect(rows.mock.calls.flat()).toEqual(["TMDB API key","IGDB client ID","IGDB client secret","Google Books API key","Where keys are kept"]);
    const storage = (rows.mock.contexts.at(-1) as Setting).desc;
    expect(storage).toContain("Library saves only the secret ID on this device. Links take effect immediately.");
    expect(storage).toContain("Unlink stops Library from using the key here and leaves it in Obsidian.");
    expect(document.body.textContent).toContain("You can link keys later in Settings → Library.");
    expect(button("Link…").getAttribute("aria-label")).toBe("Link TMDB API key");
    const unlink = button("Unlink");
    expect(unlink.hidden).toBe(true);
    unlink.click();
    expect(save).not.toHaveBeenCalled();
    controls[0].change?.("saved-id");
    expect(linkedSecret(app, "jack-library-tmdb")).toBe("saved-id");
    controls[0].change?.("absent");
    expect(controls[0].value).toBe("saved-id");
    expect(document.body.innerHTML).not.toContain("fixture-value");
    unlink.click();
    expect(linkedSecret(app, "jack-library-tmdb")).toBe("");
    expect(document.activeElement).toBe(button("Link…"));
    deactivate();
    controls[0].change?.("saved-id");
    dispose();
    controls[0].change?.("saved-id");
    expect(save.mock.calls.map(call => call[1])).toEqual(["saved-id","!unlinked"]);
    expect(setSecret).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(document.body.children).toHaveLength(0);
});

function toggleKeys(keys: HTMLDetailsElement) {
    const toggled = new Promise<void>(resolve => keys.addEventListener("toggle", () => resolve(), {once: true}));
    keys.querySelector<HTMLElement>(":scope > summary")!.click();
    return toggled;
}

it.each([
    [["book"], ["Google Books API key"]],
    [["movie"], ["TMDB API key"]],
    [["tv", "book"], ["TMDB API key", "Google Books API key"]],
    [["game"], ["IGDB client ID", "IGDB client secret"]],
    [["tv", "movie", "game", "book"], ["TMDB API key", "IGDB client ID", "IGDB client secret", "Google Books API key"]],
] as const)("offers only the credentials used by %j during guided setup", async (assigned, expected) => {
    const {rows, controls, done, expectUntouched, expectNoEffects} = setup(true, assigned);
    const intro = document.querySelector<HTMLElement>(".metadata-intro")!;
    expect(intro.closest("details, [hidden]")).toBeNull();
    expect(intro.querySelector('[role="status"]')?.textContent).toBe("Folders saved.");
    expect(intro.textContent).toContain("You can add titles by hand. No key needed.");
    expect(intro.textContent).toContain("Add without lookup (Manual on smaller screens).");
    expect(intro.textContent?.includes("Open Library works without a key.")).toBe(assigned.some(medium => medium === "book"));
    expect(intro.textContent).toContain("You can link keys later in Settings → Library.");
    expect(document.querySelector(".ls-stage-heading")?.textContent).toBe(
        {movie: "Vertigo", tv: "The Twilight Zone", game: "A Short Hike", book: "The Hobbit"}[assigned[0]]);
    const keys = document.querySelector<HTMLDetailsElement>("details.metadata-keys")!;
    expect(keys.open).toBe(false);
    expect(keys.querySelector(":scope > summary")?.textContent).toMatch(/^Link catalog keys/);
    const help = button("How to get API keys");
    expect(keys.contains(help)).toBe(true);
    help.click();
    expect(document.links).toHaveLength(0);
    expectUntouched();
    await toggleKeys(keys);
    expect(keys.open).toBe(true);
    expect(rows.mock.calls.flat()).toEqual([...expected, "Where keys are kept"]);
    expect(controls).toHaveLength(expected.length);
    for (const control of controls) expect(keys.contains(control.containerEl)).toBe(true);
    const livePickers = () => controls.filter(control => keys.contains(control.containerEl));
    const original = controls[0];
    await toggleKeys(keys);
    expect(keys.open).toBe(false);
    original.change?.("saved-id");
    rows.mockClear();
    await toggleKeys(keys);
    expect(rows.mock.calls.flat()).toEqual([...expected, "Where keys are kept"]);
    expect(livePickers()).toHaveLength(expected.length);
    const reopened = livePickers()[0];
    expect(reopened).not.toBe(original);
    original.change?.("saved-id");
    help.click();
    expect(document.body.textContent?.includes("For daily episode checks, turn on Check for new TV episodes in Settings → Library → Metadata services.")).toBe(assigned.some(medium => medium === "tv"));
    expect(document.links.length).toBe(3);
    expect(button("Continue").hidden).toBe(true);
    reopened.change?.("saved-id");
    button("Continue").click();
    rows.mockClear();
    button("Back").click();
    await Promise.resolve();
    expect(rows.mock.calls.flat()).toEqual([...expected, "Where keys are kept"]);
    expect(livePickers()).toHaveLength(expected.length);
    const restored = livePickers()[0];
    expect(restored).not.toBe(reopened);
    reopened.change?.("saved-id");
    expect(done).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(help);
    expect(document.querySelector("h2")?.textContent).toBe("Catalog search");
    expect(keys.open).toBe(true);
    expect(button("Continue").hidden).toBe(false);
    button("Continue").click();
    restored.change?.("saved-id");
    expect(done.mock.calls).toEqual([["pages"]]);
    expectNoEffects();
});

it.each([
    ["movie", "Vertigo", [["Director", "Alfred Hitchcock"], ["Runtime", "2h 8m"], ["Starring", "James Stewart, Kim Novak"]]],
    ["tv", "The Twilight Zone", [["Created by", "Rod Serling"], ["Network", "CBS"], ["Episodes", "156"]]],
    ["book", "The Hobbit", [["Author", "J.R.R. Tolkien"], ["Edition", "Del Rey · 1986 · 320 pages"], ["ISBN", "9780345339683"]]],
    ["game", "A Short Hike", [["Developer", "Adam Robinson-Yu"], ["Release year", "2019"], ["Genres", "Adventure, Indie"]]],
] as const)("switches the selected %s example by keyboard without contacting catalogs or opening keys", (medium, title, expectedRows) => {
    const {done, expectUntouched, expectNoEffects} = setup(true, [medium === "movie" ? "book" : "movie", medium], medium);
    const preview = document.querySelector<HTMLElement>(".ls-stage-preview.metadata-note")!;
    const group = preview.querySelector('[role="radiogroup"][aria-label="Example note"]')!;
    expect(preview.contains(group.parentElement!.closest(".library-kit"))).toBe(true);
    const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map(el => el.textContent)).toEqual(["Manual", "Catalog"]);
    const [manual, catalog] = radios;
    const cover = preview.querySelector<HTMLImageElement>(".metadata-cover img")!;
    expect(cover.src).toMatch(/^data:image\/(jpeg|webp|png);base64,/);
    expect([...preview.querySelectorAll("[src]")]).toEqual([cover]);
    expect(preview.querySelector("a, input, image, [srcset]")).toBeNull();
    const match = preview.querySelector("dl.metadata-match")!;
    expect([...match.children].map(row => [row.querySelector("dt")?.textContent, row.querySelector("dd")?.textContent])).toEqual(expectedRows);
    const prompt = preview.querySelector<HTMLElement>(".metadata-manual")!;
    expect(prompt.textContent).toContain("You enter the details.");
    function expectMode(mode: "manual" | "catalog") {
        expect(preview.dataset.mode).toBe(mode);
        expect(preview.querySelector(".ls-stage-heading")?.textContent).toBe(title);
        expect(match.getAttribute("aria-hidden") === "true").toBe(mode === "manual");
        expect(prompt.getAttribute("aria-hidden") === "true").toBe(mode === "catalog");
        for (const radio of radios) {
            const checked = radio.textContent?.toLowerCase() === mode;
            expect(radio.getAttribute("aria-checked")).toBe(String(checked));
            expect(radio.tabIndex).toBe(checked ? 0 : -1);
        }
    }
    expectMode("catalog");
    catalog.focus();
    catalog.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowLeft", bubbles: true}));
    expect(document.activeElement).toBe(manual);
    expectMode("manual");
    manual.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}));
    expect(document.activeElement).toBe(catalog);
    expectMode("catalog");
    expectUntouched();
    expectNoEffects();
    button("Continue").click();
    manual.click();
    expectMode("catalog");
    expect(document.body.children).toHaveLength(0);
    expect(done.mock.calls).toEqual([["pages"]]);
    expectUntouched();
    expectNoEffects();
});

it("ignores a queued disclosure toggle after disposal and falls back from an unassigned preference", async () => {
    const {dispose, done, expectUntouched, expectNoEffects} = setup(true, ["book"], "tv");
    expect(document.querySelector(".ls-stage-heading")?.textContent).toBe("The Hobbit");
    const pending = toggleKeys(document.querySelector<HTMLDetailsElement>("details.metadata-keys")!);
    dispose();
    await pending;
    expect(done).not.toHaveBeenCalled();
    expectUntouched();
    expectNoEffects();
});

it("mounts a working picker on Back if help opened before the native toggle arrived", async () => {
    const {app, controls, done, save, setSecret, expectUntouched} = setup(true, ["movie"]);
    const pending = toggleKeys(document.querySelector<HTMLDetailsElement>("details.metadata-keys")!);
    const help = button("How to get API keys");
    help.click();
    await pending;
    expectUntouched();
    button("Back").click();
    expect(document.activeElement).toBe(help);
    expect(controls).toHaveLength(1);
    controls[0].change?.("saved-id");
    expect(linkedSecret(app, "jack-library-tmdb")).toBe("saved-id");
    button("Continue").click();
    expect(done.mock.calls).toEqual([["pages"]]);
    expect(save.mock.calls.map(call => call[1])).toEqual(["saved-id"]);
    expect(setSecret).not.toHaveBeenCalled();
});

it("rejects an old picker even during a synchronous collapse and reopen, then restores persisted links", async () => {
    const {app, controls, save, setSecret} = setup(true, ["movie"]);
    const keys = document.querySelector<HTMLDetailsElement>("details.metadata-keys")!;
    const currentPicker = () => {
        const live = controls.filter(control => keys.contains(control.containerEl));
        expect(live).toHaveLength(1);
        return live[0];
    };
    await toggleKeys(keys);
    const original = currentPicker();
    const closing = toggleKeys(keys);
    const opening = toggleKeys(keys);
    expect(keys.open).toBe(true);
    original.change?.("saved-id");
    await Promise.all([closing, opening]);
    const reopened = currentPicker();
    expect(reopened).not.toBe(original);
    original.change?.("saved-id");
    expect(save).not.toHaveBeenCalled();
    reopened.change?.("saved-id");
    expect(linkedSecret(app, "jack-library-tmdb")).toBe("saved-id");

    await toggleKeys(keys);
    await toggleKeys(keys);
    const beforeHelp = currentPicker();
    expect(beforeHelp).not.toBe(reopened);
    expect(beforeHelp.value).toBe("saved-id");
    button("How to get API keys").click();
    button("Back").click();
    await Promise.resolve();
    const restored = currentPicker();
    expect(restored).not.toBe(beforeHelp);
    expect(restored.value).toBe("saved-id");
    beforeHelp.change?.(null);
    reopened.change?.(null);
    expect(save.mock.calls.map(call => call[1])).toEqual(["saved-id"]);
    restored.change?.(null);
    expect(linkedSecret(app, "jack-library-tmdb")).toBe("");
    button("Continue").click();
    expect(save.mock.calls.map(call => call[1])).toEqual(["saved-id", "!unlinked"]);
    expect(setSecret).not.toHaveBeenCalled();
});
