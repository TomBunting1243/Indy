import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Component, createMockApp, installObsidianDom} from './obsidian-mock';
import {HiddenStore} from '../src/hidden-store';
import type {TitleWikipediaTarget} from '../src/title-wikipedia-row';

vi.mock('../src/providers/cache', () => ({IndexedDbProviderCache: class {
    async get() {return null;}
    async set() {}
}}));
beforeEach(() => {installObsidianDom();vi.stubGlobal('indexedDB', {});});
afterEach(() => {document.body.replaceChildren();vi.unstubAllGlobals();});

let serial = 0;
async function open(failOnce = false, pending?: (root: HTMLDetailsElement) => void, pointer = false, mobile = false) {
    const {mountTitleWikipediaBody} = await import('../src/title-wikipedia-view');
    const m = createMockApp(), scope = new Component();
    const title = 'Film' + ++serial, file = m.addFile(title + '.md', '');
    const pane = document.body.createDiv({cls: 'workspace-leaf'}), root = pane.createEl('details');
    root.open = true;
    const summary = root.createEl('summary', {text: 'From Wikipedia'});
    const target: TitleWikipediaTarget = {path: file.path, kind: 'movie', original: () => true, current: () => true};
    let finish!: () => void;
    const gate = new Promise<void>(resolve => {finish = resolve;});
    const request = vi.fn(async (url: string) => {
        if (url.includes('action=query')) return {query: {pages: [{title, extract: 'Book adaptation.'}]}};
        if (failOnce) {failOnce = false;throw Error('Unavailable');}
        await gate;
        return {parse: {title, text: '<p>Introduction.</p><h2>Plot</h2><p>Spoiler.</p><h2>Production</h2><p>Filming.</p>'}};
    });
    const write = vi.fn(), store = new HiddenStore({read: () => ({}), write});
    scope.load();
    mountTitleWikipediaBody(root, file as never, {app: m.app, request, store, kindOf: () => 'movie',
        providers: () => null, isMobile: () => mobile}, scope as never, 'https://en.wikipedia.org/wiki/' + title, target);
    const button = (label: string) => [...root.querySelectorAll('button')].find(el => el.textContent === label)!;
    await vi.waitFor(() => expect(button('Choose sections…')).toBeTruthy());
    const choose = button('Choose sections…');
    if (!pointer) choose.focus();
    choose.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: pointer ? 1 : 0}));
    if (pending) {
        expect(root.querySelector('.library-title-wiki-loading')).toBeTruthy();
        pending(root);
    }
    finish();
    await vi.waitFor(() => expect(button('Cancel')).toBeTruthy());
    return {root, summary, button, scope, request, write, writes: m.writes};
}

it.each(['other pane', 'transient focus', 'moved widget', 'collapsed', 'pointer elsewhere', 'keyboard', 'pointer'])(
    'respects intervening focus during a deferred article request (%s)', async mode => {
        const other = document.body.createDiv({cls: 'workspace-leaf'}), field = other.createEl('input');
        const {root, scope, request, writes} = await open(false, loading => {
            if (mode === 'other pane' || mode === 'transient focus') field.focus();
            if (mode === 'transient focus') field.remove();
            if (mode === 'moved widget') other.append(loading);
            if (mode === 'collapsed') loading.open = false;
            if (mode === 'pointer elsewhere') other.dispatchEvent(new Event('pointerdown', {bubbles: true}));
        }, mode === 'pointer');
        const first = root.querySelector('input:not(:disabled)');
        expect(first).toBeTruthy();
        expect(document.activeElement === first).toBe(mode === 'keyboard' || mode === 'pointer');
        if (mode === 'other pane') expect(document.activeElement === field).toBe(true);
        expect(request).toHaveBeenCalledTimes(2);
        expect(writes).toEqual([]);
        scope.unload();
    });

