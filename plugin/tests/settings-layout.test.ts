import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {afterEach, expect, it, vi} from 'vitest';
import {SettingsPanel} from '../src/settings-tab';
import {DEFAULT_SETTINGS} from '../src/settings';
import {ButtonComponent, createMockApp, DropdownComponent, installObsidianDom, Platform, Setting, SettingGroup, ToggleComponent} from './obsidian-mock';
import {deferred, settingsReloadHarness, settle} from './settings-reload-harness';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

function render(notifyOnSet = false, runtime?: ReturnType<typeof settingsReloadHarness>['context']) {
    installObsidianDom();
    vi.stubGlobal('LIBRARY_BUILD', 'synthetic');
    const mock = createMockApp(), scroller = document.body.createDiv({cls: 'vertical-tab-content'});
    const containerEl = scroller.createDiv();
    const empty = containerEl.empty.bind(containerEl);
    containerEl.empty = () => {empty(); scroller.scrollTop = 0;};
    const rows = new Map<string, Setting>();
    const heading = SettingGroup.prototype.setHeading, name = Setting.prototype.setName;
    vi.spyOn(SettingGroup.prototype, 'setHeading').mockImplementation(function (this: SettingGroup, value) {
        this.listEl.dataset.group = value;
        return heading.call(this, value);
    });
    vi.spyOn(Setting.prototype, 'setName').mockImplementation(function (this: Setting, value) {
        rows.set(value, this);
        this.settingEl.dataset.row = value;
        return name.call(this, value);
    });
    vi.spyOn(Setting.prototype, 'addToggle').mockImplementation(function (this: Setting, build) {
        const toggle = new ToggleComponent(this.controlEl);
        toggle.toggleEl.tabIndex = 0;
        build(toggle as never);
        return this;
    });
    vi.spyOn(Setting.prototype, 'addDropdown').mockImplementation(function (this: Setting, build) {
        build(new DropdownComponent(this.controlEl) as never);
        return this;
    });
    vi.spyOn(Setting.prototype, 'addButton').mockImplementation(function (this: Setting, build) {
        build(new ButtonComponent(this.controlEl) as never);
        return this;
    });
    const original = Setting.prototype.addSlider;
    vi.spyOn(Setting.prototype, 'addSlider').mockImplementation(function (this: Setting, build) {
        const sliderEl = this.controlEl.createEl('input', {attr: {type: 'range'}});
        return original.call(this, control => {
            const set = control.setValue.bind(control);
            let instant = true;
            Object.assign(control, {sliderEl, setInstant(value: boolean) { instant = value; return control; }, setValue(value: number) {
                const changed = sliderEl.valueAsNumber !== value;
                sliderEl.valueAsNumber = value;
                set(value);
                // Native setValue can notify onChange before the setter returns.
                if (notifyOnSet && changed) void control.change?.(value as never);
                return control;
            }});
            const notify = () => {
                const value = sliderEl.valueAsNumber;
                if (instant && value === control.value) return;
                set(value);
                void control.change?.(value as never);
            };
            sliderEl.oninput = () => { if (instant) notify(); };
            sliderEl.onchange = () => { if (!instant) notify(); };
            build(control);
        });
    });
    const plugin = {
        settings: structuredClone(DEFAULT_SETTINGS), manifest: {version: '1.0', id: 'fixture'},
        saveSettings: vi.fn(async () => {}), onExternalSettingsChange: vi.fn(async () => {}), openCheckup: vi.fn(),
        folioAppearance: {current: () => 'apple', choose: vi.fn(), subscribe: () => () => {}, bind: vi.fn(() => () => {})},
        motionPreference: {enabled: false, bindSettings: () => () => {}},
    };
    if (runtime) {
        Object.defineProperty(plugin, 'settings', {get: () => runtime.settings});
        plugin.saveSettings.mockImplementation(() => runtime.mediaFolderSettings.saveOrdinary());
        plugin.onExternalSettingsChange.mockImplementation(() => runtime.onExternalSettingsChange());
    }
    const panel = new SettingsPanel(mock.app, plugin as never, {containerEl});
    if (runtime) Object.assign(runtime, {settingTab: {containerEl, refresh: () => panel.refresh()}});
    panel.display();
    const details = (id: string) => containerEl.querySelector<HTMLDetailsElement>('details[data-library-disclosure=' + id + ']')!;
    const summary = (id: string) => details(id).querySelector('summary')!;
    const field = (label: string) => containerEl.querySelector<HTMLElement>('[aria-label="' + label + '"]')!;
    const choose = (label: string, value: string) => {
        const select = field(label) as HTMLSelectElement;
        select.value = value;
        select.dispatchEvent(new Event('change'));
    };
    return {containerEl, scroller, rows, panel, plugin, details, summary, field, choose, mock};
}

