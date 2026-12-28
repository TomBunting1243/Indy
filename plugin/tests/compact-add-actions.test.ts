import {afterEach, expect, it, vi} from 'vitest';
import {JackLens, defineSchema} from '../src/lens';
import {fixture, load} from './playlist-add-script-fixture';
import {installObsidianDom, Notice, Scope, setIcon} from './obsidian-mock';

const disposals: Array<() => void> = [];
afterEach(() => {
    while (disposals.length) disposals.pop()!();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

type Kind = 'tv' | 'game' | 'book';
type Row = {title: string; id?: number; file?: object; existing?: object; meta?: string};
const local = {title: 'North', file: {path: 'North.md'}, frontmatter: {tmdb_id: 12}};
const secondLocal = {title: 'Cove', file: {path: 'Cove.md'}};
const remote = {id: 15, key: '/works/OL15W', title: 'South', meta: 'Adventure · ★ 87'};
const match = {title: 'West', existing: {path: 'West.md'}};
const other = {id: 16, key: '/works/OL16W', title: 'East'};

async function lens(kind: Kind, options = {}) {
    installObsidianDom();
    if (!Reflect.has(HTMLElement.prototype, 'appendText')) {
        Object.defineProperty(HTMLElement.prototype,'appendText',{value: HTMLElement.prototype.append, configurable: true});
        disposals.push(() => {Reflect.deleteProperty(HTMLElement.prototype,'appendText');});
    }
    const f = fixture(kind === 'tv' ? 'game' : kind, false);
    const picker = f.tp.user.JackPicker();
    f.tp.user.JackPicker = () => picker;
    const open = vi.spyOn(picker, 'openSheet');
    const scope = () => ({check() {}, confirm: () => ({}), rows: () => [], destinations: ['Queue', 'Backlog', 'Index']});
    if (kind === 'tv') await load('scopedTvAddLens')(f.tp, options, scope, {});
    else await load(kind + 'AddLens')(f.tp, options, kind === 'book' ? f.openBook : scope);
    expect(open).toHaveBeenCalledOnce();
    return {spec: open.mock.calls[0][1] as Record<string, any>, jobs: f.jobs, lensSheet: f.sheet};
}

// Use the production lens's footer and selection hooks with an offline result source.
async function picker(kind: Kind, compact = true, options = {}, source = 'local', preview?: (row: Row) => Promise<unknown>) {
    const {spec, jobs, lensSheet} = await lens(kind, options);
    vi.stubGlobal('localStorage', {getItem: () => null, setItem: vi.fn()});
    class Modal {
        scope = new Scope();
        modalEl = document.createElement('div');
        contentEl = this.modalEl.createDiv();
        open() {document.body.append(this.modalEl); this.onOpen();}
        close() {this.onClose(); this.modalEl.remove();}
        onOpen() {}
        onClose() {}
    }
    const production = source === 'search' && kind !== 'book';
    const commit = vi.fn(production ? spec.commit : async () => ({queued: true}));
    const right = vi.fn(spec.swipe?.right.run);
    const left = vi.fn();
    const sheet = load('JackPicker')().openSheet({}, {
        ...spec, compact, Lens: JackLens, obsidian: {Modal, Notice, Scope, setIcon}, commit,
        source, keyOf: (r: Row) => r.id ?? r.title, secondary: undefined, saved: undefined,
        canPick: production ? spec.canPick : undefined, onPaste: undefined,
        swipe: production ? {right: {label: 'Add', run: right}, left: {label: 'Preview', run: left}} : undefined,
        sources: {local: {label: 'Library', rows: () => [local, remote, match, other, secondLocal],
            schema: defineSchema({text: ['title']}), item: (r: Row) => r},
            search: {label: 'Search', preview, remote: {key: () => null}, rows: () => [remote, other],
                schema: defineSchema({text: ['title'], fields: {title: {type: 'enum'}}}), item: (r: Row) => r}},
    });
    // The production Game canPick closure consults the sheet returned by openSheet.
    Object.defineProperty(lensSheet, 'destination', {get: () => sheet.destination});
    disposals.push(() => sheet.close());
    const root: HTMLElement = sheet.picker.root;
    const primary = root.querySelector<HTMLButtonElement>('.jp-foot .mod-cta')!;
    const destination = root.querySelector<HTMLSelectElement>('.jp-destination');
    function choose(value: string) {
        destination!.value = value;
        destination!.dispatchEvent(new Event('change', {bubbles: true}));
    }
    return {root, primary, destination, choose, sheet, commit, jobs, right, left};
}

it('keeps a blocked playthrough batch selected across click, shortcut and commit, then permits Queue', async () => {
    const {root, primary, choose, sheet, commit} = await picker('game');
    choose('In Progress');
    expect(primary.disabled).toBe(true);
    sheet.pick(local);
    expect(primary.textContent).toBe('Start playing…');
    sheet.pick(secondLocal);
    expect(primary.disabled).toBe(true);
    expect(primary.textContent).toBe('Choose one game');
    expect(primary.getAttribute('aria-label')).toBeNull();
    expect(primary.getAttribute('aria-description')).toBe('A playthrough starts with one game.');
    expect(root.querySelector('.jp-summary')?.textContent).toBe('2 games selected');
    primary.click();
    root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', metaKey: true, bubbles: true}));
    await sheet.commit();
    expect(commit).not.toHaveBeenCalled();
    choose('Queue');
    expect(sheet.selectedRows()).toEqual([local, secondLocal]);
    expect(primary.hasAttribute('aria-description')).toBe(false);
    expect(primary.disabled).toBe(false);
    expect(primary.textContent).toBe('Add 2 games to queue');
    primary.click();
    expect(commit).toHaveBeenCalledWith([local, secondLocal], 'Queue', sheet);
});

it('distinguishes a new game from a catalog match, and keeps its compact score together', async () => {
    const {root, primary, choose, sheet} = await picker('game');
    choose('In Progress');
    sheet.pick(remote);
    expect(primary.textContent).toBe('Add and start…');
    expect(root.textContent).toContain('★\u00a087');
    sheet.pick(remote);
    sheet.pick(match);
    expect(primary.textContent).toBe('Start playing…');
});

it.each([['tv','Watching','show'], ['book','Reading','book']] as const)('labels compact %s selections', async (kind, status, noun) => {
    const {root, primary, choose, sheet} = await picker(kind);
    choose(status);
    expect(primary.disabled).toBe(true);
    sheet.pick(remote);
    expect(primary.textContent).toBe('Add ' + noun);
    sheet.pick(other);
    expect(primary.textContent).toBe('Add 2 ' + noun + 's');
    sheet.pick(match);
    expect(primary.textContent).toBe('Add or update');
    expect(root.querySelector('.jp-summary')?.textContent).toBe('3 ' + noun + 's selected');
    sheet.pick(remote);
    sheet.pick(other);
    sheet.pick(local);
    expect(primary.textContent).toBe('Mark as ' + status.toLowerCase());
    if (kind === 'tv') {
        choose('Completed');
        expect(primary.textContent).toBe('Log finish…');
    }
    choose('Queue');
    expect(primary.textContent).toBe('Add 2 ' + noun + 's to queue');
});

it.each([['game','In Progress'], ['tv','Watching'], ['book','Reading']] as const)('preserves %s wide, custom and locked actions', async (kind, status) => {
    for (const [compact,options] of [[false,{}],[true,{label:'Custom'}],[true,{targetStatus:status}]] as const) {
        const {primary, sheet, destination, choose} = await picker(kind, compact, options);
        if (destination) choose(status);
        sheet.pick(local);
        expect(primary.textContent).toBe('Add to ' + status.toLowerCase());
        if (kind === 'game') {
            sheet.pick(match);
            expect(primary.disabled).toBe(true);
            expect(primary.textContent).toBe('Choose one game');
            expect(primary.getAttribute('aria-description')).toBe('A playthrough starts with one game.');
            sheet.pick(match);
            expect(primary.disabled).toBe(false);
            expect(primary.hasAttribute('aria-description')).toBe(false);
            expect(primary.textContent).toBe('Add to in progress');
        }
        disposals.pop()!();
    }
});

it('keeps the destination in the label when the compact selector is hidden', async () => {
    const {primary, destination, choose, sheet} = await picker('game');
    choose('In Progress');
    sheet.pick(local);
    destination!.hidden = true;
    sheet.picker.refreshFooter();
    expect(primary.textContent).toBe('Add to in progress');
});

it.each(['game', 'book'] as const)('leaves %s playlist actions alone', async kind => {
    installObsidianDom();
    const spec = await fixture(kind, true).open();
    expect(spec.compactDestinationActions).toBeFalsy();
});

it('keeps the blocked destination explicit when a locked game header omits it', async () => {
    const {primary, sheet, destination} = await picker('game', false, {targetStatus: 'In Progress', label: 'Choose games'});
    expect(destination).toBeNull();
    sheet.pick(local);
    sheet.pick(secondLocal);
    expect(primary.disabled).toBe(true);
    expect(primary.textContent).toBe('In progress · Choose one game');
    expect(primary.getAttribute('aria-description')).toBe('A playthrough starts with one game.');
});

it.each([
    ['book', 'Reading', 'Add book', 'Add or update'],
] as const)('uses only live %s provider receipts after a save, repick and destination change', async (kind, status, fresh, uncertain) => {
    const {sheet, primary, choose} = await picker(kind, true, {}, 'search');
    choose('Queue');
    sheet.pick(remote);
    await sheet.commit();
    expect(sheet.selectedRows()).toEqual([]);
    const undoFirst = sheet.rememberResults([remote], 'Queue');
    sheet.pick({...remote});
    choose(status);
    expect(primary.textContent).toBe(uncertain);
    sheet.pick(remote);
    sheet.pick({...remote, existing: {path: 'South.md'}});
    expect(primary.textContent).toBe('Mark as ' + status.toLowerCase());
    sheet.pick(remote);
    sheet.pick(remote);
    const undoSecond = sheet.rememberResults([remote], 'Backlog');
    undoSecond();
    expect(primary.textContent).toBe(uncertain);
    expect(sheet.savedStatus('search', remote)).toBe('Queue');
    undoFirst();
    expect(primary.textContent).toBe(fresh);
    expect(primary.disabled).toBe(false);
});

it.each([['book', 'Reading', 'book']] as const)('honours partial %s success across sources without matching by title', async (kind, status, noun) => {
    const {sheet, choose, primary} = await picker(kind, true, {}, 'search');
    choose('Queue');
    sheet.pick(remote);
    sheet.pick(other);
    await sheet.commit();
    // Only the successful row receives the queue's exact-key receipt.
    const undo = sheet.rememberResults([remote], 'Queue');
    choose(status);
    sheet.pick({...other, title: remote.title});
    expect(primary.textContent).toBe('Add ' + noun);
    sheet.pick({...remote, title: 'Updated title'});
    expect(primary.textContent).toBe('Add or update');
    sheet.picker.root.querySelector('.jp-seg-source button').click();
    expect(sheet.source).toBe('local');
    const localPrimary = sheet.picker.root.querySelector('.jp-foot .mod-cta');
    expect(localPrimary.textContent).toBe('Add or update');
    undo();
    expect(localPrimary.textContent).toBe('Add 2 ' + noun + 's');
    sheet.pick(remote);
    sheet.pick(other);
    sheet.rememberResults([remote], 'Queue');
    sheet.pick(remote);
    expect(localPrimary.textContent).toBe('Add ' + noun);
});

const guarded = [['game', 'In Progress', 'game'], ['tv', 'Watching', 'show']] as const;
const guidance = (root: HTMLElement) => root.querySelector('.jp-message[role="status"] :is(.jp-progress,.jp-toast) > span')?.textContent;
const recovery = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('.jp-message .jp-toast button[aria-description]');
function swipe(row: HTMLElement, distance: number) {
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
        row.dispatchEvent(new MouseEvent(type, {bubbles: true, clientX: type === 'pointerdown' ? 0 : distance}));
    }
}

it.each(guarded)('blocks saved %s picks, pasted links and right swipe while keeping preview, exact keys and Undo', async (kind, status, noun) => {
    const {sheet, root, primary, choose, jobs, commit, right, left} = await picker(kind, true, {}, 'search');
    choose('Queue');
    sheet.pick(remote);
    await sheet.commit();
    expect(jobs).toHaveLength(1);
    expect(sheet.selectedRows()).toEqual([]);
    const undo = sheet.rememberResults(jobs[0].searchRows, 'Queue');
    sheet.picker.refresh();
    choose(status);
    const row = root.querySelector<HTMLElement>('.jp-row')!;
    row.click();
    expect(guidance(root)).toBe('Already saved. Choose this ' + noun + ' from Library.');
    expect(recovery(root)).toBeNull();
    expect(primary.disabled).toBe(true);
    expect(sheet.selectedRows()).toEqual([]);
    sheet.select([{...remote, title: 'Renamed'}]);
    expect(sheet.selectedRows()).toEqual([]);
    swipe(row, 110);
    expect(right).not.toHaveBeenCalled();
    swipe(row, -110);
    expect(left).toHaveBeenCalledOnce();
    sheet.pick({...other, title: remote.title});
    sheet.pick(remote);
    expect(sheet.selectedRows()).toEqual([{...other, title: remote.title}]);
    expect(primary.disabled).toBe(false);
    expect(commit).toHaveBeenCalledOnce();
    expect(jobs).toHaveLength(1);
    undo();
    expect(guidance(root)).toBeUndefined();
    sheet.pick(other);
    sheet.pick(remote);
    expect(primary.textContent).toBe(kind === 'game' ? 'Add and start…' : 'Add show');
    expect(primary.disabled).toBe(false);
});

it.each(guarded)('blocks a late %s receipt across sources, commands and mixed selections without losing picks', async (kind, status, noun) => {
    const {sheet, root, primary, choose, commit, jobs} = await picker(kind, true, {}, 'search');
    choose(status);
    sheet.pick(remote);
    const undo = sheet.rememberResults([remote], 'Queue');
    expect(primary.textContent).toBe('Choose from Library');
    expect(primary.disabled).toBe(true);
    expect(guidance(root)).toBe('1 selected ' + noun + ' is already saved.');
    primary.click();
    root.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', metaKey: true, bubbles: true}));
    await sheet.commit();
    expect(commit).not.toHaveBeenCalled();
    const undoSecond = sheet.rememberResults([remote], 'Backlog');
    undoSecond();
    expect(primary.disabled).toBe(true);
    if (kind === 'tv') {
        choose('Completed');
        expect(primary.textContent).toBe('Choose from Library');
        expect(primary.disabled).toBe(true);
    }
    root.querySelector<HTMLButtonElement>('.jp-seg-source button')!.click();
    sheet.pick(local);
    const localRoot = sheet.picker.root;
    expect(localRoot.querySelector('.jp-summary').textContent).toBe('2 ' + noun + 's selected');
    expect(localRoot.querySelector('.mod-cta').disabled).toBe(true);
    await sheet.commit();
    expect(jobs).toHaveLength(0);
    expect(commit).not.toHaveBeenCalled();
    localRoot.querySelector('.jp-seg-source button:last-child').click();
    sheet.pick({...remote, existing: {path: 'South.md'}});
    expect(sheet.selectedRows()).toEqual([local]);
    expect(guidance(sheet.picker.root)).toBeUndefined();
    expect(sheet.picker.root.querySelector('.mod-cta').disabled).toBe(false);
    undo();
});

it.each(guarded)('blocks wide %s double click, clears the warning on verified refresh, and restores a selected row on Undo', async (kind, status) => {
    const {root, sheet, primary, choose, commit} = await picker(kind, false, {}, 'search');
    choose(status);
    const undo = sheet.rememberResults([remote], 'Queue');
    const row = root.querySelector<HTMLElement>('[role=option]')!;
    row.dispatchEvent(new MouseEvent('dblclick', {bubbles: true}));
    expect(guidance(root)).toContain('Already saved.');
    expect(commit).not.toHaveBeenCalled();
    const verified = {...remote, existing: {path: 'South.md'}};
    sheet.picker.setRows([verified]);
    expect(guidance(root)).toBeUndefined();
    sheet.pick(verified);
    expect(primary.disabled).toBe(false);
    sheet.pick(verified);
    undo();
    sheet.pick(remote);
    const restore = sheet.rememberResults([remote], 'Queue');
    expect(primary.disabled).toBe(true);
    restore();
    expect(primary.disabled).toBe(false);
    expect(sheet.selectedRows()).toEqual([remote]);
    expect(guidance(root)).toBeUndefined();
});

it.each(guarded)('clears only refusal guidance as %s search and filtered results change', async kind => {
    const {sheet, root, primary} = await picker(kind, true, {}, 'search');
    const results = sheet.picker;
    const undo = sheet.rememberResults([remote], 'Queue');
    const refuse = () => {
        sheet.pick(remote);
        expect(guidance(root)).toContain('Already saved.');
    };
    refuse();
    results.input.value = 'another search';
    results.input.dispatchEvent(new Event('input', {bubbles: true}));
    expect(results.items).toContain(remote);
    expect(guidance(root)).toBeUndefined();

    for (const rows of [[], [{...other, title: remote.title}]]) {
        refuse();
        results.setRows(rows);
        expect(guidance(root)).toBeUndefined();
        results.setRows([remote, other]);
        expect(guidance(root)).toBeUndefined();
    }
    refuse();
    results.setLens({tokens: [{key: 'title', negate: false, op: 'is', values: [other.title]}]});
    expect(results.rows).toContain(remote);
    expect(results.items).toEqual([other]);
    expect(guidance(root)).toBeUndefined();
    results.setLens({tokens: []});
    expect(guidance(root)).toBeUndefined();

    undo();
    sheet.pick(remote);
    sheet.rememberResults([remote], 'Queue');
    results.setLens({text: 'new query'});
    results.setRows([]);
    expect(guidance(root)).toContain('is already saved.');
    expect(primary.disabled).toBe(true);
    expect(sheet.selectedRows()).toEqual([remote]);
});

it.each(guarded)('deselects a hidden saved %s after source switch without submitting, losing newer picks or undoing', async (kind, status, noun) => {
    const {sheet, root, choose, commit, jobs} = await picker(kind, true, {}, 'search');
    choose(status);
    sheet.pick(remote);
    sheet.picker.setRows([]);
    root.querySelector<HTMLButtonElement>('.jp-seg-source button')!.click();
    const library = sheet.picker;
    library.setLens({text: 'North'});
    sheet.rememberResults([remote], 'Queue');
    sheet.pick(local);
    const button = recovery(library.root)!;
    expect(button.textContent).toBe('Deselect saved');
    expect(button.getAttribute('aria-description')).toBe('Keeps your other selections and all saved changes.');
    expect(guidance(library.root)).toBe('1 selected ' + noun + ' is already saved.');
    const undoLine = document.createElement('div');
    const undo = vi.fn();
    undoLine.createEl('button', {text: 'Undo'}).addEventListener('click', undo);
    sheet.showReceipt(undoLine, () => {});
    expect(library.root.querySelector('.jp-receipts > :last-child').contains(button)).toBe(true);
    expect(library.root.querySelector('.mod-cta').disabled).toBe(true);
    const before = library.searchRevision;
    button.focus();
    button.click();
    expect(sheet.selectedRows()).toEqual([local]);
    expect(sheet.source).toBe('local');
    expect(sheet.destination).toBe(status);
    expect(library.input.value).toBe('North');
    expect(library.searchRevision).toBe(before);
    expect(library.root.querySelector('.mod-cta').disabled).toBe(false);
    expect(library.root.querySelector('[role=option]').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(library.root.querySelector('.jp-seg-source button[aria-pressed=true]'));
    expect(recovery(library.root)).toBeNull();
    expect(sheet.savedStatus('search', remote)).toBe('Queue');
    expect(undoLine.isConnected).toBe(true);
    button.click();
    expect(sheet.selectedRows()).toEqual([local]);
    expect(undo).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(jobs).toHaveLength(0);
});

it('updates the same focused recovery action as Undo changes the count and drops only still-blocked shows', async () => {
    const {sheet, root, primary, commit} = await picker('tv', true, {}, 'search');
    const row = root.querySelector<HTMLElement>('.jp-row')!;
    row.click();
    sheet.pick(other);
    const undoFirst = sheet.rememberResults([remote], 'Queue');
    const button = recovery(root)!;
    button.focus();
    sheet.rememberResults([other], 'Backlog');
    expect(guidance(root)).toBe('2 selected shows are already saved.');
    undoFirst();
    expect(guidance(root)).toBe('1 selected show is already saved.');
    expect(document.activeElement).toBe(button);
    button.click();
    expect(sheet.selectedRows()).toEqual([remote]);
    expect(primary.disabled).toBe(false);
    expect(root.querySelectorAll('[aria-selected=true]')).toHaveLength(1);
    expect(document.activeElement).toBe(root.querySelector('.jp-results [role=listbox]'));
    expect(sheet.savedStatus('search', other)).toBe('Backlog');
    expect(commit).not.toHaveBeenCalled();
});

it('ignores obsolete recovery buttons after Undo, a replacement receipt, inert picker, step and close', async () => {
    const {sheet, root, primary} = await picker('game', true, {}, 'search');
    sheet.pick(remote);
    const undo = sheet.rememberResults([remote], 'Queue');
    const obsolete = recovery(root)!;
    obsolete.focus();
    undo();
    expect(primary.disabled).toBe(false);
    expect(recovery(root)).toBeNull();
    expect(document.activeElement).not.toBe(sheet.picker.input);
    sheet.rememberResults([remote], 'Queue');
    obsolete.click();
    const current = recovery(root)!;
    root.setAttribute('inert', '');
    current.click();
    root.removeAttribute('inert');
    sheet.step = {};
    current.click();
    sheet.step = undefined;
    expect(sheet.selectedRows()).toEqual([remote]);
    disposals.pop()!();
    current.click();
    expect(sheet.selectedRows()).toEqual([remote]);
});

it('restores the other checked TV identity without fetching until a normal highlight, even outside results', async () => {
    let finishSecond!: (details: object) => void;
    const late = new Promise<object>(resolve => {finishSecond = resolve;});
    const preview = vi.fn(async (row: Row) => row.id === other.id ? late : {title: 'Hydrated South'});
    const {sheet, root} = await picker('tv', false, {}, 'search', preview);
    const first = {...remote, year: '2020', badge: 'Watching', icon: 'tv', cover: 'https://image.tmdb.org/t/p/w342/south.jpg'};
    sheet.picker.setRows([first, other]);
    sheet.pick(first);
    sheet.pick(other);
    expect(sheet.selectedRows()).toEqual([first, other]);
    sheet.picker.setRows([other]);
    const aside = root.querySelector<HTMLElement>('.jp-aside')!;
    expect(aside.querySelector('.jp-peek-title')?.textContent).toBe('East');
    aside.scrollTop = 70;
    sheet.rememberResults([other], 'Queue');
    preview.mockClear();
    recovery(root)!.click();
    expect(sheet.selectedRows()).toEqual([first]);
    expect(aside.scrollTop).toBe(0);
    expect(aside.querySelector('.jp-outside')?.textContent).toBe('Outside results');
    expect(aside.querySelector('.jp-peek-head .jp-peek-title')?.textContent).toBe('South');
    expect(aside.querySelector('.jp-peek-sub')?.textContent).toBe('2020');
    expect(aside.querySelector('.jp-current')?.textContent).toBe('Watching');
    expect(aside.querySelector('img,.jp-bone,.jp-peek-controls')).toBeNull();
    finishSecond({title: 'Late East'});
    await late;
    await Promise.resolve();
    await Promise.resolve();
    expect(aside.textContent).not.toContain('East');
    expect(preview).not.toHaveBeenCalled();
    root.querySelector('[role=option]')!.dispatchEvent(new MouseEvent('mousemove', {bubbles: true}));
    expect(preview).toHaveBeenCalledExactlyOnceWith(first);
    await Promise.resolve();
    expect(aside.querySelector('.jp-peek-title')?.textContent).toBe('Hydrated South');
});

it('reveals a newly blocked game once per actual picker height without stealing focus or undoing', async () => {
    const {sheet} = await picker('game', true, {}, 'search');
    sheet.pick(remote);
    sheet.picker.root.querySelector('.jp-seg-source button').click();
    const root: HTMLElement = sheet.picker.root;
    sheet.modalEl.classList.add('library-mobile-sheet');
    root.style.scrollPaddingTop = '58px';
    let height = 208;
    Object.defineProperties(root, {
        clientHeight: {get: () => height},
        scrollHeight: {value: 334},
    });
    const footer = root.querySelector<HTMLElement>('.jp-foot')!;
    vi.spyOn(footer, 'getBoundingClientRect').mockImplementation(() =>
        ({top: 186 - root.scrollTop, bottom: 334 - root.scrollTop, height: 148}) as DOMRect);
    sheet.pick(local);
    const source = root.querySelector<HTMLButtonElement>('.jp-source-menu')!;
    source.focus();
    const undo = sheet.rememberResults([remote], 'Queue');
    expect(recovery(root)?.textContent).toBe('Deselect saved');
    await vi.waitFor(() => expect(root.scrollTop).toBe(126));
    expect(document.activeElement).toBe(source);
    root.scrollTop = 0;
    sheet.picker.refreshFooter();
    window.dispatchEvent(new Event('resize'));
    expect(root.scrollTop).toBe(0);
    height = 224;
    window.dispatchEvent(new Event('resize'));
    expect(root.scrollTop).toBe(110);
    expect(document.activeElement).toBe(source);
    expect(sheet.selectedRows()).toEqual([remote, local]);
    undo();
    expect(recovery(root)).toBeNull();
    expect(sheet.selectedRows()).toEqual([remote, local]);
});

const nextLayout = () => new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));

