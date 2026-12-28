import './quick-sheet-dom-mock';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom, Notice} from './obsidian-mock';
import {openRecentChanges, renderRecentRows, type RecentChangesSheet} from '../src/recent-changes';
import {clearRecentChanges, recentChanges, undoLast, undoToast, undoRecent, QueueMoveInProgress} from '../src/undo-toast';
import {NoteFeedback, undoFailure} from '../src/undo-feedback';
import {connectLibraryMotion} from '../src/motion-preference';

installObsidianDom();
const flush = async () => {for (let i = 0; i < 12; i++) await Promise.resolve();};
let sheet: RecentChangesSheet;
beforeEach(() => {
    document.body.classList.add('is-mobile');
    document.documentElement.setAttribute('data-library-reduced-motion', '');
    Notice.shown.length = 0;
});
afterEach(() => {
    sheet?.close();
    clearRecentChanges();
    document.body.classList.remove('is-mobile');
    document.documentElement.removeAttribute('data-library-reduced-motion');
    document.body.replaceChildren();
});

function record(label: string, action: () => unknown, expired: boolean, active = () => true) {
    const containerEl = document.body.createDiv({cls: 'notice'});
    const messageEl = containerEl.createDiv();
    const host = {containerEl, messageEl, setMessage: vi.fn(), hide: () => containerEl.remove()};
    const toast = undoToast(label, action, 'Undo', {host, active});
    if (expired) toast.hide();
    return {...host, receipt: toast.host};
}
const open = () => {sheet = openRecentChanges(createMockApp().app);};
const status = () => sheet.contentEl.querySelector<HTMLElement>('.library-recent-status')!;
const undo = () => sheet.contentEl.querySelector<HTMLButtonElement>('button.library-recent-undo')!;

it.each(['animationend', 'animationcancel'])('lets the check finish on its own %s after the 400ms CSS duration', async type => {
    document.documentElement.removeAttribute('data-library-reduced-motion');
    vi.useFakeTimers();
    try {
        record('Latest', vi.fn(), true);
        open(); undo().click(); await flush();
        const check = status().querySelector('[data-icon="check"]')!;
        // The mock icon only supplies the data attribute.
        const svg = check.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
        const event = (animationName: string) => Object.assign(new Event(type, {bubbles: true}), {animationName});
        svg.dispatchEvent(event('other'));
        check.dispatchEvent(event('library-saved-check'));
        vi.advanceTimersByTime(430);
        expect(check.classList.contains('library-recent-settling')).toBe(true);
        svg.dispatchEvent(event('library-saved-check'));
        expect(check.classList.contains('library-recent-settling')).toBe(false);
        expect(svg.isConnected).toBe(true);
        expect(status().textContent).toBe('Undid Latest');
    } finally {sheet.close(); vi.useRealTimers();}
});

it('settles a replaced or closed check and uses a late fallback if no animation event arrives', async () => {
    document.documentElement.removeAttribute('data-library-reduced-motion');
    vi.useFakeTimers();
    try {
        for (const label of ['First', 'Second', 'Third']) record(label, vi.fn(), true);
        open();
        const run = async () => {
            sheet.contentEl.querySelector<HTMLButtonElement>('.library-recent-row:not(.is-leaving) button')!.click();
            await flush();
            return status().querySelector('.library-recent-settling')!;
        };
        const first = await run();
        const next = await run();
        expect(first.classList.contains('library-recent-settling')).toBe(false);
        vi.advanceTimersByTime(600);
        expect(next.classList.contains('library-recent-settling')).toBe(false);
        const last = await run();
        sheet.close();
        expect(last.classList.contains('library-recent-settling')).toBe(false);
    } finally {sheet.close(); vi.useRealTimers();}
});

it('settles only the existing successful check once, including when motion is disabled mid-effect', async () => {
    const motion = connectLibraryMotion({}, {containerEl: document.body, iterateAllLeaves: vi.fn(), on: vi.fn(), offref: vi.fn()} as never);
    try {
        record('Earlier', vi.fn(), true);
        record('Latest', vi.fn(), true);
        open(); undo().click(); await flush();
        const check = status().querySelector('[data-icon="check"]')!;
        expect(check.classList.contains('library-recent-settling')).toBe(true);
        motion.choose(true);
        expect(check.classList.contains('library-recent-settling')).toBe(false);
        motion.choose(false);
        record('Another', vi.fn(), true);
        expect(status().querySelector('[data-icon="check"]')).toBe(check);
        expect(check.classList.contains('library-recent-settling')).toBe(false);
    } finally {motion.dispose();}
});

