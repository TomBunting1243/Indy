import './quick-sheet-dom-mock';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom, Notice} from './obsidian-mock';
import {openOneAtATime, type SheetStep, type Undo} from '../src/one-at-a-time';
import {clearRecentChanges, recentChanges, undoRecent, undoToast, QueueMoveInProgress} from '../src/undo-toast';

installObsidianDom();
function deferred<T>() {
    let resolve!: (value: T) => void, reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => {resolve = yes; reject = no;});
    return {promise, resolve, reject};
}
const flush = async () => {for (let i = 0; i < 20; i++) await Promise.resolve();};
const close = () => document.querySelector('.library-one-at-a-time')?.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
beforeEach(() => {
    document.body.classList.add('is-mobile');
    document.documentElement.setAttribute('data-library-reduced-motion', '');
    Notice.shown.length = 0;
});
afterEach(() => {
    close();
    clearRecentChanges();
    document.body.classList.remove('is-mobile');
    document.documentElement.removeAttribute('data-library-reduced-motion');
    document.body.replaceChildren();
    vi.useRealTimers();
});

function queue(options: {recent?: boolean; fenceAnswers?: boolean; active?: () => boolean} = {}) {
    let step!: SheetStep;
    openOneAtATime(createMockApp().app, {
        ...options, heading: 'Sort', items: ['First', 'Second'], key: value => value, identity: title => ({title, icon: 'film'}),
        render: (_, body, controls) => {step = controls; body.createEl('input');},
        doneText: 'Caught up', again: () => ({text: 'Go through skipped', items: ['First']}),
    });
    const root = document.querySelector<HTMLElement>('.library-one-at-a-time')!;
    return {root, step: () => step, receipt: () => root.querySelector<HTMLElement>('.library-one-receipt')};
}

const nativeButtons = new Map<string, () => void>();
function enableNative() {
    Object.defineProperty(Notice.prototype, 'addButton', {configurable: true, value(this: Notice, text: string, press: () => void) {
        nativeButtons.set(text, () => {this.hide(); press();});
    }});
}
afterEach(() => {
    nativeButtons.clear();
    Reflect.deleteProperty(Notice.prototype, 'addButton');
});

