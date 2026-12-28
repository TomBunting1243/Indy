import {afterEach, expect, it, vi} from 'vitest';
import {renderNow, type NowDependencies} from '../src/now-view';
import {clearRecentChanges, undoToast} from '../src/undo-toast';
import {installObsidianDom} from './obsidian-mock';

installObsidianDom();
afterEach(() => {clearRecentChanges(); document.body.replaceChildren();});

const longTitle = 'A Field Guide to Every Lost Railway Station on the Far Side of the Moon';
function pane(size: number) {
    const root = document.body.createDiv(), openFile = vi.fn(), trigger = vi.fn(), openSetup = vi.fn();
    const records = Array.from({length: size}, (_, i) => ({
        medium: ['book', 'game', 'tv', 'movie'][i % 4], title: i === 0 ? longTitle : `Title ${i + 1}`,
        file: {path: `Note ${i + 1}.md`}, frontmatter: {Status: 'Queue', 'Queue Position': i + 1},
    }));
    const pending = vi.fn(() => false), display = vi.fn(() => '');
    const scopedFolderPath = vi.fn((_medium: string): string | null | undefined => undefined);
    const isScopedMember = vi.fn((_medium: string, _file: unknown) => false);
    const deps = {
        app: {vault: {getFileByPath: (path: string) => records.find(row => row.file.path === path)?.file},
            workspace: {getLeaf: () => ({openFile}), trigger}},
        index: {scopedFolderPath, isScopedMember, rows: (medium: string) => records.filter(row => row.medium === medium), isMediaPending: pending},
        images: {display}, openSetup, openRecent: vi.fn(),
    } as unknown as NowDependencies;
    const draw = () => renderNow(root, deps);
    const rows = () => [...root.querySelectorAll<HTMLButtonElement>('button.library-now-row')];
    const count = () => root.querySelector('.library-now-queue-count')?.textContent;
    const expand = () => root.querySelector<HTMLButtonElement>('[data-fd-control="now-expand"]')!;
    const collapse = () => root.querySelector<HTMLButtonElement>('[data-fd-control="now-collapse"]')!;
    draw();
    return {root, scopedFolderPath, isScopedMember, rows, draw, count, expand, collapse, records, pending, display, openSetup, openFile, trigger};
}

it('shows the true count and omits disclosure at five, with distinct pending and setup states', () => {
    const p = pane(5);
    expect(p.count()).toBe('5');
    expect(p.expand()).toBeNull();
    expect(p.collapse()).toBeNull();
    p.pending.mockReturnValue(true);
    p.draw();
    expect(p.count()).toBe('5 so far');
    p.records.splice(0);
    p.draw();
    expect(p.root.textContent).toContain('Checking the queue');
    expect(p.root.querySelector('button')).toBeNull();
    p.pending.mockReturnValue(false);
    p.draw();
    p.root.querySelector('button')!.click();
    expect(p.openSetup).toHaveBeenCalledOnce();
});

it('reveals two more in place with the original menu and note target, then collapses', () => {
    const p = pane(7), first = p.rows()[0], other = pane(7);
    expect(p.count()).toBe('5 of 7');
    expect(p.display).toHaveBeenCalledTimes(5);
    expect(first.textContent).toContain(longTitle);
    expect(p.expand().matches('.library-kit.fd-btn--quiet')).toBe(true);
    expect(p.expand().textContent).toBe('Show 2 more');
    p.expand().click();
    expect(p.count()).toBe('7');
    expect(p.collapse().matches('.library-kit.fd-btn--quiet')).toBe(true);
    expect(p.rows()[0]).toBe(first);
    expect(document.activeElement).toBe(p.rows()[5]);
    expect(other.rows()).toHaveLength(5);
    expect(p.rows().map(row => row.querySelector('.library-now-title')?.textContent)).toEqual(p.records.map(row => row.title));
    expect(p.openFile).not.toHaveBeenCalled();
    const last = p.rows()[6];
    last.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
    expect(p.trigger).toHaveBeenCalledWith('file-menu', expect.anything(), p.records[6].file, 'library');
    last.click();
    expect(p.openFile).toHaveBeenCalledWith(p.records[6].file);
    p.collapse().click();
    expect(p.count()).toBe('5 of 7');
    expect(document.activeElement).toBe(p.expand());
});

