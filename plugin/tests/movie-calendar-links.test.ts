import {expect, it, vi} from 'vitest';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {editorInfoField, editorLivePreviewField, type BasesView, type MarkdownFileInfo} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {bindMovieCustomization, defaultMovieCustomization, refreshMovieCustomization} from '../src/movie-customization';
import {createYearView} from '../src/year-views';
import {plainMediaPage} from '../src/plain-markdown';
import {bindWidgetSettings} from '../src/widget-settings';
import {createLinkDecorations, refreshLinkDecorations} from '../src/link-decorations';

// Obsidian supplies the internal-link token. Use real CodeMirror widget mounting and disposal.
vi.mock('@codemirror/language', async original => {
    const trees = new WeakMap<EditorState, object>();
    return {...await original<object>(), syntaxTree: (state: EditorState) => {
        if (!trees.has(state)) trees.set(state, {
            resolveInner: (position: number) => ({name: 'wikilink', parent: state.doc.sliceString(Math.max(0,position-3), position-2) === '`' ? {name:'code'} : null}),
        });
        return trees.get(state);
    }};
});
installObsidianDom();

it('updates only Movie labels in a mounted calendar without losing selection or open undated rows', () => {
    const {app, addFile} = createMockApp(), config = defaultMovieCustomization();
    const dispose = bindMovieCustomization(app, () => config);
    const metadata = [
        {Type: 'movie', Status: 'Queue', 'Release Date': '2027-02-01', Director: 'Grace'},
        {Type: 'book', Status: 'Queue', 'Release Date': '2027-02-02'},
        {Type: 'movie', Status: 'Completed'},
        {Type: 'movie', Status: 'Loaned'},
    ];
    const entries = metadata.map((_, i) => ({file: addFile('Shelf/' + i + '.md', '')}));
    const cache = vi.spyOn(app.metadataCache, 'getFileCache').mockImplementation(file => ({frontmatter: metadata[Number(file.basename)]} as never));
    const root = document.createElement('div');
    const calendar = createYearView('calendar', {data: {data: entries}} as unknown as BasesView, root, {
        app, today: () => '2027-01-01', images: {display: () => '', local: () => null}, editMany: async () => {},
    });
    try {
        calendar.update();
        const day = root.querySelector<HTMLElement>('.library-year-day.has-release')!;
        const toggle = root.querySelector<HTMLElement>('.library-timeline-undated')!;
        const pills = [...root.querySelectorAll('.library-year-pill')];
        const labels = () => pills.map(el => el.textContent);
        const meta = root.querySelector('.library-year-next-meta')!;
        expect(labels()).toEqual(['Queue','Queue','Completed','Loaned']);
        day.click();
        toggle.click();
        cache.mockClear();
        const long = 'L'.repeat(48);
        config.labels.Queue = 'Up next';
        config.labels.Completed = long;
        refreshMovieCustomization(app);
        expect(labels()).toEqual(['Up next','Queue',long,'Loaned']);
        expect(meta.textContent).toBe('Up next · Grace');
        expect(pills[0].classList.contains('library-status-blue')).toBe(true);
        expect(pills[2].classList.contains('library-status-green')).toBe(true);
        expect(pills[2].classList.contains('is-custom-movie-status')).toBe(true);
        const unchanged = pills[0].firstChild;
        config.labels.Index = 'Archive';
        refreshMovieCustomization(app);
        expect(pills[0].firstChild).toBe(unchanged);
        expect(root.contains(day) && day.classList.contains('is-selected')).toBe(true);
        expect(root.contains(toggle) && toggle.getAttribute('aria-expanded')).toBe('true');
        expect(root.querySelector<HTMLElement>('.library-year-undated .library-year-agenda')!.hidden).toBe(false);
        config.labels = defaultMovieCustomization().labels;
        refreshMovieCustomization(app);
        expect(labels()).toEqual(['Queue','Queue','Completed','Loaned']);
        expect(meta.textContent).toBe('Queue · Grace');
        expect(cache).not.toHaveBeenCalled();
        expect(pills[2].classList.contains('is-custom-movie-status')).toBe(false);
        config.labels.Queue = 'Up next';
        refreshMovieCustomization(app);
        calendar.update();
        expect(root.querySelector('.library-year-next-meta')!.textContent).toBe('Up next · Grace');
        const current = root.querySelector('.library-year-pill')!;
        config.labels.Queue = 'Queue';
        refreshMovieCustomization(app);
        expect(current.textContent).toBe('Queue');
        expect(pills[0].textContent).toBe('Up next');
        calendar.unload();
        config.labels.Queue = 'After unload';
        refreshMovieCustomization(app);
        expect(current.textContent).toBe('Queue');
    } finally { calendar.unload(); dispose(); }
});

