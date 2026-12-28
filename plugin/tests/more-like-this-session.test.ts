import {afterEach, describe, expect, it, vi} from 'vitest';
import type {App, TFile} from 'obsidian';
import {installObsidianDom} from './obsidian-mock';
import {HiddenStore} from '../src/hidden-store';
import {mountMoreLikeThis, type MoreLikeDeps} from '../src/more-like-this-view';

import {clearRecentChanges, recentChanges, undoRecent} from '../src/undo-toast';

const {menu, buttons} = vi.hoisted(() => ({menu: new Map<string, () => void>(), buttons: [] as Array<() => void>}));
vi.mock('obsidian', async importOriginal => {
    const mock = await importOriginal<typeof import('./obsidian-mock')>();
    return {...mock, Menu: class {
        constructor() {menu.clear();}
        addItem(build: Parameters<typeof mock.Menu.prototype.addItem>[0]) {
            build({setTitle: (text: string) => ({onClick: (run: () => void) => menu.set(text, run)})});
        }
        addSeparator() {}
        showAtMouseEvent() {}
    }, Notice: class extends mock.Notice {
        addButton(text: string, run: () => void) {if (text === 'Undo') buttons.push(run);}
    }};
});
installObsidianDom();
afterEach(() => {clearRecentChanges(); menu.clear(); buttons.length = 0; vi.unstubAllGlobals(); document.body.replaceChildren();});

function fixture() {
    const observers = new Map<Element, () => void>();
    vi.stubGlobal('IntersectionObserver', class {
        constructor(private callback: IntersectionObserverCallback) {}
        observe(target: Element) {
            observers.set(target, () => this.callback([{isIntersecting: true, target} as IntersectionObserverEntry], this as unknown as IntersectionObserver));
        }
        disconnect() {}
    });
    const recommendations = vi.fn(async (kind: string) => [{id: 2, title: kind}, {id: 3, title: 'Other'}]);
    const similar = vi.fn(async () => [{id: 2, name: 'Game'}]);
    const session: MoreLikeDeps['session'] = {sources: new Map(), pending: new Map(), empty: new Set(), painted: new Set()};
    const mount = (path: string, kind = 'movie', overrides: Partial<MoreLikeDeps> = {}) => {
        const host = document.body.createDiv(), file = {path} as TFile;
        const deps: MoreLikeDeps = {
            app: {vault: {getFileByPath: () => file}, metadataCache: {getFileCache: () => ({frontmatter: {tmdb_id: 1, 'IGDB ID': 1}})}} as unknown as App,
            kindOf: () => kind, rows: () => [], cover: () => '', openAdd: vi.fn(),
            hidden: new HiddenStore({read: () => ({}), write: vi.fn()}),
            providers: {tmdb: {recommendations}, igdb: {similar}} as unknown as MoreLikeDeps['providers'],
            session, ...overrides
        };
        const {destroy} = mountMoreLikeThis(host, file, deps);
        const show = () => observers.get(host)!();
        const names = () => Array.from(host.querySelectorAll('.library-more-like-name'), el => el.textContent);
        return {host, show, names, destroy, file};
    };
    // Await actual provider settlement, including the view's pending-entry cleanup.
    const settle = async () => {await Promise.allSettled(session.pending.values());};
    return {mount, recommendations, similar, session, settle, observers};
}