for (const expired of [false, true]) {
    const route = expired ? 'expired receipt' : 'active receipt';
    it('reports the complete last-row label once and keeps the other Undo usable · ' + route, async () => {
        const prior = vi.fn(), latest = vi.fn();
        const label = 'Return of the Obra Dinn · ' + 'A very long title '.repeat(16) + '<a> · Skipped';
        record('Earlier', prior, true);
        const host = record(label, latest, expired);
        open();
        const region = status();
        expect(region.getAttribute('role')).toBe('status');
        expect(region.getAttribute('aria-live')).toBe('polite');
        expect(region).toBe(sheet.contentEl.firstElementChild);
        undo().click(); await flush();
        expect(status()).toBe(region);
        expect(region.textContent).toBe('Undid ' + label);
        expect(region.querySelector('a')).toBeNull();
        expect(region.querySelector('[data-icon="check"]')).not.toBeNull();
        expect(region.querySelector('.library-recent-settling')).toBeNull();
        expect(host.containerEl.isConnected).toBe(false);
        expect(latest).toHaveBeenCalledOnce();
        expect(recentChanges().map(change => change.label)).toEqual(['Earlier']);
        undo().click(); await flush();
        expect(prior).toHaveBeenCalledOnce();
        expect(status().textContent).toBe('Undid Earlier');
        const empty = sheet.contentEl.querySelector<HTMLElement>('.library-recent-empty')!;
        expect(empty.hidden).toBe(false);
        expect(empty.textContent).toBe('No changes left to undo');
        expect(Notice.shown).toHaveLength(0);
    });

    it('keeps exact recovery text across redraws until a retry succeeds · ' + route, async () => {
        const error = Object.assign(new NoteFeedback('Library: Undo incomplete · retry verified changes · check Shelf/A.md', ['Shelf/A.md']),
            {retryableUndo: true, hasPartialWrites: true});
        const action = vi.fn<() => Promise<void>>().mockRejectedValueOnce(error).mockResolvedValue(undefined);
        record('Earlier', vi.fn(), true);
        record('Retry', action, expired);
        open(); undo().click(); await flush();
        const message = undoFailure(error);
        expect(status().textContent).toBe(message);
        expect(undo().disabled).toBe(false);
        sheet.contentEl.querySelectorAll<HTMLButtonElement>('.library-recent-undo')[1].click(); await flush();
        expect(status().textContent).toContain(message);
        undo().click(); await flush();
        expect(status().textContent).toBe('Undid Retry');
        expect(action).toHaveBeenCalledTimes(2);
        expect(recentChanges()).toHaveLength(0);
        expect(Notice.shown).toHaveLength(0);
    });

    it('keeps stale entries and their normal failure wording · ' + route, async () => {
        const error = Error('file changed');
        record('Edited', () => {throw error;}, expired);
        open(); undo().click(); await flush();
        expect(status().textContent).toBe(undoFailure(error, expired ? 'Edited' : undefined));
        expect(sheet.contentEl.textContent).toContain('Changed since');
        expect(undo()).toBeNull();
        expect(Notice.shown).toHaveLength(0);
    });

    it.each([true, false])('ignores duplicate work and preserves late failure feedback · ' + route + ' · fails %s', async fails => {
        let settle!: () => void;
        const error = Error('Undo unavailable');
        const action = vi.fn(() => new Promise<void>((resolve, reject) => {settle = () => fails ? reject(error) : resolve();}));
        record('Still running', action, expired);
        open();
        const button = undo(); button.click(); button.click();
        expect(undo().disabled).toBe(true);
        expect(action).toHaveBeenCalledOnce();
        sheet.close(); settle(); await flush();
        expect(Notice.shown.map(n => n.message)).toEqual(fails ? ['Undo unavailable'] : []);
        expect(recentChanges().length).toBe(fails ? 1 : 0);
    });
}

it('keeps the first-use message for an empty mobile session', () => {
    open();
    expect(sheet.contentEl.querySelector('.library-recent-empty')?.textContent).toBe('No changes yet');
});

it('keeps inactive records untouched', async () => {
    const action = vi.fn();
    record('Inactive', action, false, () => false);
    open(); undo().click(); await flush();
    expect(action).not.toHaveBeenCalled();
    expect(status().textContent).toBe('');
});

it('leaves Now, the command and desktop feedback on the ordinary notice route', async () => {
    record('Now', vi.fn(), true);
    const now = document.body.createDiv();
    renderRecentRows(now, recentChanges());
    now.querySelector('button')!.click(); await flush();
    record('Command', vi.fn(), true);
    await undoLast();
    document.body.classList.remove('is-mobile');
    record('Desktop', vi.fn(), true);
    open(); undo().click(); await flush();
    expect(status()).toBeNull();
    expect(sheet.contentEl.querySelector('.library-recent-empty')?.textContent).toBe('No changes yet');
    expect(Notice.shown.map(n => n.message)).toEqual(['Undid Now', 'Undid Command', 'Undid Desktop']);
});

const buttons = new Map<string, () => void>();
function enableNative() {
    Object.defineProperty(Notice.prototype, 'addButton', {configurable: true, value(label: string, press: () => void) {
        buttons.set(label, press);
    }});
}
afterEach(() => {
    Reflect.deleteProperty(Notice.prototype, 'addButton');
    buttons.clear();
});

