import {afterEach, describe, expect, it, vi} from 'vitest';
import type {App, TFile} from 'obsidian';
import {installObsidianDom} from './obsidian-mock';
import {HiddenStore} from '../src/hidden-store';
import {mountMoreLikeThis, type MoreLikeDeps} from '../src/more-like-this-view';

installObsidianDom();
afterEach(() => {vi.unstubAllGlobals(); document.body.replaceChildren();});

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
        const host = document.body.createDiv();
        const deps: MoreLikeDeps = {
            app: {metadataCache: {getFileCache: () => ({frontmatter: {tmdb_id: 1, 'IGDB ID': 1}})}} as unknown as App,
            kindOf: () => kind, rows: () => [], cover: () => '', openAdd: vi.fn(),
            hidden: new HiddenStore({read: () => ({}), write: vi.fn()}),
            providers: {tmdb: {recommendations}, igdb: {similar}} as unknown as MoreLikeDeps['providers'],
            session, ...overrides
        };
        const {destroy} = mountMoreLikeThis(host, {path} as TFile, deps);
        const show = () => observers.get(host)!();
        const names = () => Array.from(host.querySelectorAll('.library-more-like-name'), el => el.textContent);
        return {host, show, names, destroy};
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
        expect(f.session.empty.has('B.md')).toBe(true);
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
