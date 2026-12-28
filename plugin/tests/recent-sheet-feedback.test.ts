import './quick-sheet-dom-mock';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom, Notice} from './obsidian-mock';
import {openRecentChanges, renderRecentRows, type RecentChangesSheet} from '../src/recent-changes';
import {clearRecentChanges, recentChanges, undoLast, undoToast} from '../src/undo-toast';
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
    return host;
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