async function shortRecovery() {
    const {sheet, root} = await picker('game', true, {}, 'search');
    sheet.modalEl.classList.add('library-mobile-sheet');
    root.style.scrollPaddingTop = '58px';
    Object.defineProperties(root, {clientHeight: {value: 208}, scrollHeight: {value: 334}});
    const rect = (top: number, height: number) => ({top, height, bottom: top + height}) as DOMRect;
    const footer = root.querySelector<HTMLElement>('.jp-foot')!;
    vi.spyOn(footer, 'getBoundingClientRect').mockImplementation(() => rect(186 - root.scrollTop, 148));
    const results = root.querySelector<HTMLElement>('.jp-results')!;
    Object.defineProperties(results, {clientHeight: {value: 78}, scrollHeight: {value: 248}});
    vi.spyOn(results, 'getBoundingClientRect').mockImplementation(() => rect(136 - root.scrollTop, 78));
    return {sheet, root, results, rect};
}

it('keeps focused Search visible on a late receipt and does not queue a recenter after blur', async () => {
    const {sheet, root, rect} = await shortRecovery();
    sheet.pick(remote);
    const input = sheet.picker.input;
    vi.spyOn(input, 'getBoundingClientRect').mockImplementation(() => rect(68 - root.scrollTop, 44));
    input.focus();
    sheet.rememberResults([remote], 'Queue');
    await nextLayout();
    expect(document.activeElement).toBe(input);
    expect(input.getBoundingClientRect().top).toBeGreaterThanOrEqual(58);
    expect(guidance(root)).toBe('1 selected game is already saved.');
    expect(recovery(root)?.disabled).toBe(false);
    input.blur();
    sheet.picker.refreshFooter();
    window.dispatchEvent(new Event('resize'));
    await nextLayout();
    expect(root.scrollTop).toBe(0);
});

