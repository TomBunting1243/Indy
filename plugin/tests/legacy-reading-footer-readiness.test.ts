import {MarkdownView, type TFile, type WorkspaceLeaf} from 'obsidian';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {MediaNoteBodies} from '../src/media-note-bodies';
import {createMockApp, installObsidianDom} from './obsidian-mock';

const SOURCE = '---\nType: movie\nTitle: Fixture\nStatus: Completed\nDate Completed: 2026-11-03\nRewatches: [2026-12-05]\nYear: 2022\n---\n\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2022 |\n\n## Notes\n\nAuthor sentence.\n';

beforeEach(() => installObsidianDom());
afterEach(() => document.body.replaceChildren());

function setup(secondSource = '', splitAfterFirst = false) {
    const m = createMockApp(), file = m.addFile('Library/Movies/QA Legacy.md', SOURCE) as unknown as TFile;
    const pane = (source: string) => {
        const containerEl = document.body.createDiv();
        const reading = containerEl.createDiv({cls: 'markdown-reading-view'});
        const sizer = reading.createDiv({cls: 'markdown-preview-sizer'});
        const footer = sizer.createDiv({cls: 'mod-footer'});
        let loaded = source, mode = 'preview', target = file;
        const view = Object.assign(new MarkdownView({} as WorkspaceLeaf), {
            get file() {return target;},
            containerEl, getMode: () => mode, getViewData: () => loaded
        });
        return {view, reading, sizer, footer,
            source: (s: string) => {loaded = s;}, mode: (s: string) => {mode = s;},
            navigate: (next: TFile) => {target = next; view.file = next;},
            // Obsidian inserts/rejoins its native Reading sections when the
            // owner's text becomes ready, without a metadata change event.
            nativeMutation: () => {sizer.createDiv({cls: 'markdown-section', text: 'Native authored section'});}};
    };
    const first = pane(SOURCE), second = pane(secondSource);
    const leaves = (splitAfterFirst ? [first] : [first, second]).map(p => ({view: p.view}));
    Object.assign(m.raw.workspace, {on: m.raw.vault.on, getLeavesOfType: () => leaves});
    Object.assign(m.raw.metadataCache, {on: m.raw.vault.on});
    const bind = vi.fn((_root: HTMLElement) => () => undefined);
    const owner = new MediaNoteBodies({app:m.app, kind: () => 'movie', bind, tv: () => null, seasonOfEpisode: () => null, showOf: () => null});
    owner.load();
    return {m, file, first, second, bind, owner,
        split: () => {leaves.push({view:second.view});m.emit('layout-change');},
        close: () => {leaves.pop();m.emit('layout-change');}};
}