it('offers linked or downloaded posters for new titles in Metadata services without rewriting notes', async () => {
    const h = render(), name = 'Download posters for new titles', row = h.rows.get(name)!;
    expect(row.settingEl.closest('[data-group]')?.getAttribute('data-group')).toBe('Metadata services');
    expect(row.desc).toContain('links to the online poster or cover');
    expect(row.desc).toContain('Artwork folder beside the note');
    expect(row.desc).toContain('run Library: Page actions… and choose Download current poster');
    expect(row.desc).toContain('If the download fails, the note keeps the online link');
    expect(row.desc).toContain('Existing notes stay as they are');
    expect(h.plugin.settings.downloadNewPosters).toBe(false);
    expect(h.plugin.saveSettings).not.toHaveBeenCalled();
    for (const value of [true, false]) {
        h.field(name).click();
        await settle();
        expect(h.plugin.settings.downloadNewPosters).toBe(value);
        h.panel.refresh();
        expect(h.field(name).classList.contains('is-enabled')).toBe(value);
    }
    expect(h.mock.writes).toEqual([]);
});

it('extends only the mobile Metadata cache slider hit area around the native 4px rail', () => {
    const {field} = render();
    const slider = field('Metadata cache'), other = document.createElement('input');
    other.type = 'range';
    slider.after(other);
    const style = document.createElement('style');
    style.textContent = 'input[type="range"] { height: 4px; }' + readFileSync('src/settings.css', 'utf8');
    const mobile = document.body.classList.contains('is-mobile');
    document.head.append(style);
    try {
        document.body.classList.add('is-mobile');
        const css = getComputedStyle(slider);
        expect(css.height).toBe('44px');
        expect(css.boxSizing).toBe('border-box');
        expect(css.borderBlock).toBe('20px solid transparent');
        expect(css.backgroundClip).toBe('content-box');
        // Touch gestures start on the native track, even when a tap hits the input.
        const track = [...style.sheet!.cssRules].find((rule): rule is CSSStyleRule =>
            rule instanceof CSSStyleRule && rule.selectorText === 'body.is-mobile .folio-settings input[type="range"][aria-label="Metadata cache"]::-webkit-slider-runnable-track');
        expect(track?.style.height).toBe('44px');
        expect(track?.style.boxSizing).toBe('border-box');
        expect(track?.style.paddingBlock).toBe('12px');
        expect(track?.style.background).toBe('transparent');
        expect(getComputedStyle(other).height).toBe('4px');
        document.body.classList.remove('is-mobile');
        expect(getComputedStyle(slider).height).toBe('4px');
    } finally {
        style.remove();
        document.body.classList.toggle('is-mobile', mobile);
    }
});

it.each(['pointercancel', 'touchcancel', 'sync pointercancel', 'sync touchcancel', 'key', 'fresh pointer', 'expired', 'assistive', 'desktop'])(
    'keeps Metadata cache changes local to the intended gesture (%s)', async mode => {
        const wasMobile = Platform.isMobile;
        Platform.isMobile = mode !== 'desktop';
        try {
            const {field, plugin, containerEl, panel} = render(mode.startsWith('sync '));
            const slider = field('Metadata cache') as HTMLInputElement;
            const pointer = (type: string, pointerId = 3) => slider.dispatchEvent(Object.assign(new Event(type),
                {pointerId, pointerType: 'touch', isPrimary: true, clientX: 0, clientY: 0}));
            const touch = (type: string, identifier = 5) => slider.dispatchEvent(Object.assign(new Event(type), {changedTouches: [{identifier}]}));
            const preview = (value: number) => {
                slider.valueAsNumber = value;
                slider.dispatchEvent(new Event('input'));
            };
            pointer('pointerdown');touch('touchstart');preview(56);
            pointer('pointercancel', 4);touch('touchcancel', 6);
            expect(slider.valueAsNumber).toBe(56);
            if (mode.endsWith('touchcancel')) touch('touchcancel');
            else pointer('pointercancel');
            if (mode !== 'desktop') {
                expect(slider.valueAsNumber).toBe(24);
                expect(slider.getAttribute('aria-valuetext')).toBe('24 hours');
                expect(containerEl.querySelector('.library-cache-hours')?.textContent).toBe('24 hours');
            }
            if (!mode.endsWith('touchcancel')) touch('touchend');
            if (mode.endsWith('pointercancel') || mode.endsWith('touchcancel')) {
                // Some engines deliver the abandoned value again at touchend.
                if (mode.endsWith('pointercancel')) slider.valueAsNumber = 56;
                slider.dispatchEvent(new Event('change'));await settle();
                expect(plugin.saveSettings).not.toHaveBeenCalled();
                expect(slider.valueAsNumber).toBe(24);
                expect(plugin.settings.cacheMinutes.metadata).toBe(1440);
            }
            if (mode === 'key') slider.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
            if (mode === 'fresh pointer') pointer('pointerdown', 7);
            if (mode === 'expired') await new Promise(resolve => setTimeout(resolve, 220));
            const next = mode === 'assistive' ? 19 : 56;
            preview(next);
            if (mode === 'fresh pointer') pointer('pointerup', 7);
            slider.dispatchEvent(new Event('change'));await settle();
            expect(plugin.saveSettings).toHaveBeenCalledOnce();
            expect(plugin.settings.cacheMinutes.metadata).toBe(next * 60);
            panel.hide();
        } finally { Platform.isMobile = wasMobile; }
    });

