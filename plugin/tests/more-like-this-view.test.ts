import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {installObsidianDom} from './obsidian-mock';
import {HiddenStore} from '../src/hidden-store';
import {mountMoreLikeThis, type MoreLikeDeps} from '../src/more-like-this-view';
import {undoToast} from '../src/undo-toast';

vi.mock('../src/undo-toast', () => ({undoToast: vi.fn()}));
const menu = vi.hoisted(() => new Map<string, () => void>());
vi.mock('obsidian', async importOriginal => ({
    ...await importOriginal<typeof import('obsidian')>(),
    Menu: class {
        addItem(build: (item: unknown) => void) {
            build({setTitle: (title: string) => ({onClick: (run: () => void) => menu.set(title, run)})});
        }
        addSeparator() {}
        showAtMouseEvent() {}
    }
}));

function mount(initial: string[] = [], ids = [2, 3], year: (id: number) => string = id => id === 2 ? '1994' : '2019') {
    const pane = document.body.createDiv({cls: 'markdown-preview-view'});
    const host = pane.createDiv();
    const note = {path: 'Existing.md'} as TFile, openFile = vi.fn(), openAdd = vi.fn(), recommendations = vi.fn();
    const title = 'A long title shared by two different films';
    const sources = ids.map(id => ({id, title, year: year(id), cover: ''}));
    let marks: Record<string, string[]> = initial.length ? {'Original.md': initial} : {};
    const write = vi.fn(async (next: Record<string, string[]>) => {marks = next;});
    const hidden = new HiddenStore({read: () => marks, write});
    const file = {path: 'Original.md'} as TFile;
    const getFileByPath = vi.fn((path: string) => path === file.path ? file : note), kindOf = vi.fn((_target: TFile) => 'movie');
    const frontmatter = {tmdb_id: 1}, targetFields = {tmdb_id: 3};
    const rows = vi.fn(() => [{file: note, frontmatter: {tmdb_id: 3}}]);
    const deps = {
        app: {
            metadataCache: {getFileCache: (target: TFile) => ({frontmatter: target === file ? frontmatter : targetFields})},
            vault: {getFileByPath},
            workspace: {getLeaf: () => ({openFile})}
        },
        kindOf, hidden, openAdd, cover: () => '',
        rows,
        providers: {tmdb: {recommendations}},
        session: {sources: new Map([['movie:1', sources]]), pending: new Map(), empty: new Set(), painted: new Set()}
    } as unknown as MoreLikeDeps;
    const view = mountMoreLikeThis(host, file, deps);
    const toggle = host.querySelector<HTMLButtonElement>('.library-more-like-count')!;
    const shelf = host.querySelector<HTMLElement>('.library-more-like-scroller')!;
    const cards = () => Array.from(shelf.querySelectorAll<HTMLButtonElement>('.library-more-like-card'));
    const hide = () => {
        cards()[0].dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
        return menu.get('Hide here')!;
    };
    const options = host.querySelector<HTMLButtonElement>('.library-more-like-options')!;
    return {pane, host, toggle, shelf, cards, view, title, note, openFile, openAdd, recommendations, write, file, deps,
        getFileByPath, frontmatter, targetFields, rows, kindOf, hide, options, hidden, marks: () => marks};
}