it('uses linked Movie identity for accessible text and keeps tone, eligibility and the editor intact', () => {
    const {app, addFile} = createMockApp(), config = defaultMovieCustomization();
    const dispose = bindMovieCustomization(app, () => config);
    const source = addFile('Shelf/Book.md', '');
    const targets = new Map([
        ['Film', {medium: 'movie', status: 'Queue'}], ['Novel', {medium: 'book', status: 'Queue'}],
        ['Legacy', {medium: 'movie', status: 'queue'}], ['Unknown', {medium: 'movie', status: 'Up next'}],
    ]);
    for (const name of targets.keys()) addFile(name + '.md', '');
    const statusForPath = vi.fn((path: string) => targets.get(path.slice(0, -3)) ?? null);
    const extension = createLinkDecorations({app, enabled: () => true, statusForPath, onIndexChanged: () => () => {}});
    const doc = '[[Film]] [[Novel]] [[Legacy]] [[Unknown]]';
    const editor = new EditorView({state: EditorState.create({doc, extensions: [
        editorInfoField.init(() => ({app, file: source} as unknown as MarkdownFileInfo)), editorLivePreviewField.init(() => true), extension,
    ]})});
    let destroyed = false;
    try {
        const texts = [...editor.dom.querySelectorAll('.library-link-status-text')];
        const labels = () => texts.map(el => el.textContent);
        expect(labels()).toEqual(['Queue','Queue','queue']);
        const before = editor.state;
        statusForPath.mockClear();
        config.labels.Queue = 'Up next';
        refreshMovieCustomization(app);
        expect(labels()).toEqual(['Up next','Queue','queue']);
        expect(editor.dom.querySelectorAll('.library-link-status-dot.is-blue').length).toBe(3);
        expect(editor.state).toBe(before);
        expect(statusForPath).not.toHaveBeenCalled();
        config.labels.Queue = 'Queue';
        refreshMovieCustomization(app);
        expect(labels()).toEqual(['Queue','Queue','queue']);
        editor.destroy();
        destroyed = true;
        config.labels.Queue = 'After destroy';
        refreshMovieCustomization(app);
        expect(texts[0].textContent).toBe('Queue');
    } finally { if (!destroyed) editor.destroy(); dispose(); }
});

it('refreshes mounted Live Preview dots in ordinary notes without dispatching to plain or source editors', async () => {
    const {app, addFile, writes}=createMockApp();
    const note=addFile('Journal.md',''), plain=addFile('Library/Movies/Plain.md','');
    addFile('Film.md','');
    addFile('Unknown.md','');
    const plugin={app,settings:{plainMarkdown:true}};
    vi.spyOn(app.metadataCache,'getFileCache').mockImplementation(file=>({frontmatter:file.path===plain.path?{Type:'movie'}:{}} as never));
    const release=bindWidgetSettings(app,{read:()=>({library:{'link-suggestions.status':false}}),revision:()=>''});
    const doc='[[Film|Aliased]] ![[Film]] `[[Film]]` [[Unknown]]';
    const statusForPath=vi.fn((path:string)=>({medium:'movie', status:path==='Film.md'?'Queue':'Unrecognized'}));
    let enabled=false;
    const extension=createLinkDecorations({app,enabled:file=>enabled&&(!file||!plainMediaPage(plugin as never,file)),
        statusForPath,onIndexChanged:()=>()=>{}});
    const open=(file:typeof note,live=true)=>new EditorView({state:EditorState.create({doc,extensions:[
        editorInfoField.init(()=>({app,file} as unknown as MarkdownFileInfo)),editorLivePreviewField.init(()=>live),extension,
    ]})});
    const journal=open(note), movie=open(plain), source=open(note,false), closing=open(note);
    const dispatch=vi.spyOn(journal,'dispatch'), closingDispatch=vi.spyOn(closing,'dispatch');
    const untouched=[movie.state,source.state];
    const dots=(editor: EditorView)=>editor.dom.querySelectorAll('.library-link-status-dot');
    try {
        expect(dots(journal)).toHaveLength(0);
        enabled=true;
        refreshLinkDecorations(createMockApp().app);
        await Promise.resolve();
        expect(dispatch).not.toHaveBeenCalled();
        refreshLinkDecorations(app);
        refreshLinkDecorations(app);
        closing.destroy();
        await Promise.resolve();
        expect(dispatch).toHaveBeenCalledOnce();
        expect(closingDispatch).not.toHaveBeenCalled();
        expect(dots(journal)).toHaveLength(1);
        expect(dots(movie)).toHaveLength(0);
        expect(dots(source)).toHaveLength(0);
        expect(movie.state).toBe(untouched[0]);
        expect(source.state).toBe(untouched[1]);
        expect(statusForPath.mock.calls.map(call=>call[0])).toEqual(['Film.md','Unknown.md']);
        refreshLinkDecorations(app);
        await Promise.resolve();
        expect(dispatch).toHaveBeenCalledOnce();
        enabled=false;
        refreshLinkDecorations(app);
        await Promise.resolve();
        expect(dots(journal)).toHaveLength(0);
        expect(journal.state.doc.toString()).toBe(doc);
        expect(writes).toEqual([]);
    } finally {journal.destroy(); movie.destroy(); source.destroy(); closing.destroy(); release();}
    enabled=true;
    refreshLinkDecorations(app);
    await Promise.resolve();
    expect(dispatch).toHaveBeenCalledTimes(2);
});