describe.each(['legacy', 'native'])('%s notices', route => {
    beforeEach(() => {if (route === 'native') enableNative();});

    it('keeps one real Undo outside redraws, leaves focus alone and restores the title once', async () => {
        const q = queue(), undo = vi.fn();
        q.step().commit('First · Skipped', [async () => undo]);
        const field = q.root.querySelector('input')!;
        field.focus();
        const content = field.closest('.library-finish')!;
        content.scrollTop = 74;
        await flush();
        expect(content.scrollTop).toBe(74);
        expect(document.activeElement).toBe(field);
        const receipt = q.receipt()!;
        expect(receipt.getAttribute('role')).toBe('status');
        expect(receipt.closest('.library-one-page,.library-finish-actions')).toBeNull();
        expect(Notice.shown).toHaveLength(0);
        q.step().skip();
        expect(q.receipt()).toBe(receipt);
        expect(q.root.querySelector('.library-finish-actions')?.textContent).toBe('Go through skippedDone');
        const button = receipt.querySelector('button')!;
        button.click(); button.click();
        await flush();
        expect(undo).toHaveBeenCalledOnce();
        expect(q.root.querySelector('h3')?.textContent).toBe('First');
        expect(receipt.textContent).toBe('Undone');
        expect(recentChanges()).toHaveLength(0);
    });

    it('reveals the new receipt on an already scrolled queue without taking focus or shortening the item label', async () => {
        const q = queue(), content = q.root.querySelector('.library-finish')!;
        const label = 'Waiting for ' + 'a long title '.repeat(18) + '· Skipped';
        content.scrollTop = 100;
        q.step().commit(label, [async () => vi.fn<Undo>()]);
        await flush();
        expect(content.scrollTop).toBe(0);
        expect(q.receipt()?.querySelector('.library-toast-label')?.textContent).toBe(label);
        expect(q.receipt()?.contains(document.activeElement)).toBe(false);
        expect(q.root.querySelector('h3')?.textContent).toBe('Second');
    });

    it('retires the button on close but preserves independent Recent changes and normal later feedback', async () => {
        const q = queue(), a = vi.fn(), b = vi.fn();
        q.step().commit('First', [async () => a]); await flush();
        q.step().attempt('Second', async () => b); await flush();
        expect(q.root.querySelectorAll('.library-one-receipt')).toHaveLength(1);
        const button = q.receipt()!.querySelector('button')!;
        close(); button.click(); await flush();
        expect(q.receipt()).toBeNull();
        expect(b).not.toHaveBeenCalled();
        expect(recentChanges().map(entry => entry.label)).toEqual(['Second', 'First']);
        for (const entry of recentChanges()) await undoRecent(entry.id);
        expect(a).toHaveBeenCalledOnce();
        expect(b).toHaveBeenCalledOnce();
        expect(Notice.shown.map(n => n.message)).toEqual(['Undid Second', 'Undid First']);
    });

    it.each([{recent: true, fenceAnswers: false}, {recent: false, fenceAnswers: false}, {recent: true, fenceAnswers: true}])(
        'keeps a late answer off the next sheet with original eligibility %o', async options => {
            const q = queue(options), pending = deferred<Undo>();
            q.step().commit('Late', [() => pending.promise]);
            close();
            const other = undoToast('Unrelated');
            const hide = vi.spyOn(other, 'hide');
            pending.resolve(vi.fn()); await flush();
            expect(hide).not.toHaveBeenCalled();
            expect(Notice.shown.map(n => n.message)).toEqual(['Unrelated']);
            expect(recentChanges()).toHaveLength(options.recent && !options.fenceAnswers ? 1 : 0);
        });

    it('reports a failed in-flight Undo after dismissal without reopening the sheet', async () => {
        const q = queue(), pending = deferred<void>();
        q.step().commit('First', [async () => () => pending.promise]); await flush();
        q.receipt()!.querySelector('button')!.click();
        close(); pending.reject(Error('failure')); await flush();
        expect(Notice.shown).toHaveLength(1);
        expect(Notice.shown[0].message).toMatch(/undo/i);
        expect(q.root.isConnected).toBe(false);
    });

    it('expires the local receipt without reviving an expired runtime through Recent changes', async () => {
        vi.useFakeTimers();
        let active = true;
        const q = queue({active: () => active}), undo = vi.fn();
        q.step().commit('Saved', [async () => undo]); await flush();
        expect(q.receipt()).not.toBeNull();
        await vi.advanceTimersByTimeAsync(8000);
        expect(q.receipt()).toBeNull();
        expect(recentChanges()).toHaveLength(1);
        active = false;
        await undoRecent(recentChanges()[0].id);
        expect(undo).not.toHaveBeenCalled();
        expect(Notice.shown).toHaveLength(0);
    });

    it('uses ordinary notices on desktop', async () => {
        document.body.classList.remove('is-mobile');
        const q = queue();
        q.step().commit('Saved', [async () => vi.fn<Undo>()]); await flush();
        expect(q.receipt()).toBeNull();
        expect(Notice.shown.map(n => n.message)).toEqual(['Saved']);
        expect(nativeButtons.has('Undo')).toBe(route === 'native');
    });
});

it('keeps failure feedback if the original sheet closes mid-attempt, then retries only through history', async () => {
    enableNative();
    const q = queue(), pending = deferred<void>(), error = new QueueMoveInProgress();
    const run = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
    q.step().commit('First', [async () => run]); await flush();
    const button = q.receipt()?.querySelector('button');
    // Exercise whichever control is actually offered, including the old native path.
    if (button) button.click(); else nativeButtons.get('Undo')!();
    expect(run).toHaveBeenCalledOnce();
    close();
    Notice.shown.length = 0;
    pending.reject(error); await flush();
    expect(Notice.shown.map(n => n.message)).toEqual([error.message]);
    expect(recentChanges()[0]).toMatchObject({busy: false, stale: false});
    await undoRecent(recentChanges()[0].id);
    expect(run).toHaveBeenCalledTimes(2);
    expect(Notice.shown.map(n => n.message)).toEqual([error.message, 'Undid First']);
    expect(q.receipt()).toBeNull();
});

it('routes expired history failure to a fresh notice and leaves the old control retired', async () => {
    enableNative();
    vi.useFakeTimers();
    const q = queue(), run = vi.fn().mockRejectedValue(Error('Undo unavailable'));
    q.step().commit('Saved', [async () => run]); await flush();
    const button = q.receipt()!.querySelector('button')!;
    await vi.advanceTimersByTimeAsync(8000);
    button.click();
    expect(run).not.toHaveBeenCalled();
    await undoRecent(recentChanges()[0].id);
    expect(run).toHaveBeenCalledOnce();
    expect(recentChanges()[0].stale).toBe(true);
    expect(Notice.shown.map(n => n.message)).toEqual(['Undo unavailable']);
    expect(q.receipt()).toBeNull();
});
