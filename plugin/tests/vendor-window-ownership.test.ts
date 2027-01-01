import {afterEach, expect, it, vi} from 'vitest';
import * as obsidian from 'obsidian';
import {createBundledAddServices} from '../src/bundled-add-media';
import {JackLens, defineSchema} from '../src/lens';
import JackPicker from '../vendor/add-media/JackPicker.js';
import mediaModalUIV2 from '../vendor/add-media/mediaModalUIV2.js';
import chart from '../vendor/compat/Views/chart-ui.js';
import {createMockApp, installObsidianDom, setIcon} from './obsidian-mock';

const cleanups: Array<() => void> = [];
afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

function extensions(win: Window & typeof globalThis): void {
    installObsidianDom(win);
    const prior = Object.getOwnPropertyDescriptor(win.DocumentFragment.prototype, 'createDiv');
    Object.defineProperty(win.DocumentFragment.prototype, 'createDiv', {value: win.HTMLElement.prototype.createDiv, configurable: true});
    cleanups.push(() => {
        if (prior) Object.defineProperty(win.DocumentFragment.prototype, 'createDiv', prior);
        else Reflect.deleteProperty(win.DocumentFragment.prototype, 'createDiv');
    });
}

function popup() {
    const frame = document.body.appendChild(document.createElement('iframe'));
    cleanups.push(() => frame.remove());
    const win = frame.contentWindow as Window & typeof globalThis;
    extensions(win);
    return win;
}

function addServices() {
    extensions(window);
    const m = createMockApp();
    Object.assign(m.raw.metadataCache, {on: m.raw.vault.on, offref: m.raw.vault.offref});
    const seen: Array<{owner: Document; message: string | null; duration: number; root: HTMLElement}> = [];
    class Notice {
        containerEl: HTMLElement;
        constructor(fragment: string | DocumentFragment, duration: number) {
            const doc = typeof activeDocument === 'undefined' ? document : activeDocument;
            const root = doc.body.appendChild(doc.createElement('div'));
            this.containerEl = root;
            seen.push({owner: typeof fragment === 'string' ? doc : fragment.ownerDocument, message: typeof fragment === 'string' ? fragment : fragment.textContent, duration, root});
            root.append(fragment);
            cleanups.push(() => root.remove());
        }
        hide() {this.containerEl.remove();}
    }
    const service = createBundledAddServices(m.app, {...obsidian, Notice} as unknown as typeof obsidian);
    cleanups.push(() => service.dispose());
    return {service, seen};
}

it('constructs inline receipt nodes in the live sheet realm before mount, then transfers a legacy Notice to the new focused realm', () => {
    vi.useFakeTimers();
    const first = popup(), next = popup();
    const {service, seen} = addServices();
    const content = first.document.body.createDiv();
    const modal = content.parentElement!;
    vi.stubGlobal('activeDocument', document);
    vi.stubGlobal('activeWindow', window);
    const schedule = vi.spyOn(first as Window, 'setTimeout').mockReturnValue(712);
    const cancel = vi.spyOn(first, 'clearTimeout').mockImplementation(() => {});
    const mainCancel = vi.spyOn(window, 'clearTimeout');
    cleanups.push(() => {schedule.mockRestore(); cancel.mockRestore(); mainCancel.mockRestore();});
    const run = vi.fn();
    let origin: Document | undefined, row: HTMLElement | undefined, retire: (() => void) | undefined;
    service.queue.toast('Saved', [{text: 'Undo', run}], 7000, {
        modalEl: modal, contentEl: content,
        showReceipt(el: HTMLElement, close: () => void) {
            origin = el.ownerDocument;
            row = el; retire = close; content.append(el);
            return () => el.remove();
        },
    });
    expect(origin).toBe(first.document);
    expect(row?.ownerDocument).toBe(first.document);
    expect(schedule).toHaveBeenCalledWith(expect.any(Function), 7000);
    vi.advanceTimersByTime(2000);
    vi.stubGlobal('activeDocument', next.document);
    vi.stubGlobal('activeWindow', next);
    retire?.();
    expect(cancel).toHaveBeenCalledWith(712);
    expect(mainCancel).not.toHaveBeenCalledWith(712);
    expect(row?.isConnected).toBe(false);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({owner: next.document, message: 'SavedUndo', duration: 5000});
    row?.querySelector('button')?.click();
    expect(run).not.toHaveBeenCalled();
    const button = seen[0].root.querySelector('button')!;
    button.click(); button.click();
    expect(run).toHaveBeenCalledOnce();
});