it('scopes the kit to the article body and preserves selection, preview and the single primary action', async () => {
    const {root, summary, button, scope, writes} = await open();
    expect(summary.querySelector('.library-title-wiki-options')!.closest('.library-kit')).toBeNull();
    const body = root.querySelector('.library-title-wiki-body.library-kit')!;
    expect(body).toBeTruthy();
    expect([...body.querySelectorAll('.fd-actions .fd-btn--link')].map(el => el.textContent)).toEqual(['Select all, including spoilers', 'Clear']);
    expect([...body.querySelectorAll('.fd-btn--primary')]).toEqual([button('Keep in note')]);
    expect(button('Preview').classList.contains('fd-btn--secondary')).toBe(true);
    expect(button('Cancel').classList.contains('fd-btn--quiet')).toBe(true);
    expect(document.activeElement).toBe(body.querySelector('input'));
    expect([...body.querySelectorAll('input')].map(el => el.checked)).toEqual([true, false, true]);
    button('Preview').click();
    expect(body.querySelector('.library-title-wiki-preview')!.textContent).not.toContain('Spoiler.');
    button('Clear').click();
    expect(button('Preview').disabled && button('Keep in note').disabled).toBe(true);
    button('Select all, including spoilers').click();
    expect(button('Keep in note').disabled).toBe(false);
    expect(writes).toEqual([]);
    scope.unload();
});

it.each(['keyboard', 'pointer', 'other pane', 'retired'])('restores focus only on current keyboard Cancel (%s)', async mode => {
    const {root, button, scope, writes} = await open();
    const cancel = button('Cancel');
    if (mode === 'other pane') document.body.createDiv({cls: 'workspace-leaf'}).append(root);
    if (mode === 'retired') scope.unload();
    cancel.focus();
    cancel.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: mode === 'pointer' ? 1 : 0}));
    const choose = button('Choose sections…');
    expect(!!choose).toBe(mode !== 'retired');
    expect(document.activeElement === choose).toBe(mode === 'keyboard');
    expect(writes).toEqual([]);
    scope.unload();
});

it('returns focus after keyboard Cancel on a failed full article without retrying or writing', async () => {
    const {button, scope, request, write, writes} = await open(true);
    expect(button('Try again')).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(2);
    const cancel = button('Cancel');
    cancel.focus();
    expect(document.activeElement).toBe(cancel);
    // The DOM harness needs the zero-detail click a keyboard activation generates.
    cancel.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 0}));
    expect(button('Try again')).toBeUndefined();
    expect(button('Choose sections…')).toBeTruthy();
    expect(document.activeElement === button('Choose sections…')).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
    expect(write).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    scope.unload();
});

it('groups full article retry and quiet Cancel and retries only on request', async () => {
    const {button, scope, request} = await open(true);
    const retry = button('Try again');
    expect(retry.parentElement!.classList.contains('fd-actions')).toBe(true);
    expect(button('Cancel').parentElement).toBe(retry.parentElement);
    expect(button('Cancel').classList.contains('fd-btn--quiet')).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
    retry.click();
    await vi.waitFor(() => expect(button('Preview')).toBeTruthy());
    expect(request).toHaveBeenCalledTimes(3);
    scope.unload();
});

