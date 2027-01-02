import {afterEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {LibraryBasesRenderer} from '../src/bases-renderer';
import {movedQueuePosition, queueOrder, type LibraryBaseEntry} from '../src/bases-model';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {QueueJournal} from '../src/queue-journal';
import {createMockApp, installObsidianDom} from './obsidian-mock';

function fixture() {
    installObsidianDom();
    const h = createMockApp(), root = document.createElement('div');
    document.body.append(root);
    const files = ['First', 'Second', 'Third'].map((title, index) => h.addFile('Library/Movies/' + title + '.md',
        '---\r\nType: Movie\r\nStatus: Queue\r\nQueue Position: ' + (index + 1) * 10 + '\r\nDirector: Person\r\nPrivate: [one, two] # keep\r\n---\r\nPersonal prose.\r\n') as unknown as TFile);
    const fields = (file: TFile) => splitMediaFrontmatter(h.texts.get(file.path)!).fm;
    Object.assign(h.raw.metadataCache, {getFileCache: fieldsCache});
    function fieldsCache(file: TFile) {return {frontmatter: fields(file)};}
    const entry = (file: TFile): LibraryBaseEntry => {
        const properties = fields(file);
        return {file, properties, title:file.basename, medium:'movie', year:'2001', status:String(properties.Status), cover:'art.png',
            grade:String(properties.Rating ?? ''), favorite:properties.Favorite === true, progress:null, fact:String(properties.Director),
            queuePosition:typeof properties['Queue Position'] === 'number' ? properties['Queue Position'] : null, dateAdded:''};
    };
    const animate = vi.fn(() => ({finished:Promise.resolve(), cancel:vi.fn()}));
    Object.defineProperty(HTMLElement.prototype, 'animate', {value:animate, configurable:true});
    const opened = vi.fn();
    // Exercise the row factory, genuine More button and handle handlers. Stub only
    // the art source to keep this DOM unit test entirely offline.
    const renderer = Object.assign(Object.create(LibraryBasesRenderer.prototype), {
        root, view:{app:h.app}, services:{quickSheet:opened}, nodes:new Map(), cards:new WeakMap(),
        pressTimers:new Map(), queueWritable:true, mixedMedia:false, motion:null, peers:new Map(), entries:[],
        localArtOnly:() => true, playlistMode:() => false,
        artwork:(cover:HTMLElement, _entry:LibraryBaseEntry, cls:string) => {cover.className = cls; cover.append(document.createElement('img'));},
        startDrag:vi.fn(), move:vi.fn(async () => {}), pending:new Set(),
    }) as {
        queueRow(entry:LibraryBaseEntry, position?:number):HTMLElement;
        cards:WeakMap<HTMLElement,{entry:LibraryBaseEntry}>;
        queueWritable:boolean; entries:LibraryBaseEntry[]; startDrag:ReturnType<typeof vi.fn>; move:ReturnType<typeof vi.fn>;
    };
    const rows = () => {
        const ordered = queueOrder(files.map(entry)); renderer.entries = ordered;
        // Keep the same keyed row wrappers, just as the virtual queue does.
        const rendered = ordered.map((item,index) => renderer.queueRow(item,index + 1));
        if (!root.children.length) root.append(...rendered);
        return rendered;
    };
    return {...h, root, files, fields, entry, rows, renderer, animate, opened, journal:new QueueJournal(h.app)};
}

const part = (row:HTMLElement, cls:string) => row.querySelector<HTMLElement>('.library-queue-' + cls)!;
const more = (row:HTMLElement) => row.querySelector<HTMLButtonElement>('.library-card-more')!;

afterEach(() => {
    document.body.replaceChildren(); document.documentElement.removeAttribute('data-library-reduced-motion');
    Reflect.deleteProperty(HTMLElement.prototype,'animate');
});

it('retains moved and shifted title controls, current ordinal and exact rank Undo', async () => {
    const f = fixture(), rows = f.rows(), original = new Map(f.texts);
    const before = new Map(rows.map(row => [row.dataset.path!, {row, cover:part(row,'cover'), handle:part(row,'handle'), more:more(row)}]));
    const target = f.files[2], position = movedQueuePosition(f.renderer.entries,target.path,0);
    const saved = await f.journal.setPositions([{file:target,position}]);
    expect(f.writes.map(write => write.path)).toEqual([target.path]);
    expect(f.texts.get(target.path)).toBe(original.get(target.path)!.replace('Position: 30','Position: 9'));
    const inspect = (rendered:HTMLElement[], expected:TFile[]) => {
        expect(rendered.map(row => row.dataset.path)).toEqual(expected.map(file => file.path));
        rendered.forEach((row,index) => {
            const prior = before.get(row.dataset.path!)!;
            expect(row).toBe(prior.row); expect(part(row,'position').textContent).toBe(String(index+1));
            expect(part(row,'cover')).toBe(prior.cover); expect(part(row,'handle')).toBe(prior.handle);
            expect(more(row)).toBe(prior.more);
            expect(f.renderer.cards.get(row)?.entry.queuePosition).toBe(f.fields(expected[index])['Queue Position']);
        });
        expect(f.animate).not.toHaveBeenCalled();
    };
    const moved = f.rows(); inspect(moved,[f.files[2],f.files[0],f.files[1]]);
    const handle = part(moved[0],'handle');
    handle.onpointerdown!(new MouseEvent('pointerdown') as unknown as PointerEvent);
    expect(f.renderer.startDrag.mock.calls[0][1]).toMatchObject({file:target, queuePosition:9});
    more(moved[0]).click(); expect(f.opened).toHaveBeenCalledWith(target);
    // The retained key handler captures the current entry, not the original ordinal.
    moved[0].dispatchEvent(new KeyboardEvent('keydown',{altKey:true,key:'ArrowDown',cancelable:true}));
    expect(f.renderer.move).toHaveBeenCalledWith(target.path,1);
    f.renderer.queueWritable = false;
    moved[0].dispatchEvent(new KeyboardEvent('keydown',{altKey:true,key:'ArrowDown',cancelable:true}));
    expect(f.renderer.move).toHaveBeenCalledTimes(1);
    f.renderer.queueWritable = true;
    await f.journal.undo(saved.id);
    inspect(f.rows(),f.files); expect(f.texts).toEqual(original);
});

it('keeps existing controls on an ordinal update but updates genuine content and current entry metadata', () => {
    const f = fixture(), row = f.rows()[0], cover = part(row,'cover'), handle = part(row,'handle');
    more(row).focus();
    const caller = f.entry(f.files[0]);
    const current = {...caller, queuePosition:null, status:'Completed', grade:'A'};
    expect(f.renderer.queueRow(current)).toBe(row);
    expect(part(row,'position').textContent).toBe('');
    expect(part(row,'cover')).toBe(cover); expect(part(row,'handle')).toBe(handle);
    expect(document.activeElement).toBe(more(row));
    expect(f.renderer.cards.get(row)?.entry).toBe(current);
    expect(f.animate).not.toHaveBeenCalled();
    const renamed = {...current, title:'New title', fact:'New detail', cover:'new-art.png', favorite:true};
    f.renderer.queueRow(renamed);
    expect(part(row,'title').textContent).toContain('New title');
    expect(part(row,'meta').textContent).toContain('New detail');
    expect(more(row).textContent).toContain('New title');
    expect(part(row,'handle').textContent).toContain('New title');
    expect(part(row,'cover')).not.toBe(cover);
    // A title can have fallback display metadata even when entry.fact is empty.
    const fallback = {...renamed, fact:'', properties:{...renamed.properties, Director:'', 'Created By':'First creator'}};
    f.renderer.queueRow(fallback);
    expect(part(row,'meta').textContent).toContain('First creator');
    f.renderer.queueRow({...fallback, queuePosition:7, properties:{...fallback.properties, 'Created By':'Updated creator'}},2);
    expect(part(row,'position').textContent).toBe('2');
    expect(part(row,'meta').textContent).toContain('Updated creator');
});

it.each([false,true])('only fades genuinely newly available handle, with reduced motion=%s', (reduced) => {
    const f = fixture();
    if (reduced) document.documentElement.setAttribute('data-library-reduced-motion','');
    // A new detached title has its ordinary static initial render.
    const old = f.rows()[0];
    const fresh = {...f.entry(f.files[0]),file:f.addFile('Library/Movies/New.md','') as unknown as TFile,title:'New'};
    const appeared = f.renderer.queueRow(fresh,4);
    expect(appeared.isConnected).toBe(false); expect(part(appeared,'handle')).not.toBeNull();
    expect(f.animate).not.toHaveBeenCalled();
    // Honour the existing eligibility guard: no handle or action while false.
    f.renderer.queueWritable = false; f.renderer.queueRow(f.entry(f.files[0]),1);
    expect(part(old,'handle')).toBeNull();
    f.renderer.queueWritable = true; f.renderer.queueRow(f.entry(f.files[0]),1);
    expect(part(old,'handle')).not.toBeNull();
    if (reduced) expect(f.animate).not.toHaveBeenCalled();
    else expect(f.animate).toHaveBeenCalledExactlyOnceWith([{opacity:0},{opacity:1}],{duration:160,easing:'ease-out'});
});