it.each(['release', 'cancel', 'failed release', 'failed cancel', 'failed after cancel', 'failed unchanged', 'failed reload'])(
    'reconciles a prior mobile cache save during the next drag (%s)', async mode => {
        const wasMobile = Platform.isMobile;
        Platform.isMobile = true;
        try {
            const {field, plugin, containerEl, panel} = render(true);
            const slider = field('Metadata cache') as HTMLInputElement;
            const pointer = (type: string) => slider.dispatchEvent(Object.assign(new Event(type),
                {pointerId: 3, pointerType: 'touch', isPrimary: true}));
            const drag = (hours: number) => {
                pointer('pointerdown');
                slider.valueAsNumber = hours;
                slider.dispatchEvent(new Event('input'));
            };
            const release = () => {
                pointer('pointerup');
                slider.dispatchEvent(new Event('change'));
            };
            const check = (hours: number) => {
                expect(slider.valueAsNumber).toBe(hours);
                expect(slider.getAttribute('aria-valuetext')).toBe(hours + ' hours');
                expect(containerEl.querySelector('.library-cache-hours')?.textContent).toBe(hours + ' hours');
            };
            const gate = deferred<void>(), failed = mode.startsWith('failed');
            plugin.saveSettings.mockImplementationOnce(async () => {
                await gate.promise;
                if (failed) throw Error('save failed');
            });
            if (mode === 'failed reload') plugin.onExternalSettingsChange.mockImplementationOnce(async () => {
                plugin.settings = structuredClone(plugin.settings);
                plugin.settings.cacheMinutes.metadata = 12 * 60;
                panel.refresh();
            });
            drag(36);
            expect(plugin.saveSettings).not.toHaveBeenCalled();
            release();
            drag(56);
            check(56);
            expect(plugin.saveSettings).toHaveBeenCalledOnce();
            if (mode === 'failed after cancel') pointer('pointercancel');
            gate.resolve();
            await settle();
            expect(plugin.onExternalSettingsChange).toHaveBeenCalledTimes(failed ? 1 : 0);
            if (mode === 'failed reload') {
                release();
                await settle();
                expect(plugin.saveSettings).toHaveBeenCalledOnce();
                expect((field('Metadata cache') as HTMLInputElement).valueAsNumber).toBe(12);
                expect(plugin.settings.cacheMinutes.metadata).toBe(12 * 60);
                return;
            }
            const confirmed = failed ? 24 : 36;
            expect(plugin.settings.cacheMinutes.metadata).toBe(confirmed * 60);
            if (mode !== 'failed after cancel') check(56);
            if (mode === 'failed unchanged') {
                // Returning to the drag's initial value produces no native change.
                slider.valueAsNumber = 36;
                slider.dispatchEvent(new Event('input'));
                pointer('pointerup');
                await settle();
                check(confirmed);
                expect(plugin.saveSettings).toHaveBeenCalledOnce();
            } else if (mode.endsWith('cancel')) {
                if (mode !== 'failed after cancel') pointer('pointercancel');
                check(confirmed);
                slider.valueAsNumber = 56;
                slider.dispatchEvent(new Event('change'));
                await settle();
                check(confirmed);
                expect(plugin.saveSettings).toHaveBeenCalledOnce();
                expect(plugin.settings.cacheMinutes.metadata).toBe(confirmed * 60);
            } else {
                release();
                await settle();
                check(56);
                expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
                expect(plugin.settings.cacheMinutes.metadata).toBe(56 * 60);
            }
            panel.hide();
        } finally { Platform.isMobile = wasMobile; }
    });