it('bounds each request and preserves focus, live ordering and expansion across index changes', () => {
    const p = pane(27);
    expect(p.expand().textContent).toBe('Show 10 more');
    p.expand().click();
    expect(p.count()).toBe('15 of 27');
    expect(p.collapse().textContent).toBe('Show fewer');
    p.rows()[8].focus();
    p.records.splice(8, 1);
    p.draw();
    expect(document.activeElement).toBe(p.rows()[8]);
    expect(p.count()).toBe('15 of 26');
    const moved = p.rows()[8];
    p.records[8].frontmatter['Queue Position'] = 1;
    p.draw();
    expect(p.rows()[1]).toBe(moved);
    expect(document.activeElement).toBe(moved);
    p.expand().click();
    expect(p.count()).toBe('25 of 26');
    expect(p.expand().textContent).toBe('Show 1 more');
    p.expand().click();
    expect(p.rows()).toHaveLength(26);
    p.collapse().click();
    expect(p.count()).toBe('5 of 26');
});

it('keeps Recent changes and Undo independent of the local queue disclosure', async () => {
    const undo = vi.fn();
    undoToast('Saved a review', undo, 'Undo', {host: {setMessage: vi.fn(), hide: vi.fn()}});
    const p = pane(7), action = p.root.querySelector<HTMLButtonElement>('.library-recent-undo')!;
    p.expand().click();
    expect(p.root.querySelector('.library-recent-undo')).toBe(action);
    expect(undo).not.toHaveBeenCalled();
    action.click();
    await vi.waitFor(() => expect(undo).toHaveBeenCalledOnce());
    p.draw();
    expect(p.rows()).toHaveLength(7);
});

function activateBoth(row: HTMLButtonElement) {
    row.click();
    row.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
}

it('refuses the replaced file until an identical-looking redraw binds the new identity', () => {
    const p = pane(7);
    p.expand().click();
    const old = p.rows()[6], original = p.records[6].file;
    const replacement = {path: original.path};
    // A real TFile includes circular folder links and must stay outside serialized signatures.
    Object.assign(replacement, {parent: {children: [replacement]}});
    p.records[6].file = replacement;
    activateBoth(old);
    expect(p.openFile).not.toHaveBeenCalled();
    expect(p.trigger).not.toHaveBeenCalled();
    p.draw();
    expect(p.rows()[6]).not.toBe(old);
    activateBoth(old);
    expect(p.openFile).not.toHaveBeenCalled();
    expect(p.trigger).not.toHaveBeenCalled();
    activateBoth(p.rows()[6]);
    expect(p.openFile.mock.calls[0][0]).toBe(replacement);
    expect(p.trigger.mock.calls[0][2]).toBe(replacement);
});

it('rechecks the exact medium and rejects a removed folder or member before the next redraw', () => {
    const p = pane(7);
    p.scopedFolderPath.mockReturnValue('Selected');
    p.isScopedMember.mockReturnValue(true);
    p.expand().click();
    const tv = p.rows()[6];
    p.isScopedMember.mockReturnValue(false);
    activateBoth(tv);
    expect(p.isScopedMember).toHaveBeenCalledWith('tv', p.records[6].file);
    p.scopedFolderPath.mockReturnValue(null);
    p.isScopedMember.mockReturnValue(true);
    activateBoth(tv);
    expect(p.openFile).not.toHaveBeenCalled();
    expect(p.trigger).not.toHaveBeenCalled();
    p.scopedFolderPath.mockReturnValue('Selected');
    activateBoth(tv);
    expect(p.openFile).toHaveBeenCalledOnce();
    expect(p.trigger).toHaveBeenCalledOnce();
});

it('checks membership in the original medium for built-in folders too', () => {
    const p = pane(5);
    p.records[0].medium = 'game';
    activateBoth(p.rows()[0]);
    expect(p.openFile).not.toHaveBeenCalled();
    expect(p.trigger).not.toHaveBeenCalled();
});