it('reveals the returned active option within the list and just below the sticky header after Deselect saved', async () => {
    const {sheet, root, results, rect} = await shortRecovery();
    results.querySelectorAll<HTMLElement>('[role=option]')[1].click();
    sheet.rememberResults([other], 'Queue');
    await nextLayout();
    expect(root.scrollTop).toBe(126);
    const list = results.querySelector<HTMLElement>('[role=listbox]')!;
    const option = document.getElementById(list.getAttribute('aria-activedescendant')!)!;
    expect(option.textContent).toContain(other.title);
    vi.spyOn(option, 'getBoundingClientRect').mockImplementation(() => rect(234 - root.scrollTop - results.scrollTop, 60));
    const button = recovery(root)!;
    button.focus();
    button.click();
    await nextLayout();
    expect(document.activeElement).toBe(list);
    expect(results.scrollTop).toBe(80);
    expect(root.scrollTop).toBe(96);
    expect(option.getBoundingClientRect().top).toBe(58);
    expect(option.getBoundingClientRect().bottom).toBe(results.getBoundingClientRect().bottom);
});

it.each(['clipped', 'visible', 'overlay', 'retired'])('respects the %s source fallback after recovery', async state => {
    const {sheet, root, rect} = await shortRecovery();
    sheet.pick(remote);
    sheet.rememberResults([remote], 'Queue');
    await nextLayout();
    const source = root.querySelector<HTMLElement>('.jp-seg-source button[aria-pressed=true]')!;
    vi.spyOn(source, 'getBoundingClientRect').mockImplementation(() => rect(84 - root.scrollTop, 44));
    if (state === 'visible') root.scrollTop = 12;
    const button = recovery(root)!;
    button.focus();
    button.click();
    expect(document.activeElement).toBe(source);
    if (state === 'overlay') root.createDiv({cls: 'jp-peek'});
    if (state === 'retired') disposals.pop()!();
    await nextLayout();
    expect(root.scrollTop).toBe(state === 'visible' ? 12 : state === 'clipped' ? 26 : 126);
});