it.each(['release', 'cancel', 'idle', 'other control', 'external reload'])(
    'settles a save from before Settings reopened during a mobile cache drag (%s)', async mode => {
        const wasMobile = Platform.isMobile;
        Platform.isMobile = true;
        try {
            const {field, plugin, panel, containerEl} = render(true);
            Object.assign(plugin, {settingTab: {refresh: () => panel.refresh()}});
            const gate = deferred<void>(), posters = 'Download posters for new titles';
            plugin.saveSettings.mockReturnValueOnce(gate.promise);
            const cache = () => field('Metadata cache') as HTMLInputElement;
            const old = cache();
            if (mode === 'other control') field(posters).click();
            else {
                old.valueAsNumber = 36;
                old.dispatchEvent(new Event('input'));
                old.dispatchEvent(new Event('change'));
            }
            expect(plugin.saveSettings).toHaveBeenCalledOnce();
            panel.hide();
            panel.display();
            const slider = cache();
            expect(slider).not.toBe(old);
            expect(slider.valueAsNumber).toBe(24);
            const pointer = (type: string) => slider.dispatchEvent(Object.assign(new Event(type),
                {pointerId: 5, pointerType: 'touch', isPrimary: true}));
            if (mode !== 'idle') {
                pointer('pointerdown');
                slider.valueAsNumber = 56;
                slider.dispatchEvent(new Event('input'));
            }
            if (mode === 'external reload') {
                plugin.settings = structuredClone(plugin.settings);
                plugin.settings.cacheMinutes.metadata = 12 * 60;
                panel.refresh();
            }
            gate.resolve();
            await settle();
            const check = (hours: number) => {
                expect(cache().valueAsNumber).toBe(hours);
                expect(cache().getAttribute('aria-valuetext')).toBe(hours + ' hours');
                expect(containerEl.querySelector('.library-cache-hours')?.textContent).toBe(hours + ' hours');
                expect(plugin.settings.cacheMinutes.metadata).toBe(hours * 60);
            };
            if (mode === 'idle') check(36);
            else if (mode === 'external reload') {
                slider.dispatchEvent(new Event('change'));
                await settle();
                check(12);
            } else {
                expect(cache() === slider).toBe(true);
                expect(slider.valueAsNumber).toBe(56);
                expect(slider.getAttribute('aria-valuetext')).toBe('56 hours');
                if (mode === 'other control') {
                    expect(plugin.settings.downloadNewPosters).toBe(true);
                    expect(field(posters).classList.contains('is-enabled')).toBe(true);
                }
                if (mode === 'cancel') {
                    pointer('pointercancel');
                    check(36);
                    slider.valueAsNumber = 56;
                } else pointer('pointerup');
                slider.dispatchEvent(new Event('change'));
                await settle();
                check(mode === 'cancel' ? 36 : 56);
            }
            expect(plugin.saveSettings).toHaveBeenCalledTimes(['release', 'other control'].includes(mode) ? 2 : 1);
            panel.hide();
        } finally { Platform.isMobile = wasMobile; }
    });

function dragCache(slider: HTMLInputElement, hours: number) {
    slider.dispatchEvent(Object.assign(new Event('pointerdown'), {pointerId: 3, pointerType: 'touch', isPrimary: true}));
    slider.valueAsNumber = hours;
    slider.dispatchEvent(new Event('input'));
}
function finishCache(slider: HTMLInputElement, cancel = false) {
    slider.dispatchEvent(Object.assign(new Event(cancel ? 'pointercancel' : 'pointerup'), {pointerId: 3}));
    slider.dispatchEvent(new Event('change'));
}

it.each(['idle', 'active', 'hidden', 'detached', 'changed model', 'desktop'])(
    'keeps only a live mobile metadata preview through host display (%s)', async mode => {
        const wasMobile = Platform.isMobile;
        Platform.isMobile = mode !== 'desktop';
        try {
            const {plugin, panel, field} = render(true);
            const original = field('Metadata cache') as HTMLInputElement;
            if (mode !== 'idle') dragCache(original, 58);
            if (mode === 'hidden') panel.hide();
            if (mode === 'detached') original.remove();
            if (mode === 'changed model') plugin.settings = structuredClone(plugin.settings);
            panel.display();
            expect(field('Metadata cache') === original).toBe(mode === 'active');
            finishCache(original);
            await settle();
            expect(plugin.saveSettings).toHaveBeenCalledTimes(mode === 'active' || mode === 'desktop' ? 1 : 0);
            panel.hide();
        } finally { Platform.isMobile = wasMobile; }
    });