it.each([
    {mode: 'keyboard', top: -600, cancelTop: 500, expected: 700},
    {mode: 'pointer', top: -832, cancelTop: 500, expected: 468},
    {mode: 'visible', top: 160, cancelTop: 500, expected: 1800},
    {mode: 'outline clipped', top: 82, cancelTop: 500, expected: 1382},
    {mode: 'bottom clamp', top: 820, cancelTop: 710, expected: 1948},
    {mode: 'top clamp', top: -600, cancelTop: 55, expected: 1116},
    {mode: 'Live Preview', top: -600, cancelTop: 500, expected: 1800},
    {mode: 'focus transferred', top: -600, cancelTop: 500, expected: 1800},
    {mode: 'pane moved', top: -600, cancelTop: 500, expected: 1800},
])('restores a long chooser only in the owning Reading pane ($mode)', async ({mode, top, cancelTop, expected}) => {
    const {root, button, scope, request, write, writes} = await open();
    const leaf = root.parentElement!, pane = leaf.createDiv({cls: mode === 'Live Preview' ? 'cm-scroller' : 'markdown-preview-view'});
    pane.append(root);
    if (mode === 'pane moved') document.body.createDiv({cls: 'workspace-leaf'}).append(pane);
    const outside = document.body.createEl('input'), cancel = button('Cancel');
    const rect = (y: number, height = 44) => new DOMRect(0, y, 180, height);
    pane.getBoundingClientRect = () => rect(80, 640);
    pane.scrollTop = 1800;pane.scrollLeft = 27;
    const original = HTMLElement.prototype.getBoundingClientRect;
    const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this === cancel && this.isConnected) return rect(cancelTop);
        if (this.classList.contains('library-title-wiki-choose')) return rect(top);
        return original.call(this);
    });
    try {
        cancel.focus();
        if (mode === 'focus transferred') root.addEventListener('focusin', () => outside.focus(), {once: true});
        cancel.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: mode === 'pointer' ? 1 : 0}));
        expect(pane.scrollTop).toBe(expected);
        expect(pane.scrollLeft).toBe(27);
        expect(document.activeElement === button('Choose sections…')).toBe(!['pointer', 'focus transferred', 'pane moved'].includes(mode));
        if (mode === 'focus transferred') expect(document.activeElement === outside).toBe(true);
        expect(request).toHaveBeenCalledTimes(2);
        expect(write).not.toHaveBeenCalled();
        expect(writes).toEqual([]);
    } finally {
        bounds.mockRestore();
        scope.unload();
    }
});


it.each([
    {mode: 'returning navigation', top: -832, expected: 572},
    {mode: 'visible', top: 520, expected: 1800},
    {mode: 'ring clipped', top: 94, expected: 1498},
    {mode: 'visible navigation', top: 663, expected: 2113},
    {mode: 'other overlay', top: 663, expected: 1800},
    {mode: 'obstructed landing', top: -832, expected: 1800},
    {mode: 'pointer', top: -832, expected: 322},
    {mode: 'Live Preview', top: -832, expected: 1800},
])('keeps mobile Reading keyboard return clear of floating navigation ($mode)', async ({mode, top, expected}) => {
    const {root, button, scope, request, writes} = await open(false, undefined, mode === 'pointer', true);
    const pane = root.parentElement!.createDiv({cls: mode === 'Live Preview' ? 'cm-scroller' : 'markdown-preview-view'});
    pane.append(root);
    const cancel = button('Cancel');
    document.body.classList.add('is-floating-nav', 'is-mobile');
    const rect = (y: number, height = 44) => new DOMRect(20, y, 280, height);
    pane.getBoundingClientRect = () => rect(40, 700);
    pane.scrollTop = 1800;
    pane.scrollLeft = 13;
    const bar = document.body.createDiv({cls: mode === 'visible navigation' ? 'mobile-navbar' : 'unrelated-overlay'});
    bar.getBoundingClientRect = () => rect(648, 60);
    const original = HTMLElement.prototype.getBoundingClientRect;
    const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this === cancel) return rect(646);
        if (this.classList.contains('library-title-wiki-choose')) return rect(top);
        return original.call(this);
    });
    // Visible page spans 96–740. With the navbar present, it ends at 648.
    vi.stubGlobal('visualViewport', {offsetTop: 96, height: 644});
    const previous = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    Object.defineProperty(document, 'elementFromPoint', {configurable: true, value: (_: number, y: number) => {
        if (mode === 'obstructed landing' || (['visible navigation', 'other overlay'].includes(mode) && y >= 648)) return bar;
        return y >= top && y <= top + 44 ? button('Choose sections…') : pane;
    }});
    try {
        cancel.focus();
        cancel.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: mode === 'pointer' ? 1 : 0}));
        expect(pane.scrollTop).toBe(expected);
        expect(pane.scrollLeft).toBe(13);
        expect(document.activeElement === button('Choose sections…')).toBe(mode !== 'pointer');
        expect(request).toHaveBeenCalledTimes(2);
        expect(writes).toEqual([]);
    } finally {
        bounds.mockRestore();
        if (previous) Object.defineProperty(document, 'elementFromPoint', previous);
        else Reflect.deleteProperty(document, 'elementFromPoint');
        document.body.classList.remove('is-floating-nav', 'is-mobile');
        scope.unload();
    }
});