describe('automatic Reading footer on cold same-file pane', () => {
    it('control: an already-loaded second owner draws History when a real layout event attaches it', async () => {
        const f = setup(SOURCE, true);
        try {
            await vi.waitFor(() => expect(f.first.footer.querySelector('time[datetime="2026-12-05"]')).toBeTruthy());
            const root = f.first.footer.firstElementChild!, body = root.firstElementChild;
            expect(f.second.footer.childElementCount).toBe(0);
            f.split();
            await vi.waitFor(() => expect(f.second.footer.querySelector('time[datetime="2026-12-05"]')).toBeTruthy());
            expect(f.first.footer.firstElementChild).toBe(root);
            expect(root.firstElementChild).toBe(body);
            expect(f.bind).toHaveBeenCalledTimes(2);
            expect(f.m.writes).toHaveLength(0);
        } finally {f.owner.unload();}
    });

    it('fills only the retained empty owner when real source arrives with a native DOM mutation, no metadata event', async () => {
        const f = setup();
        try {
            await vi.waitFor(() => {
                expect(f.first.footer.querySelector('time[datetime="2026-12-05"]')).toBeTruthy();
                expect(f.second.footer.firstElementChild).toBeTruthy();
            });
            const firstRoot = f.first.footer.firstElementChild!, firstBody = firstRoot.firstElementChild;
            const secondRoot = f.second.footer.firstElementChild!;
            expect(secondRoot.classList.contains('library-note-body')).toBe(true);
            expect(secondRoot.childElementCount).toBe(0);
            expect(f.bind).toHaveBeenCalledTimes(1);
            f.second.nativeMutation();
            f.second.nativeMutation();
            await new Promise(resolve => setTimeout(resolve, 30));
            expect(secondRoot.childElementCount).toBe(0);
            expect(f.bind).toHaveBeenCalledTimes(1);

            f.second.source(SOURCE);
            f.second.nativeMutation();
            // No changed/layout/active-leaf event is emitted. The existing
            // owner must be woken by its own native section insertion.
            await vi.waitFor(() => expect(secondRoot.querySelector('time[datetime="2026-12-05"]')).toBeTruthy(), {timeout:1000});
            expect(f.first.footer.firstElementChild).toBe(firstRoot);
            expect(firstRoot.firstElementChild).toBe(firstBody);
            expect(f.second.footer.firstElementChild).toBe(secondRoot);
            expect(f.bind).toHaveBeenCalledTimes(2);
            f.second.nativeMutation();
            f.first.nativeMutation();
            await new Promise(resolve => setTimeout(resolve, 50));
            expect(f.bind).toHaveBeenCalledTimes(2);
            expect(f.second.footer.querySelectorAll('.library-title-body')).toHaveLength(1);
            expect(f.m.writes).toHaveLength(0);
        } finally {f.owner.unload();}
    });

    it('retains the pending exact root through Reading footer virtualization and wakes once on reattachment', async () => {
        const f = setup();
        try {
            await vi.waitFor(() => expect(f.second.footer.firstElementChild).toBeTruthy());
            const root = f.second.footer.firstElementChild!, peer = f.first.footer.firstElementChild!;
            expect(root.childElementCount).toBe(0);
            f.second.footer.remove();
            f.second.nativeMutation();
            await new Promise(resolve => setTimeout(resolve, 30));
            f.second.source(SOURCE);
            // Ready bytes alone may not mount into a disconnected old footer.
            expect(root.isConnected).toBe(false);
            const next = f.second.sizer.createDiv({cls: 'mod-footer'});
            await vi.waitFor(() => expect(root.querySelector('time[datetime="2026-12-05"]')).toBeTruthy());
            expect(next.firstElementChild).toBe(root);
            expect(f.first.footer.firstElementChild).toBe(peer);
            expect(f.bind).toHaveBeenCalledTimes(2);
            f.second.nativeMutation();
            await new Promise(resolve => setTimeout(resolve, 30));
            expect(f.bind).toHaveBeenCalledTimes(2);
            expect(f.m.writes).toHaveLength(0);
        } finally {f.owner.unload();}
    });

    it.each(['invalid', 'unsupported'])('does not retry a nonempty %s source on native DOM changes', async reason => {
        const text = reason === 'invalid' ? '---\nType: [\n' : SOURCE.replace('Type: movie', 'Type: project');
        const f = setup(text);
        try {
            await vi.waitFor(() => expect(f.second.footer.firstElementChild).toBeTruthy());
            const root = f.second.footer.firstElementChild!, peer = f.first.footer.firstElementChild!;
            const previousBody = peer.firstElementChild;
            expect(root.childElementCount).toBe(0);
            f.second.source(SOURCE);
            f.second.nativeMutation();
            await new Promise(resolve => setTimeout(resolve, 30));
            expect(root.childElementCount).toBe(0);
            expect(f.bind).toHaveBeenCalledTimes(1);
            expect(peer.firstElementChild).toBe(previousBody);
            // Normal real metadata refresh, not the cold empty-source path.
            f.m.emit('changed', f.file);
            await vi.waitFor(() => expect(root.querySelector('time[datetime="2026-12-05"]')).toBeTruthy());
            expect(f.second.footer.firstElementChild).toBe(root);
            expect(f.m.writes).toHaveLength(0);
        } finally {f.owner.unload();}
    });

    it.each(['mode', 'navigation', 'replacement', 'close', 'unload'])('never wakes a retired pending owner after %s', async reason => {
        const f = setup();
        try {
            await vi.waitFor(() => expect(f.second.footer.firstElementChild).toBeTruthy());
            const root = f.second.footer.firstElementChild!, peer = f.first.footer.firstElementChild!;
            expect(root.childElementCount).toBe(0);
            if (reason === 'mode') f.second.mode('source');
            else if (reason === 'navigation') f.second.navigate(f.m.addFile('Synthetic other.md', 'Unrelated') as unknown as TFile);
            else if (reason === 'replacement') f.m.addFile(f.file.path, SOURCE);
            else if (reason === 'close') f.close();
            else f.owner.unload();
            f.second.source(SOURCE);
            f.second.nativeMutation();
            await vi.waitFor(() => expect(root.isConnected).toBe(false));
            expect(root.childElementCount).toBe(0);
            expect(f.bind).toHaveBeenCalledTimes(1);
            expect(f.first.footer.firstElementChild).toBe(reason === 'unload' ? null : peer);
            expect(f.m.writes).toHaveLength(0);
        } finally {f.owner.unload();}
    });
});