it.each(['release before notice', 'release during load', 'release before readback', 'cancel third touch', 'keydown',
    'unrelated edit', 'divergence', 'three saves', 'second settled during load'])(
    'protects submitted mobile cache edits across confirmed notifications (%s)', async mode => {
        const wasMobile = Platform.isMobile;
        Platform.isMobile = true;
        vi.stubGlobal('crypto', webcrypto);
        const h = settingsReloadHarness();
        try {
            await h.reload();
            const {plugin, panel, field} = render(true, h.context);
            const model = plugin.settings, cache = () => field('Metadata cache') as HTMLInputElement;
            const current = cache(), first = deferred<void>(), published = deferred<void>();
            const wait = async () => {
                await Promise.allSettled(plugin.saveSettings.mock.results.map(result => result.value));
                await settle();
            };
            h.gate(1, first.promise);
            h.beforeProcess(() => published.resolve());
            dragCache(current, 37);
            finishCache(current);
            await published.promise;
            dragCache(current, 58);
            // Stop before the second transform so the notification still reads 37.
            const entered = deferred<void>(), proceed = deferred<void>(), process = h.adapter.process;
            vi.spyOn(h.adapter, 'process').mockImplementationOnce(async (path, transform) => {
                entered.resolve();
                await proceed.promise;
                return process(path, transform);
            });
            if (mode === 'release before readback') finishCache(current);
            first.resolve();
            await plugin.saveSettings.mock.results[0].value;
            await settle();
            const delayed = mode.endsWith('during load') ? h.deferLoad() : undefined;
            const notice = delayed && h.reload();
            if (delayed) await delayed.started.promise;
            if (mode !== 'release before readback') finishCache(current);
            await entered.promise;
            if (mode === 'divergence') h.externalText(JSON.stringify({...JSON.parse(h.disk()), other: 'external'}));
            if (mode === 'cancel third touch') { dragCache(current, 49); finishCache(current, true); }
            if (mode === 'keydown') current.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab'}));
            if (mode === 'unrelated edit') field('Download posters for new titles').click();
            if (mode === 'second settled during load') { proceed.resolve(); await wait(); }
            delayed?.release.resolve();
            await (notice ?? h.reload());
            panel.display(); // Obsidian refreshCurrentPage -> renderTab after the notification.
            const retained = plugin.settings === model && (mode === 'second settled during load' || cache() === current);
            proceed.resolve();
            await wait();
            const valid = mode !== 'divergence';
            expect(h.writes).toHaveLength(mode === 'unrelated edit' ? 3 : valid ? 2 : 1);
            expect(retained).toBe(valid);
            expect(plugin.settings.cacheMinutes.metadata).toBe((valid ? 58 : 37) * 60);
            if (mode === 'three saves' || mode === 'second settled during load') {
                const third = cache();
                dragCache(third, 62);
                await h.reload();
                panel.display();
                expect(plugin.settings === model).toBe(true);
                expect(cache() === third).toBe(true);
                finishCache(third);
                await wait();
                expect(h.writes).toHaveLength(3);
            }
            await h.reload();
            const expected = mode === 'three saves' || mode === 'second settled during load' ? 62 : valid ? 58 : 37;
            expect(cache().valueAsNumber).toBe(expected);
            expect(JSON.parse(h.disk()).cacheMinutes.metadata).toBe(expected * 60);
            if (mode === 'unrelated edit') expect(plugin.settings.downloadNewPosters).toBe(true);
            panel.hide();
        } finally {
            Platform.isMobile = wasMobile;
            await h.dispose();
        }
    });

it.each(['early notice', 'late notice', 'reopen', 'cancel', 'opaque change', 'sorted change', 'folder change',
    'replay', 'superseded', 'disconnected', 'interruption', 'failed load', 'no preview', 'moved slider',
    'model replaced', 'readback failure', 'unavailable digest', 'sorted notice first', 'overlapping reload', 'model diverged'])(
    'handles a real metadata save and settings snapshot during a mobile drag (%s)', async mode => {
        const wasMobile = Platform.isMobile;
        Platform.isMobile = true;
        vi.stubGlobal('crypto', mode === 'unavailable digest' ? {} : webcrypto);
        const h = settingsReloadHarness();
        try {
            await h.reload();
            const {plugin, panel, field, containerEl} = render(true, h.context);
            const model = plugin.settings, cache = () => field('Metadata cache') as HTMLInputElement;
            const gate = deferred<void>(), published = deferred<void>();
            h.gate(1, gate.promise);
            h.beforeProcess(() => published.resolve());
            if (mode === 'interruption') h.rejectAfter.add(1);
            if (mode === 'readback failure') h.failReadAt(1);
            dragCache(cache(), 37);
            finishCache(cache());
            await published.promise;
            if (mode === 'reopen') { panel.hide(); panel.display(); }
            const current = cache();
            if (mode !== 'no preview') dragCache(current, 58);
            if (mode === 'early notice') await h.reload();
            gate.resolve();
            await Promise.allSettled(plugin.saveSettings.mock.results.map(result => result.value));
            await settle();
            if (mode === 'opaque change') h.externalText(JSON.stringify({...JSON.parse(h.disk()), other: 'different'}));
            if (mode === 'sorted change') h.externalText(JSON.stringify({...JSON.parse(h.disk()), sorted: {'b.md': ['new']}}));
            if (mode === 'folder change') h.externalText(JSON.stringify({...JSON.parse(h.disk()), mediaFolders: {version: 1, paths: {movie: 'Movies'}}}));
            if (mode === 'disconnected') containerEl.remove();
            if (mode === 'moved slider') document.body.append(current);
            if (mode === 'model diverged') model.wishlistEnabled = !model.wishlistEnabled;
            if (mode === 'model replaced') h.context.settings = structuredClone(model);
            if (mode === 'sorted notice first') await h.reload(true);
            if (mode === 'overlapping reload') {
                const blocked = h.deferLoad(), first = h.reload();
                await blocked.started.promise;
                await h.reload();
                blocked.release.resolve();
                await first;
            }
            if (mode === 'superseded') { finishCache(current, true); dragCache(current, 45); }
            if (mode === 'no preview') dragCache(current, 58);
            if (mode === 'failed load') {
                h.context.loadData.mockRejectedValueOnce(Error('unreadable'));
                await expect(h.reload()).rejects.toThrow('unreadable');
            }
            if (!['early notice', 'interruption', 'readback failure', 'overlapping reload'].includes(mode)) await h.reload();
            if (mode === 'moved slider' || mode === 'disconnected') {
                finishCache(current);
                await settle();
                expect(h.writes).toHaveLength(1);
                expect(plugin.settings.cacheMinutes.metadata).toBe(37 * 60);
                panel.hide();
                return;
            }
            panel.display(); // Host redraw follows the plugin's notification callback.
            const retained = ['late notice', 'reopen', 'cancel', 'sorted notice first', 'no preview', 'superseded'].includes(mode);
            const next = mode === 'superseded' ? 45 : 58;
            if (retained || mode === 'replay') {
                expect(plugin.settings === model).toBe(true);
                expect(cache() === current).toBe(true);
                expect(current.valueAsNumber).toBe(next);
                expect(current.getAttribute('aria-valuetext')).toBe(next + ' hours');
                expect(plugin.settings.cacheMinutes.metadata).toBe(37 * 60);
                expect(h.context.mediaFolderSettings.readRevision()).toBeDefined();
                if (mode === 'replay') await h.reload();
            }
            if (retained) {
                finishCache(current, mode === 'cancel');
                await Promise.all(plugin.saveSettings.mock.results.map(result => result.value));
                await h.reload();
                expect(cache().valueAsNumber).toBe(mode === 'cancel' ? 37 : next);
                expect(JSON.parse(h.disk()).cacheMinutes.metadata).toBe((mode === 'cancel' ? 37 : next) * 60);
                expect(h.writes).toHaveLength(mode === 'cancel' ? 1 : 2);
            } else {
                expect(plugin.settings === model).toBe(false);
                expect(cache() === current).toBe(false);
                finishCache(current);
                await settle();
                expect(h.writes).toHaveLength(1);
                expect(plugin.settings.cacheMinutes.metadata).toBe(37 * 60);
                if (mode === 'sorted change') expect(plugin.settings.sorted).toEqual({'b.md': ['new']});
                if (mode === 'folder change') expect(plugin.settings.mediaFolders?.paths.movie).toBe('Movies');
            }
            panel.hide();
        } finally {
            Platform.isMobile = wasMobile;
            await h.dispose();
        }
    });