describe('More like this session', () => {
    it('uses results settled since mount and applies local exclusions and hidden titles at paint', async () => {
        const f = fixture(), first = f.mount('A.md');
        const second = f.mount('B.md', 'movie', {
            rows: () => [{file: {path: 'Excluded.md'} as TFile, title: 'Excluded', year: 2025, frontmatter: {tmdb_id: 2, Rating: 'F'}}],
            hidden: new HiddenStore({read: () => ({'B.md': ['tmdb:3']}), write: vi.fn()})
        });
        expect(f.recommendations).not.toHaveBeenCalled();
        first.show(); await f.settle();
        expect(first.names()).toEqual(['movie', 'Other']);
        expect(f.session.pending.size).toBe(0);
        expect(second.host.querySelector('.is-placeholder')).not.toBeNull();
        second.show(); await f.settle();
        expect(f.session.empty.has('B.md')).toBe(false);
        expect(second.names()).toEqual([]);
        expect(second.host.querySelector('.library-more-like-restore')?.textContent).toBe('Show hidden');
        expect(f.mount('C.md').names()).toEqual(first.names());
        expect(f.recommendations).toHaveBeenCalledOnce();
    });

    it('reuses even an empty success and keeps a held empty panel', async () => {
        const f = fixture(), a = f.mount('A.md'), b = f.mount('A.md', 'movie', {retained: {held: false}});
        f.recommendations.mockResolvedValueOnce([]);
        a.show(); await f.settle();
        b.host.getBoundingClientRect = () => new DOMRect(0, 10, 200, 100);
        b.show(); await f.settle();
        expect(b.host.hasClass('is-empty')).toBe(true);
        expect(f.session.empty.has('A.md')).toBe(true);
        expect(f.recommendations).toHaveBeenCalledOnce();
    });

    it('isolates media and sessions while reusing game results in a later pane', async () => {
        const f = fixture(), a = f.mount('A.md', 'game'), b = f.mount('A.md', 'game');
        a.show(); await f.settle();
        const movie = f.mount('B.md'), tv = f.mount('C.md', 'tv-show');
        movie.show(); tv.show(); b.show(); await f.settle();
        expect([movie.names()[0], tv.names()[0], b.names()[0]]).toEqual(['movie', 'tv', 'Game']);
        const other = fixture();
        other.mount('A.md', 'game').show(); await other.settle();
        expect(other.similar).toHaveBeenCalledOnce();
        expect(f.similar).toHaveBeenCalledOnce();
    });

    it('joins pending reads and skips painting a destroyed panel', async () => {
        const f = fixture(), a = f.mount('A.md'), b = f.mount('A.md');
        a.show(); b.show(); a.destroy(); await f.settle();
        expect(f.recommendations).toHaveBeenCalledOnce();
        expect(a.names()).toEqual([]);
        expect(b.names()).toEqual(['movie', 'Other']);
    });

    it('leaves a failure retryable and skips held panels without cached results', async () => {
        const f = fixture(), a = f.mount('A.md'), b = f.mount('A.md');
        const held = f.mount('A.md', 'movie', {retained: {held: true}});
        expect(f.observers.has(held.host)).toBe(false);
        f.recommendations.mockRejectedValueOnce(new Error('Offline'));
        a.show(); await f.settle();
        expect(f.session.empty.size).toBe(0);
        b.show(); await f.settle();
        expect(f.recommendations).toHaveBeenCalledTimes(2);
        expect(b.names()).toEqual(['movie', 'Other']);
    });
});

it('refuses an older recommendation Notice, keeps the latest Recent Undo and checks file identity', async () => {
    const f = fixture();
    f.recommendations.mockResolvedValueOnce([{id: 2, title: 'A'}, {id: 3, title: 'B'}, {id: 4, title: 'C'}]);
    let marks: Record<string, string[]> = {};
    const write = vi.fn(async (next: typeof marks) => {marks = next;});
    const shelf = f.mount('Title.md', 'movie', {hidden: new HiddenStore({read: () => marks, write})});
    shelf.show(); await f.settle();
    const choose = async (label: string) => {
        shelf.host.querySelector<HTMLButtonElement>('.library-more-like-options')!.click();
        menu.get(label)!();
        await new Promise(resolve => setTimeout(resolve, 0));
    };
    await choose('Hide A'); await choose('Hide B');
    expect(shelf.names()).toEqual(['C']);
    const [latest, older] = recentChanges();
    buttons[0]();
    await vi.waitFor(() => expect(older.busy).toBe(false));
    expect(marks['Title.md']).toEqual(['tmdb:2', 'tmdb:3']);
    expect(older.stale).toBe(true);
    await undoRecent(latest.id);
    expect(shelf.names()).toEqual(['B', 'C']);
    await choose('Hide B');
    await choose('Show 2 hidden');
    expect(write).toHaveBeenCalledTimes(5);
    expect(shelf.names()).toEqual(['A', 'B', 'C']);
    await undoRecent(recentChanges()[0].id);
    expect(shelf.names()).toEqual(['C']);
    shelf.file.path = 'Renamed.md';
    await undoRecent(recentChanges()[0].id);
    expect(write).toHaveBeenCalledTimes(6);
    expect(recentChanges()[0].stale).toBe(true);
});