it('uses the focused document for ownerless custom Notices and the workspace realm without host globals', () => {
    const focus = popup(), {service, seen} = addServices();
    vi.stubGlobal('activeDocument', focus.document);
    vi.stubGlobal('activeWindow', focus);
    service.queue.toast('Focused recovery', [], 0);
    expect(seen[0].owner).toBe(focus.document);
    expect(seen[0].root.ownerDocument).toBe(focus.document);
    vi.stubGlobal('activeDocument', undefined);
    vi.stubGlobal('activeWindow', undefined);
    service.queue.toast('Main recovery', [], 0);
    expect(seen[1].owner).toBe(document);
});

it('does not construct a retired sheet receipt in a closed realm when the new focused Notice is available', () => {
    const retired = popup(), focus = popup(), {service, seen} = addServices();
    const content = retired.document.body.createDiv();
    Object.defineProperty(retired, 'closed', {value: true, configurable: true});
    vi.stubGlobal('activeDocument', focus.document);
    vi.stubGlobal('activeWindow', focus);
    const attempt = vi.fn((_row: HTMLElement) => undefined);
    service.queue.toast('Retired receipt', [], 0, {modalEl: content, contentEl: content, showReceipt: attempt});
    expect(attempt).toHaveBeenCalledOnce();
    expect(attempt.mock.calls[0][0].ownerDocument).toBe(focus.document);
    expect(seen[0].owner).toBe(focus.document);
    expect(retired.document.querySelector('.jp-toast')).toBeNull();
});

it('keeps exported modal styles in explicit/focused realms and releases only owned roots', () => {
    const a = popup(), b = popup(), ui = mediaModalUIV2();
    const release = ui.retainLibraryUI();
    cleanups.push(release);
    const foreign = b.document.body.createDiv('jack-ui-undo-banner');
    const own = a.document.body.createDiv();
    vi.stubGlobal('activeDocument', b.document);
    vi.stubGlobal('activeWindow', b);
    ui.ensureStyles(own);
    expect(a.document.head.querySelectorAll('style[data-library-add-styles]')).toHaveLength(1);
    expect(b.document.head.querySelectorAll('style[data-library-add-styles]')).toHaveLength(0);
    ui.ensureStyles();
    expect(b.document.head.querySelectorAll('style[data-library-add-styles]')).toHaveLength(1);
    release();
    expect(a.document.head.querySelector('[data-library-add-styles]')).toBeNull();
    expect(b.document.head.querySelector('[data-library-add-styles]')).toBeNull();
    expect(own.hasAttribute('data-library-add-ui')).toBe(false);
    expect(foreign.isConnected).toBe(true);
});

it('places legacy Undo in explicit or focused documents and never handles another window’s keypress', () => {
    const a = popup(), b = popup(), ui = mediaModalUIV2(), release = ui.retainLibraryUI();
    cleanups.push(release);
    const foreign = b.document.body.createDiv('jack-ui-undo-banner');
    vi.stubGlobal('activeDocument', b.document);
    vi.stubGlobal('activeWindow', b);
    const undoA = vi.fn(), undoB = vi.fn();
    const bannerB = ui.showUndoBanner('Focused', undoB)!;
    const bannerA = ui.showUndoBanner('Explicit', undoA, {document: a.document})!;
    expect(bannerB.ownerDocument).toBe(b.document);
    expect(bannerA.ownerDocument).toBe(a.document);
    a.document.body.dispatchEvent(new a.KeyboardEvent('keydown', {key: 'z', ctrlKey: true, bubbles: true, cancelable: true}));
    expect(undoA).toHaveBeenCalledOnce();
    expect(undoB).not.toHaveBeenCalled();
    release();
    expect(a.document.head.querySelector('[data-library-add-styles]')).toBeNull();
    expect(b.document.head.querySelector('[data-library-add-styles]')).toBeNull();
    expect(bannerA.isConnected || bannerB.isConnected).toBe(false);
    expect(foreign.isConnected).toBe(true);
});