it('groups controls by task and keeps the whole panel bound to appearance and motion', async () => {
    const h = render();
    const {containerEl, plugin, panel} = h;
    expect([...containerEl.children].map(row => row.getAttribute('data-group') ?? row.querySelector('.library-disclosure-title')?.textContent))
        .toEqual(['Collections', 'Metadata services', 'Notes and logging', 'Customize', 'Appearance', 'Media pages', 'Header links', 'Jump to section', 'About']);
    const names = (group: string) => [...containerEl.querySelectorAll<HTMLElement>('[data-group="' + group + '"] [data-row]')].map(row => row.dataset.row);
    expect(names('Collections')).toEqual(['Media folders', 'Wishlist for books and games', 'Collection section commands', 'Checkup']);
    expect(names('Notes and logging')).toEqual(['Note templates', 'Markdown only for new media notes', 'Write letter grade in Markdown', 'Default finish date']);
    expect(names('Media pages')).toEqual(['Plain view for media notes', 'Automatic headers and widgets', 'Always show titles in headers', 'Link status dots in Live Preview', 'Interactive Library blocks']);
    expect(names('Appearance')).toEqual(['Folio appearance', 'No animations']);
    expect(plugin.folioAppearance.bind).toHaveBeenCalledWith(containerEl);
    expect(containerEl.hasAttribute('data-library-settings')).toBe(true);
    expect(containerEl.querySelector('[data-library-settings]')).toBeNull();
    expect(containerEl.querySelector('[data-library-action="choose-media-folders"]')?.textContent).toBe('Choose folders…');
    h.rows.get('Checkup')!.controlEl.querySelector('button')!.click();
    expect(plugin.openCheckup).toHaveBeenCalledOnce();
    expect(plugin.saveSettings).not.toHaveBeenCalled();
    const slider = h.field('Metadata cache') as HTMLInputElement;
    expect(slider.getAttribute('aria-valuetext')).toBe('24 hours');
    slider.value = '1';
    slider.dispatchEvent(new Event('input'));
    expect(slider.getAttribute('aria-valuetext')).toBe('1 hour');
    expect(containerEl.querySelector('.library-cache-hours')?.textContent).toBe('1 hour');
    slider.dispatchEvent(new Event('change'));
    await settle();
    expect(plugin.settings.cacheMinutes.metadata).toBe(60);
    panel.hide();
    expect(containerEl.hasAttribute('data-library-settings')).toBe(false);
    expect(h.mock.writes).toEqual([]);
});