for (const route of ['native', 'legacy', 'expired']) {
    const start = (run: () => unknown) => {
        if (route === 'native') enableNative();
        const host = record('Original', run, route === 'expired');
        Notice.shown.length = 0;
        open();
        return host.receipt;
    };
    it('keeps queue refusals and the verified remainder retryable, then stops on terminal partial · ' + route, async () => {
        const queue = new QueueMoveInProgress();
        const partial = Object.assign(new NoteFeedback('Library: Undo incomplete · retry verified changes · check A.md', ['A.md']),
            {uncertainPaths: ['A.md'], undoId: 'remaining'});
        const terminal = Object.assign(new NoteFeedback('private', ['B.md']), {hasPartialWrites: true});
        const run = vi.fn().mockRejectedValueOnce(queue).mockRejectedValueOnce(partial).mockRejectedValueOnce(terminal);
        start(run);
        const entry = recentChanges()[0];
        for (const failure of [queue, partial, terminal]) {
            undo().click(); await flush();
            expect(status().textContent).toBe(failure === queue ? queue.message : undoFailure(failure));
            expect(recentChanges()[0]).toBe(entry);
            expect(entry.stale).toBe(failure === terminal);
        }
        expect(undo()).toBeNull();
        await undoRecent(entry.id);
        expect(run).toHaveBeenCalledTimes(3);
        expect(Notice.shown).toHaveLength(0);
    });

    it.each(['inert', 'unload', 'coalesced', 'evicted'])('routes late queue refusal after %s · ' + route, async state => {
        let reject!: (error: Error) => void;
        const host = start(() => new Promise<void>((_, fail) => {reject = fail;}));
        const original = recentChanges()[0];
        undo().click();
        if (state === 'inert') sheet.containerEl.inert = true;
        if (state === 'unload') clearRecentChanges();
        if (state === 'coalesced') {
            undoToast('Successor', vi.fn(), 'Undo', {host});
            expect(recentChanges()[0].id).toBe(original.id);
            expect(recentChanges()[0]).not.toBe(original);
        }
        if (state === 'evicted') {
            for (let i = 0; i < 50; i++) record('Other ' + i, vi.fn(), true);
            expect(recentChanges()).not.toContain(original);
        }
        Notice.shown.length = 0;
        const error = new QueueMoveInProgress();
        reject(error); await flush();
        expect(status().textContent).toBe('');
        if (state === 'inert' && route === 'legacy') {
            expect(host.messageEl?.textContent).toContain(error.message);
        } else expect(Notice.shown.map(n => n.message)).toEqual(state === 'unload' ? [] : [error.message]);
        if (state === 'coalesced') {
            expect(undo().disabled).toBe(false);
            undo().click(); await flush();
            expect(status().textContent).toBe('Undid Successor');
        }
    });

    it('clears inline failure when a different entry takes the same ID · ' + route, async () => {
        const host = start(() => {throw new QueueMoveInProgress();});
        const id = recentChanges()[0].id;
        undo().click(); await flush();
        expect(status().textContent).toContain('queue move');
        undoToast('Newer', vi.fn(), 'Undo', {host});
        expect(recentChanges()[0].id).toBe(id);
        expect(status().textContent).toBe('');
    });

    it('keeps the writer result when the inline renderer throws · ' + route, async () => {
        const run = vi.fn();
        start(run);
        const report = vi.fn(() => {throw Error('renderer');});
        await undoRecent(recentChanges()[0].id, report);
        expect(report).toHaveBeenCalledOnce();
        expect(run).toHaveBeenCalledOnce();
        expect(recentChanges()).toHaveLength(0);
        if (route !== 'legacy') expect(Notice.shown.map(n => n.message)).toEqual([route === 'native' ? 'Undone' : 'Undid Original']);
    });
}

it('ignores the native button during a sheet attempt and keeps a retry when the sheet closes', async () => {
    enableNative();
    let reject!: (error: Error) => void;
    const run = vi.fn().mockImplementationOnce(() => new Promise<void>((_, fail) => {reject = fail;})).mockResolvedValue(undefined);
    undoToast('Native', run);
    open();
    const press = buttons.get('Undo')!;
    undo().click(); press(); sheet.close();
    reject(new QueueMoveInProgress()); await flush();
    expect(run).toHaveBeenCalledOnce();
    const retry = buttons.get('Retry Undo')!;
    retry(); retry(); press(); await flush();
    expect(run).toHaveBeenCalledTimes(2);
    expect(recentChanges()).toHaveLength(0);
    expect(Notice.shown.map(n => n.message)).toEqual(['Native', new QueueMoveInProgress().message, 'Undone']);
});

it('dismisses the native receipt exactly once and leaves the successful result in the sheet', async () => {
    enableNative();
    const receipt = undoToast('Native', () => receipt.done());
    const hide = vi.spyOn(receipt.host, 'hide');
    open(); undo().click(); await flush();
    expect(status().textContent).toBe('Undid Native');
    expect(hide).toHaveBeenCalledOnce();
    expect(Notice.shown.map(n => n.message)).toEqual(['Native']);
});