it.each(['settled', 'wrapped', 'scroll', 'wheel', 'focus', 'typing', 'overlay', 'selection', 'undo', 'retired'])(
    'rechecks an initially tall recovery footer once at the same keyboard height (%s)', async state => {
        const {sheet, root, rect} = await shortRecovery();
        sheet.pick(remote);
        const undo = sheet.rememberResults([remote], 'Queue');
        const footer = root.querySelector<HTMLElement>('.jp-foot')!;
        let bottomInset = 21;
        const measure = vi.mocked(footer.getBoundingClientRect);
        measure.mockImplementation(() => rect(186 - root.scrollTop, 148 + bottomInset));
        const button = recovery(root)!;
        vi.spyOn(button, 'getBoundingClientRect').mockImplementation(() => rect(236 - root.scrollTop, 44));
        vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
        try {
            sheet.revealSavedRecovery();
            expect(root.scrollTop).toBe(72);
            if (state !== 'wrapped') bottomInset = 0;
            if (state === 'scroll') root.scrollTop = 40;
            if (state === 'wheel') root.dispatchEvent(new WheelEvent('wheel', {bubbles: true}));
            if (state === 'focus') button.focus();
            if (state === 'typing') sheet.picker.input.dispatchEvent(new Event('input', {bubbles: true}));
            if (state === 'overlay') root.createDiv({cls: 'jp-peek'});
            if (state === 'selection') sheet.pick(other);
            if (state === 'undo') undo();
            if (state === 'retired') disposals.pop()!();
            const expected = state === 'settled' ? 126 : root.scrollTop;
            vi.advanceTimersByTime(200);
            expect(root.scrollTop).toBe(expected);
            expect(measure).toHaveBeenCalledTimes(['settled', 'wrapped'].includes(state) ? 2 : 1);
            if (state === 'settled' || state === 'wrapped') {
                root.scrollTop = 12;
                bottomInset = 0;
                sheet.picker.refreshFooter();
                window.dispatchEvent(new Event('resize'));
                vi.advanceTimersByTime(500);
                expect(root.scrollTop).toBe(12);
                expect(measure).toHaveBeenCalledTimes(2);
            }
        } finally {
            vi.useRealTimers();
        }
    });