it('lets the grade be configured separately without changing either Markdown mode or writing a note', async () => {
    const h = render(), label = 'Write letter grade in Markdown';
    expect(h.field(label).classList.contains('is-enabled')).toBe(true);
    expect(h.plugin.saveSettings).not.toHaveBeenCalled();
    h.field(label).click();
    await settle();
    expect(h.plugin.settings.writeMarkdownGrade).toBe(false);
    expect(h.plugin.settings.markdownOnlyNewNotes).toBe(false);
    expect(h.plugin.settings.plainMarkdown).toBe(false);
    h.panel.refresh();
    expect(h.field(label).classList.contains('is-enabled')).toBe(false);
    h.field(label).click();
    await settle();
    expect(h.plugin.settings.writeMarkdownGrade).toBe(true);
    expect(h.plugin.saveSettings).toHaveBeenCalledTimes(2);
    expect(h.mock.writes).toEqual([]);
});

it('preserves independent disclosures, collection, page type, scroll and current focus on rebuild', async () => {
    const h = render();
    for (const id of ['links', 'jump']) {
        expect(h.details(id).open).toBe(false);
        h.summary(id).click();
    }
    h.choose('Show links for', 'book');
    h.choose('Page type', 'game');
    h.field('Goodreads for Books').focus();
    h.scroller.scrollTop = 823;
    h.panel.refresh();
    expect(h.details('links').open && h.details('jump').open).toBe(true);
    expect(document.activeElement).toBe(h.field('Goodreads for Books'));
    expect((h.field('Page type') as HTMLSelectElement).value).toBe('game');
    expect(h.scroller.scrollTop).toBe(823);
    expect(h.plugin.saveSettings).not.toHaveBeenCalled();
    const gate = deferred<void>();
    h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
    h.field('Goodreads for Books').click();
    h.summary('links').click();
    h.summary('links').focus();
    gate.resolve();
    await settle();
    h.panel.refresh();
    expect(document.activeElement).toBe(h.summary('links'));
    expect(h.details('links').open).toBe(false);
    expect(h.details('jump').open).toBe(true);
    const outside = document.body.createEl('button');
    outside.focus();
    h.panel.refresh();
    expect(document.activeElement).toBe(outside);
    expect(h.scroller.scrollTop).toBe(823);
    h.panel.hide();
});

it('updates hints only after confirmation and keeps underlying switches editable', async () => {
    const h = render(), gate = deferred<void>();
    const title = () => h.rows.get('Always show titles in headers')!.desc;
    const plain = () => h.rows.get('Plain view for media notes')!.desc;
    const note = 'Shown when headers are on.';
    h.plugin.saveSettings.mockReturnValueOnce(gate.promise);
    h.field('Automatic headers and widgets').click();
    expect(title()).not.toContain(note);
    gate.resolve();
    await settle();
    expect(title()).toContain(note);
    expect(h.summary('links').textContent).toContain(note);
    h.field('Plain view for media notes').click();
    await settle();
    expect(plain()).toContain('Your choices below are saved.');
    expect(title()).not.toContain(note);
    expect(h.summary('links').textContent).not.toContain(note);
    h.field('Always show titles in headers').click();
    await settle();
    expect(h.plugin.settings).toMatchObject({productionHeader: false, plainMarkdown: true, showMediaTitles: false, renderBlocks: true});
    h.field('Plain view for media notes').click();
    await settle();
    expect(title()).toContain(note);
    expect(h.mock.writes).toEqual([]);
    h.panel.hide();
});

it.each([['links', 'Link style'], ['jump', 'Page type']])('returns only plain Shift+Tab on the first %s select to its own open summary', (id, label) => {
    const addOption = DropdownComponent.prototype.addOption;
    vi.spyOn(DropdownComponent.prototype, 'addOption').mockImplementation(function (this: DropdownComponent, key, text) {
        if (!this.selectEl.options.length && this.selectEl.closest('details')) {
            const measure = document.createElement('select');
            measure.className = 'is-measuring';
            this.selectEl.before(measure);
        }
        return addOption.call(this, key, text);
    });
    const h = render();
    h.summary('links').click();
    h.summary('jump').click();
    const first = h.field(label), summary = h.summary(id);
    const press = (target: HTMLElement, modifiers: KeyboardEventInit = {}) => target.dispatchEvent(
        new KeyboardEvent('keydown', {key: 'Tab', shiftKey: true, bubbles: true, cancelable: true, ...modifiers}));
    first.focus();
    for (const modifiers of [{shiftKey: false}, {ctrlKey: true}, {altKey: true}, {metaKey: true}, {key: 'Enter'}]) {
        expect(press(first, modifiers)).toBe(true);
        expect(document.activeElement).toBe(first);
    }
    expect(press(first)).toBe(false);
    expect(document.activeElement).toBe(summary);
    expect(press(summary)).toBe(true);
    expect(press(summary, {shiftKey: false})).toBe(true);
    expect(h.details(id).open).toBe(true);
    const second = id === 'links' ? h.field('Show links for') : h.details(id).querySelector<HTMLElement>('[data-layout-control=up]')!;
    second.focus();
    expect(press(second)).toBe(true);
    expect(document.activeElement).toBe(second);
    const measures = h.details(id).querySelectorAll<HTMLSelectElement>('select.is-measuring');
    expect(measures.length).toBe(id === 'links' ? 2 : 1);
    for (const measure of measures) expect(measure.tabIndex).toBe(-1);
    h.details(id).open = false;
    expect(press(first)).toBe(true);
    expect(h.plugin.saveSettings).not.toHaveBeenCalled();
    h.panel.hide();
});