it('keeps existing ownerless modal APIs in a standalone browser without host globals', () => {
    const ui = mediaModalUIV2(), release = ui.retainLibraryUI();
    cleanups.push(release);
    vi.stubGlobal('activeDocument', undefined);
    vi.stubGlobal('activeWindow', undefined);
    const banner = ui.showUndoBanner('Standalone', vi.fn())!;
    expect(banner.ownerDocument).toBe(document);
    release();
    expect(banner.isConnected).toBe(false);
});

it('installs chart style in the explicit document, or focused document for ownerless invocation', () => {
    const a = popup(), b = popup();
    vi.stubGlobal('activeDocument', b.document);
    vi.stubGlobal('activeWindow', b);
    chart.install();
    expect(b.document.getElementById('jack-chart-ui')).not.toBeNull();
    expect(a.document.getElementById('jack-chart-ui')).toBeNull();
    chart.install(a.document);
    expect(a.document.getElementById('jack-chart-ui')).not.toBeNull();
});

it('uses the actual chart host DPR rather than focus or global DPR and preserves clamp and fallback', () => {
    const a = popup(), b = popup();
    const host = a.document.body.createDiv();
    const conf = {type: 'bar', data: {datasets: [{label: 'Fixture'}]}};
    const rendered = vi.fn((config: {options: {devicePixelRatio: number}}) => config);
    Object.defineProperty(a, 'devicePixelRatio', {value: 2.8, configurable: true});
    Object.defineProperty(b, 'devicePixelRatio', {value: 1.5, configurable: true});
    vi.stubGlobal('activeDocument', b.document);
    vi.stubGlobal('activeWindow', b);
    host.createEl('canvas');
    chart.render(conf, host, rendered, {});
    expect(rendered.mock.calls[0][0].options.devicePixelRatio).toBe(2);
    expect(host.querySelector('canvas')?.getAttribute('aria-label')).toBe('Fixture chart');
    Object.defineProperty(a, 'devicePixelRatio', {value: 1.25, configurable: true});
    chart.render(conf, host, rendered, {});
    expect(rendered.mock.calls[1][0].options.devicePixelRatio).toBe(1.25);
    Object.defineProperty(a, 'devicePixelRatio', {value: 0, configurable: true});
    chart.render(conf, host, rendered, {});
    expect(rendered.mock.calls[2][0].options.devicePixelRatio).toBe(1);
    expect(host.querySelector('.jc-color-probe')).toBeNull();
    expect(chart.configure(conf, chart.theme(host)).options.devicePixelRatio).toBe(1.5);
    vi.stubGlobal('activeWindow', undefined);
    expect(chart.configure(conf, chart.theme(host)).options.devicePixelRatio).toBe(Math.min(window.devicePixelRatio || 1, 2));
});

it('mounts and opens steps solely in the actual picker host realm when another document has focus', () => {
    const a = popup(), b = popup();
    vi.stubGlobal('activeDocument', b.document);
    vi.stubGlobal('activeWindow', b);
    const host = a.document.body.createDiv();
    const api = JackPicker();
    const row = {id: 1, title: 'Fixture'};
    const picker = api.mount(host, {
        id: 'ownership-fixture', compact: true, title: 'Add game', obsidian: {setIcon},
        Lens: JackLens, schema: defineSchema({text: ['title']}), rows: [row],
        item: (item: typeof row) => item, isSelected: () => false, onPick: vi.fn(), footer: {},
    });
    cleanups.push(() => picker.destroy());
    expect(picker.root.ownerDocument).toBe(a.document);
    const step = api.showStep(host, {obsidian: {setIcon}, title: 'Review', onBack: vi.fn()});
    cleanups.push(() => step.close());
    expect(step.root.ownerDocument).toBe(a.document);
    expect(b.document.querySelector('.jp')).toBeNull();
    expect(document.querySelector('.jp')).toBeNull();
});