describe('More like this disclosure', () => {
    beforeEach(() => {installObsidianDom(); menu.clear(); vi.clearAllMocks();});
    afterEach(() => {document.body.replaceChildren();});

    it.each(['movie', 'tv', 'game'] as const)('passes the exact %s edition and rechecks membership until Add opens', medium => {
        const s = mount();
        s.view.destroy();
        s.host.remove();
        const host = s.pane.createDiv(), provider = medium === 'game' ? 'igdb' : 'tmdb';
        s.kindOf.mockReturnValue(medium === 'tv' ? 'tv-show' : medium);
        Object.assign(s.frontmatter, {'IGDB ID': 1});
        s.deps.session.sources.set(medium + ':1', s.deps.session.sources.get('movie:1')!);
        const view = mountMoreLikeThis(host, s.file, s.deps);
        host.querySelector<HTMLButtonElement>('.library-more-like-card')!.click();
        expect(s.openAdd).toHaveBeenCalledExactlyOnceWith(medium, s.title, expect.objectContaining({medium, provider, id: 2}));
        const hint = s.openAdd.mock.calls[0][2];
        expect(hint.current()).toBe(true);
        s.rows.mockReturnValue([{file: s.note, frontmatter: {tmdb_id: 2, ...{'IGDB ID': 2}}}]);
        expect(hint.current()).toBe(false);
        s.rows.mockReturnValue([]);
        expect(hint.current()).toBe(true);
        view.destroy();
        expect(hint.current()).toBe(false);
    });

    function uncachedShelves() {
        const s = mount();
        s.view.destroy();
        s.host.remove();
        s.deps.session.sources.clear();
        s.recommendations.mockResolvedValue([{id: 2, title: s.title, release_date: '1994-12-25'}]);
        const enter: Array<() => void> = [];
        vi.stubGlobal('IntersectionObserver', class {
            constructor(private readonly notify: (entries: {isIntersecting: boolean}[]) => void) {}
            observe() {enter.push(() => this.notify([{isIntersecting: true}]));}
            disconnect() {}
        });
        const first = s.pane.createDiv(), second = s.pane.createDiv();
        const views = [first, second].map(host => mountMoreLikeThis(host, s.file, {...s.deps, retained: {held: false}}));
        return {s, first, second, views, enter};
    }

    it('ignores an intersection queued before the shelf was destroyed', async () => {
        const {s, first, views, enter} = uncachedShelves();
        try {
            views[0].destroy();
            enter[0]();
            await s.deps.session.pending.get('movie:1');
            expect(s.recommendations).not.toHaveBeenCalled();
            expect(s.deps.session.sources.size).toBe(0);
            expect(first.querySelector('.library-more-like-card')).toBeNull();
        } finally {
            views[1].destroy();
            vi.unstubAllGlobals();
        }
    });

    it('keeps the first shelf actionable when a second uncached mount enters view after the request settles', async () => {
        const {s, first, second, views, enter} = uncachedShelves();
        try {
            expect(enter).toHaveLength(2);
            enter[0]();
            await s.deps.session.pending.get('movie:1');
            const card = first.querySelector<HTMLButtonElement>('.library-more-like-card')!;
            expect(card.textContent).toContain('1994');
            const cached = s.deps.session.sources.get('movie:1');
            expect(s.deps.session.pending.size).toBe(0);
            enter[1]();
            await s.deps.session.pending.get('movie:1');
            expect(second.querySelector('.library-more-like-name')?.textContent).toBe(s.title);
            expect(card.isConnected).toBe(true);
            card.querySelector<HTMLElement>('.library-more-like-name')!.click();
            expect(s.openAdd).toHaveBeenCalledExactlyOnceWith('movie', s.title, expect.objectContaining({medium: 'movie', provider: 'tmdb', id: 2}));
            expect(s.recommendations).toHaveBeenCalledTimes(1);
            expect(s.deps.session.sources.get('movie:1')).toBe(cached);
            expect(s.write).not.toHaveBeenCalled();
        } finally {
            for (const view of views) view.destroy();
            vi.unstubAllGlobals();
        }
    });

    it('reuses the shelf, restores both scroll positions and dispatches each original action once', () => {
        const {pane, host, toggle, shelf, cards, view, title, note, openFile, openAdd, recommendations, write} = mount();
        const [add, open] = cards();
        expect(toggle.textContent).toBe('Show all 2');
        pane.scrollTop = 700;
        shelf.scrollLeft = 108;
        toggle.click();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(toggle.textContent).toBe('Show fewer');
        expect(host.classList.contains('is-expanded')).toBe(true);
        expect(cards()[0]).toBe(add);
        expect(add.querySelector('.library-more-like-name')?.textContent).toBe(title);
        expect(add.querySelector('.library-more-like-fallback')).toBeTruthy();
        expect(cards().map(card => card.querySelector('.library-more-like-year')?.textContent)).toEqual(['1994', '2019']);
        expect(cards().map(card => card.querySelector('.library-more-like-action')?.textContent)).toEqual(['Add…', 'Open note']);
        pane.scrollTop = 1234;
        shelf.scrollLeft = 0;
        toggle.click();
        expect(document.activeElement).toBe(toggle);
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(pane.scrollTop).toBe(700);
        expect(shelf.scrollLeft).toBe(108);
        toggle.click();
        for (const fn of [recommendations, write, openAdd, openFile]) expect(fn).not.toHaveBeenCalled();
        add.querySelector<HTMLElement>('.library-more-like-action')!.click();
        open.click();
        expect(openAdd).toHaveBeenCalledExactlyOnceWith('movie', title, expect.objectContaining({medium: 'movie', provider: 'tmdb', id: 2}));
        expect(openFile).toHaveBeenCalledExactlyOnceWith(note);
        view.destroy();
        add.click();
        expect(openAdd).toHaveBeenCalledTimes(1);
    });

    it('marks only the actually empty year, including after an expanded shelf hides and restores that title', async () => {
        const s = mount([], [2, 3, 4], id => id === 2 ? '' : id === 3 ? '2019' : ' ');
        const state = () => s.cards().map(card => [card.querySelector('.library-more-like-year')?.textContent,
            card.querySelector('.library-more-like-name')?.classList.contains('is-yearless')]);
        expect(state()).toEqual([['', true], ['2019', false], [' ', false]]);
        const cards = s.cards();
        s.toggle.click();
        expect(s.cards()).toEqual(cards);
        expect(state()).toEqual([['', true], ['2019', false], [' ', false]]);
        s.hide()();
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(1));
        expect(state()).toEqual([['2019', false], [' ', false]]);
        expect(s.host.classList.contains('is-expanded')).toBe(true);
        await vi.mocked(undoToast).mock.calls[0][1]!();
        expect(state()).toEqual([['', true], ['2019', false], [' ', false]]);
        expect(s.recommendations).not.toHaveBeenCalled();
        s.view.destroy();
    });

    it('hides the chosen year, keeps the list expanded and restores the exact match on Undo', async () => {
        const {host, toggle, cards, view, write, openAdd, openFile} = mount();
        toggle.click();
        const stale = cards()[0];
        stale.focus();
        stale.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
        menu.get('Hide here')!();
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(1));
        expect(write).toHaveBeenCalledExactlyOnceWith({'Original.md': ['tmdb:2']}, expect.any(Object));
        expect(cards()).toHaveLength(1);
        expect(document.activeElement).toBe(cards()[0]);
        expect(toggle.textContent).toBe('Show less');
        toggle.click();
        expect(toggle.textContent).toBe('Show details');
        toggle.click();
        cards()[0].focus();
        expect(cards()[0].textContent).toContain('2019');
        expect(host.classList.contains('is-expanded')).toBe(true);
        stale.click();
        expect(openAdd).not.toHaveBeenCalled();
        expect(openFile).not.toHaveBeenCalled();
        await vi.mocked(undoToast).mock.calls[0][1]!();
        expect(write).toHaveBeenLastCalledWith({}, expect.any(Object));
        expect(cards()).toHaveLength(2);
        expect(document.activeElement).toBe(cards()[1]);
        toggle.click();
        expect(toggle.textContent).toBe('Show all 2');
        view.destroy();
    });

    it.each(['replacement', 'rename', 'provider', 'kind', 'membership'] as const)(
        'does not open a recommendation after target %s changed', change => {
            const s = mount();
            switch (change) {
                case 'replacement': s.getFileByPath.mockImplementation(path => path === s.file.path ? s.file : {path} as TFile); break;
                case 'rename': s.note.path = 'Moved.md'; break;
                case 'provider': s.targetFields.tmdb_id++; break;
                case 'kind': s.kindOf.mockImplementation(target => target === s.file ? 'movie' : 'tv-show'); break;
                case 'membership': s.rows.mockReturnValue([]); break;
            }
            s.cards()[1].click();
            expect(s.openFile).not.toHaveBeenCalled();
            expect(s.openAdd).not.toHaveBeenCalled();
            s.view.destroy();
        });

    it.each(['destroy', 'replace file', 'rename', 'provider', 'kind', 'repaint', 'detach'] as const)(
        'refuses a menu left open across %s', async change => {
            const s = mount(), run = s.hide();
            switch (change) {
                case 'destroy': s.view.destroy(); break;
                case 'replace file': s.getFileByPath.mockReturnValue({path: s.file.path} as TFile); break;
                case 'rename': s.file.path = 'Moved.md'; break;
                case 'provider': s.frontmatter.tmdb_id = 77; break;
                case 'kind': s.kindOf.mockReturnValue('tv-show'); break;
                case 'repaint': s.hidden.changed(); break;
                case 'detach': s.host.remove(); break;
            }
            run();
            await Promise.resolve();
            expect(s.write).not.toHaveBeenCalled();
            expect(undoToast).not.toHaveBeenCalled();
            s.view.destroy();
        });

    it('does not let an older Hide receipt undo a later Hide on the same note', async () => {
        const s = mount();
        s.hide()();
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(1));
        const first = vi.mocked(undoToast).mock.calls[0][1]!;
        s.hide()();
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(2));
        await expect(first()).rejects.toThrow('newer changes');
        expect(s.write).toHaveBeenCalledTimes(2);
        expect(s.marks()).toEqual({'Original.md': ['tmdb:2', 'tmdb:3']});
        s.view.destroy();
        await vi.mocked(undoToast).mock.calls[1][1]!();
        expect(s.marks()).toEqual({'Original.md': ['tmdb:2']});
    });

    it.each(['replace file', 'rename', 'provider', 'kind'] as const)('refuses Undo after %s', async change => {
        const s = mount();
        s.hide()();
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(1));
        s.view.destroy();
        if (change === 'replace file') s.getFileByPath.mockReturnValue({path: s.file.path} as TFile);
        if (change === 'rename') s.file.path = 'Moved.md';
        if (change === 'provider') s.frontmatter.tmdb_id++;
        if (change === 'kind') s.kindOf.mockReturnValue('tv-show');
        await expect(vi.mocked(undoToast).mock.calls[0][1]!()).rejects.toThrow('newer changes');
        expect(s.write).toHaveBeenCalledTimes(1);
        expect(s.marks()).toEqual({'Original.md': ['tmdb:2']});
    });

    it('offers only Show hidden after the last Hide and on a fresh mount, then restores and undoes', async () => {
        const s = mount(['tmdb:2']);
        expect(s.host.querySelector('.library-more-like-restore')).toBeNull();
        s.toggle.click();
        s.cards()[0].focus();
        s.hide()();
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(1));
        expect(s.deps.session.empty.has(s.file.path)).toBe(false);
        expect(s.host.classList.contains('is-all-hidden')).toBe(true);
        expect(s.host.querySelectorAll('button')).toHaveLength(1);
        expect(s.host.querySelector('[aria-expanded], .library-more-like-scroller, .library-more-like-options')).toBeNull();
        expect(document.activeElement?.textContent).toBe('Show hidden');
        s.view.destroy(); s.host.remove();
        const host = s.pane.createDiv(), view = mountMoreLikeThis(host, s.file, s.deps);
        const recovery = host.querySelector<HTMLButtonElement>('.library-more-like-restore')!;
        expect(recovery.textContent).toBe('Show hidden');
        expect(s.write).toHaveBeenCalledTimes(1);
        expect(s.recommendations).not.toHaveBeenCalled();
        expect(s.rows).toHaveBeenCalledTimes(3);
        recovery.focus(); recovery.click(); recovery.click();
        expect(recovery.getAttribute('aria-disabled')).toBe('true');
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(2));
        expect(s.write).toHaveBeenCalledTimes(2);
        expect(s.marks()).toEqual({});
        expect(host.querySelectorAll('.library-more-like-card')).toHaveLength(2);
        expect(document.activeElement?.textContent).toBe('Show all 2');
        expect(host.querySelector('.library-more-like-restore')).toBeNull();
        await vi.mocked(undoToast).mock.calls[1][1]!();
        expect(s.marks()).toEqual({'Original.md': ['tmdb:2', 'tmdb:3']});
        expect(host.querySelector('.library-more-like-restore')).toBe(recovery);
        view.destroy();
    });

    it('restores all eligible source keys beyond the display cap and leaves unrelated marks untouched', async () => {
        const ids = Array.from({length: 15}, (_, i) => i + 2);
        const marks = ['igdb:2', ...ids.map(id => 'tmdb:' + id), 'tmdb:999'];
        const s = mount(marks, ids);
        expect(s.rows).toHaveBeenCalledTimes(1);
        s.host.querySelector<HTMLButtonElement>('.library-more-like-restore')!.click();
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(1));
        expect(vi.mocked(undoToast).mock.calls[0][0]).toBe('Suggestions restored');
        expect(s.marks()).toEqual({'Original.md': ['igdb:2', 'tmdb:999']});
        expect(s.host.querySelectorAll('.library-more-like-card')).toHaveLength(12);
        await vi.mocked(undoToast).mock.calls[0][1]!();
        expect(s.marks()).toEqual({'Original.md': marks});
        s.view.destroy();
    });

    it('never offers recovery for an empty provider result, an excluded title or the note itself', () => {
        for (const ids of [[], [1]]) {
            const s = mount(['tmdb:1', 'tmdb:2'], ids);
            expect(s.deps.session.empty.has(s.file.path)).toBe(true);
            expect(s.host.querySelector('.library-more-like-restore')).toBeNull();
            expect(s.write).not.toHaveBeenCalled();
            s.view.destroy();
        }
        const s = mount(['tmdb:3'], [3]);
        vi.spyOn(s.pane, 'getBoundingClientRect').mockReturnValue({top: 0, bottom: 844} as DOMRect);
        vi.spyOn(s.host, 'getBoundingClientRect').mockReturnValue({top: 10, bottom: 54} as DOMRect);
        s.rows.mockReturnValue([{file: s.note, frontmatter: Object.assign({tmdb_id: 3}, {Rating: 'D'})}]);
        s.hidden.changed();
        expect(s.host.querySelector('.library-more-like-restore')).toBeNull();
        expect(s.deps.session.empty.has(s.file.path)).toBe(true);
        expect(s.host.classList.contains('is-empty')).toBe(true);
        // A retained note can become eligible again after its display is refreshed.
        s.rows.mockReturnValue([{file: s.note, frontmatter: {tmdb_id: 3}}]);
        delete s.marks()[s.file.path];
        s.hidden.changed();
        expect(s.host.querySelector('.library-more-like-count')?.textContent).toBe('Show details');
        expect(s.host.querySelectorAll('.library-more-like-card')).toHaveLength(1);
        expect(s.deps.session.empty.has(s.file.path)).toBe(false);
        expect(s.host.classList.contains('is-empty')).toBe(false);
        s.view.destroy();
    });

    it('keeps the single recovery action available on failure and refuses stale provider identity', async () => {
        const s = mount(['tmdb:2'], [2]);
        const restore = s.host.querySelector<HTMLButtonElement>('.library-more-like-restore')!;
        s.write.mockRejectedValueOnce(new Error('Unavailable'));
        restore.click();
        await vi.waitFor(() => expect(restore.hasAttribute('aria-disabled')).toBe(false));
        expect(s.marks()).toEqual({'Original.md': ['tmdb:2']});
        expect(undoToast).not.toHaveBeenCalled();
        s.frontmatter.tmdb_id++;
        restore.click();
        await vi.waitFor(() => expect(restore.hasAttribute('aria-disabled')).toBe(false));
        expect(s.write).toHaveBeenCalledTimes(1);
        s.frontmatter.tmdb_id--;
        restore.focus(); restore.click();
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(1));
        expect(document.activeElement?.textContent).toBe('Show details');
        s.view.destroy();
    });

    it('shows all offered keys in one write and restores the full set in one Undo', async () => {
        const s = mount(['tmdb:2', 'tmdb:9']);
        s.options.click();
        menu.get('Show 2 hidden')!();
        await vi.waitFor(() => expect(undoToast).toHaveBeenCalledTimes(1));
        expect(s.write).toHaveBeenCalledTimes(1);
        expect(s.marks()).toEqual({});
        expect(s.cards()).toHaveLength(2);
        s.view.destroy();
        await vi.mocked(undoToast).mock.calls[0][1]!();
        expect(s.write).toHaveBeenCalledTimes(2);
        expect(s.marks()).toEqual({'Original.md': ['tmdb:2', 'tmdb:9']});
    });

    it('does not partially reveal hidden titles when the store refuses the update', async () => {
        const s = mount(['tmdb:2', 'tmdb:9']);
        s.write.mockRejectedValueOnce(new Error('Unavailable'));
        s.options.click();
        menu.get('Show 2 hidden')!();
        await vi.waitFor(() => expect(s.write).toHaveBeenCalledTimes(1));
        expect(s.write.mock.calls[0][0]).toEqual({});
        expect(s.marks()).toEqual({'Original.md': ['tmdb:2', 'tmdb:9']});
        expect(s.cards()).toHaveLength(1);
        expect(undoToast).not.toHaveBeenCalled();
        s.view.destroy();
    });
});