function forwardTab(target: HTMLElement, options: KeyboardEventInit = {}, canceled = false) {
    const event = new KeyboardEvent('keydown', {key: 'Tab', bubbles: true, cancelable: true, ...options});
    if (canceled) event.preventDefault();
    target.dispatchEvent(event);
    return event;
}

function mockSummaryVisibility(summary: HTMLElement, visible = true) {
    // jsdom has no layout boxes. Supply the visibility result, keeping normal DOM focus semantics.
    Object.defineProperty(summary, 'checkVisibility', {configurable: true, value: () => visible});
}

it.each([false, true])('moves forward Tab from Interactive Library blocks to Header links when open is %s', open => {
    const h = render();
    h.details('links').open = open;
    h.choose('Show links for', 'book');
    h.panel.refresh();
    const blocks = h.field('Interactive Library blocks'), links = h.summary('links');
    mockSummaryVisibility(links);
    const bubbled = vi.fn();
    h.containerEl.addEventListener('keydown', bubbled);
    blocks.focus();
    expect(document.activeElement).toBe(blocks);

    expect(forwardTab(blocks).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(links);
    expect(bubbled).not.toHaveBeenCalled();
    expect(h.details('links').open).toBe(open);
    expect((h.field('Show links for') as HTMLSelectElement).value).toBe('book');
    expect(h.plugin.saveSettings).not.toHaveBeenCalled();
    h.panel.hide();
});

it('leaves forward Tab alone unless the current visible Header links summary takes focus', () => {
    const h = render(), blocks = h.field('Interactive Library blocks'), links = h.summary('links');
    const other = h.field('Always show titles in headers');
    const jump = h.summary('jump');
    mockSummaryVisibility(links);
    mockSummaryVisibility(jump);
    const bubbled = vi.fn();
    h.containerEl.addEventListener('keydown', bubbled);
    blocks.focus();
    for (const options of [{shiftKey: true}, {ctrlKey: true}, {altKey: true}, {metaKey: true}, {key: ' '}]) {
        expect(forwardTab(blocks, options).defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(blocks);
    }
    expect(forwardTab(blocks, {}, true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(blocks);
    other.focus();
    expect(forwardTab(other).defaultPrevented).toBe(false);
    expect(forwardTab(blocks).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(other);

    blocks.focus();
    mockSummaryVisibility(links, false);
    expect(forwardTab(blocks).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(blocks);

    mockSummaryVisibility(links);
    const focus = vi.spyOn(links, 'focus').mockImplementation(() => {});
    expect(forwardTab(blocks).defaultPrevented).toBe(false);
    expect(focus).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(blocks);
    focus.mockRestore();

    document.body.append(h.details('links'));
    expect(forwardTab(blocks).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(blocks);
    expect(bubbled).toHaveBeenCalledTimes(11);
    expect(h.plugin.saveSettings).not.toHaveBeenCalled();
    h.panel.hide();
});

it('opens only the still-current native search result after the editor loads', async () => {
    const editor = await import('../src/movie-custom-editor');
    const open = vi.spyOn(editor, 'openMovieCustomization').mockImplementation(() => {});
    const original = Setting.prototype.addText;
    vi.spyOn(Setting.prototype, 'addText').mockImplementation(function (this: Setting, build) {
        return original.call(this, control => build(Object.assign(control, {inputEl: this.controlEl.createEl('input')})));
    });
    const {plugin, mock, field, containerEl} = render();
    Object.assign(plugin, {app:mock.app});
    const input = field('Find a setting') as HTMLInputElement;
    input.value = 'book status queue';
    input.focus();
    await vi.dynamicImportSettled();
    const choose = () => containerEl.querySelector<HTMLButtonElement>('.library-customization-results button')!.click();
    choose();
    input.value = 'game status queue';
    input.dispatchEvent(new Event('input'));
    await vi.dynamicImportSettled();
    expect(open).not.toHaveBeenCalled();
    choose();
    await vi.dynamicImportSettled();
    expect(open).toHaveBeenCalledExactlyOnceWith(plugin, 'status', input, 'game', {kind:'game',area:'status',focus:'label-Queue'});
});
