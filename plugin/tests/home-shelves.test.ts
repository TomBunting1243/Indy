import {afterEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {renderHome, type HomeDeps} from '../src/home-view';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {checkReadingLink} from './reading-navigation';
import * as tvIndex from '../src/tv-indexed-activity';

installObsidianDom();
Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value(this: HTMLElement, text: string) {this.append(text);}});
afterEach(() => document.body.replaceChildren());

function setup(length: number, partial = false) {
    const mock = createMockApp(), root = document.body.createDiv();
    const file = mock.addFile('Library/Library.md', '') as unknown as TFile;
    const movie = Array.from({length}, (_, i) => {
        const title = 'A long coverless title with a subtitle and an edition number ' + String(i).padStart(2, '0');
        return {file: mock.addFile('Library/Movies/' + title + '.md', '') as unknown as TFile, title, year: '2022',
            frontmatter: {Type: 'movie', Title: title, Status: 'Queue', 'Date Added': '2026-12-03', Favorite: true}};
    });
    const deps: HomeDeps = {app: mock.app, rows: () => ({movie, tv: [], game: [], book: []}), now: () => new Date(2026, 11, 20),
        cover: () => '', runCommand: async () => {}, heldUntil: () => '', isMediaPending: () => partial};
    const draw = () => renderHome(root, file, deps);
    const shelves = () => [...root.querySelectorAll<HTMLElement>('.lhm-browse-shelf')];
    return {mock, root, deps, movie, draw, shelves};
}

const mode = (shelf: HTMLElement, name: string) => shelf.querySelector<HTMLButtonElement>('[data-fd-value="' + name + '"]')!;
const more = (shelf: HTMLElement) => shelf.querySelector<HTMLButtonElement>('.lhm-shelf-page button')!;
const links = (shelf: HTMLElement) => [...shelf.querySelectorAll<HTMLAnchorElement>('a.lhm-item')];

it('shows the same indexed episode count in both Home lists without looking it up twice', () => {
    const {mock, deps, draw, shelves} = setup(0);
    const show = {file: mock.addFile('Library/TV/Passage.md', '') as unknown as TFile, title: 'Passage', year: '2026',
        frontmatter: {Type: 'tv-show', Title: 'Passage', Status: 'Watching', 'Date Added': '2026-12-03', 'Total Episodes': 8}};
    deps.rows = () => ({movie: [], game: [], book: [], tv: [show]});
    deps.readMediaFolders = () => {throw new Error('Unexpected folder read outside the index');};
    const indexed = vi.spyOn(tvIndex, 'indexedTvActivity').mockReturnValue([
        {date: '2026-12-18', label: 'Episode 2'}, {date: '2026-12-12', label: 'Episode 1'}
    ]);
    try {
        const release = draw();
        const lists = shelves();
        expect(lists).toHaveLength(2);
        for (const shelf of lists) {
            expect(links(shelf)[0].querySelector('.lhm-shelf-detail')?.textContent).toContain('2 of 8');
        }
        expect(indexed).toHaveBeenCalledOnce();
        expect(mock.writes).toEqual([]);
        release();
    } finally {
        indexed.mockRestore();
    }
});

it('keeps each view local and restores the same cover position and links', () => {
    const {draw, shelves, mock} = setup(7);
    draw();
    const [active, recent] = shelves();
    const strip = active.querySelector<HTMLElement>('.lhm-flow')!, first = links(active)[0];
    strip.scrollLeft = 127;
    mode(active, 'covers').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
    expect(document.activeElement).toBe(mode(active, 'list'));
    expect(links(active)[0]).toBe(first);
    expect(first.querySelector('.lhm-shelf-detail')?.textContent).toContain('Movie · 2022 · Queue');
    expect(mode(recent, 'covers').getAttribute('aria-checked')).toBe('true');
    strip.scrollLeft = 0;
    mode(active, 'covers').click();
    expect(strip.scrollLeft).toBe(127);
    mode(recent, 'list').click();
    expect(links(recent)[0].querySelector('.lhm-shelf-detail')?.textContent).toContain('Added 3 Dec');
    const release = draw();
    expect(mode(shelves()[1], 'list').getAttribute('aria-checked')).toBe('true');
    first.click();
    expect(mock.opened).toEqual([]);
    release();
    expect(mock.writes).toEqual([]);
});

it.each([0, 1])('reveals bounded pages on shelf %i and opens the exact new link', index => {
    const {draw, shelves, mock} = setup(35, true);
    const release = draw(), shelf = shelves()[index];
    mode(shelf, 'list').click();
    expect(links(shelf)).toHaveLength(16);
    expect(shelf.querySelector('.lhm-count')?.textContent).toBe('35+');
    expect(more(shelf).textContent).toBe('Show 16 more');
    more(shelf).click();
    expect(links(shelf)).toHaveLength(32);
    expect(document.activeElement).toBe(links(shelf)[16]);
    expect(more(shelf).textContent).toBe('Show 3 more');
    more(shelf).click();
    expect(links(shelf)).toHaveLength(35);
    expect(more(shelf).hidden).toBe(true);
    expect(links(shelves()[1 - index])).toHaveLength(16);
    const last = links(shelf)[34], path = last.getAttribute('data-href')!;
    checkReadingLink(mock.app, last);
    const opened = mock.opened.length;
    expect(opened).toBe(5);
    expect(mock.opened.every(entry => entry.file === mock.files.get(path))).toBe(true);
    mock.addFile(path, 'replacement');
    last.click();
    expect(mock.opened).toHaveLength(opened);
    expect(mock.writes).toEqual([]);
    release();
});

it('retains a compact followed playlist destination when there are only two titles', () => {
    const {draw, shelves, mock, deps, movie} = setup(1);
    const playlist = mock.addFile('Library/Movies/Playlists/Weekend.md', '');
    Object.assign(mock.raw.metadataCache, {getFileCache: () => ({frontmatter: movie[0].frontmatter})});
    deps.followed = () => [{file: playlist, title: 'Weekend', done: 1, total: 3, next: movie[0].file}] as unknown as ReturnType<NonNullable<HomeDeps['followed']>>;
    const release = draw(), [active, recent] = shelves();
    for (const shelf of [active, recent]) {
        expect(shelf.querySelector('.is-compact-rows')).toBeTruthy();
        expect(shelf.querySelector('.lhm-shelf-view')).toBeNull();
    }
    const first = links(active)[0];
    expect(first.querySelector('.lhm-shelf-detail')?.textContent).toContain('Playlist · 1 of 3 · Next:');
    first.click();
    expect(mock.opened[0].file).toBe(playlist);
    release();
});

it('ignores malformed years and uses the first valid creator alias on an undated cover', () => {
    const {draw, shelves, movie} = setup(3);
    Object.assign(movie[0], {year: {value: 1980}});
    Object.assign(movie[1], {year: ['1981']});
    Object.assign(movie[0].frontmatter, {Director: [{name: 'Unknown'}, '[[People/Director|Ada]]', 'Grace']});
    const release = draw(), [active] = shelves();
    const find = (index: number) => links(active).find(link => link.getAttribute('data-href') === movie[index].file.path)!;
    expect(find(0).querySelector('.lhm-identity')?.textContent).toBe('Movie · Ada');
    expect(find(1).querySelector('.lhm-identity')?.textContent).toBe('Movie');
    mode(active, 'list').click();
    for (const index of [0, 1]) expect(find(index).textContent).not.toMatch(/1980|1981|\[object Object\]/u);
    release();
});

it('synchronizes the month chooser, committed bar and finished titles across New Year and redraws', () => {
    const {root, draw, movie, deps, mock} = setup(2);
    deps.now = () => new Date(2026, 0, 20);
    Object.assign(movie[0].frontmatter, {Status: 'Completed', 'Date Completed': '2025-12-14'});
    Object.assign(movie[1].frontmatter, {Status: 'Completed', 'Date Completed': '2026-01-03'});
    draw();
    const chooser = () => root.querySelector<HTMLSelectElement>('.lhm-month-choice')!;
    const choose = (key: string) => {
        chooser().value = key;
        chooser().dispatchEvent(new Event('change', {bubbles: true}));
    };
    const bars = () => [...root.querySelectorAll<HTMLButtonElement>('.lhm-column')];
    const finished = () => [...root.querySelectorAll('.lhm-lists > section:first-child .lhm-row-title')].map(el => el.textContent);
    expect(chooser().options).toHaveLength(13);
    expect(chooser().options[0].textContent).toBe('Last 12 months');
    expect(chooser().options[1].value).toBe('2025-02');
    expect(chooser().options[11].textContent).toContain('2025 · 1 finish');
    expect(chooser().options[12].value).toBe('2026-01');
    expect(bars()).toHaveLength(12);
    choose('2025-12');
    choose('2025-12');
    expect(finished()).toEqual([movie[0].title]);
    expect(bars()[10].getAttribute('aria-pressed')).toBe('true');
    bars()[11].focus();
    expect(root.querySelector('.lhm-readout-title')?.textContent).toContain('2026');
    expect(chooser().value).toBe('2025-12');
    expect(finished()).toEqual([movie[0].title]);
    bars()[11].click();
    expect(chooser().value).toBe('2026-01');
    expect(finished()).toEqual([movie[1].title]);
    const release = draw();
    expect(chooser().value).toBe('2026-01');
    choose('2025-02');
    expect(finished()).toEqual([]);
    expect(root.querySelector('.lhm-lists .lhm-empty')?.textContent).toContain('Nothing finished');
    root.querySelector<HTMLButtonElement>('.lhm-review-head .lhm-clear:not(.lhm-reviews-link)')!.click();
    expect(chooser().value).toBe('');
    expect(finished()).toEqual([movie[1].title, movie[0].title]);
    bars()[10].click();
    choose('');
    expect(bars().some(bar => bar.getAttribute('aria-pressed') === 'true')).toBe(false);
    expect(finished()).toHaveLength(2);
    expect(mock.writes).toEqual([]);
    release();
});

it('omits the chooser for an empty year and qualifies incomplete month counts', () => {
    const {draw, root, movie} = setup(1, true);
    draw();
    expect(root.querySelector('.lhm-month-choice')).toBeNull();
    Object.assign(movie[0].frontmatter, {Status: 'Completed', 'Date Completed': '2026-12-14'});
    const release = draw();
    const options = root.querySelectorAll('.lhm-month-choice option');
    expect(options[1].textContent).toContain('0 finishes so far');
    expect(options[12].textContent).toContain('1 finish so far');
    release();
});

// Supply the active pane and layout that the DOM mock cannot model itself.
function focusedHome(count = 20, {left = 0, width = 200, cover = 100, step = 100} = {}) {
    const f = setup(count);
    const pane = document.body.createDiv({cls: 'workspace-leaf mod-active'});
    pane.append(f.root);
    f.mock.setActive(f.mock.files.get('Library/Library.md') as ReturnType<typeof f.mock.addFile>);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const prior = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    let hit: Element | null = null;
    Object.defineProperty(document, 'elementFromPoint', {configurable: true, value: () => hit});
    const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
        hit = this;
        const strip = this.closest<HTMLElement>('.lhm-flow');
        const x = this.matches('.lhm-item') && strip ? [...strip.children].indexOf(this) * step - strip.scrollLeft : 0;
        return new DOMRect(left + x, 50, this.matches('.lhm-flow') ? width : cover, 44);
    });
    const reset = () => {
        bounds.mockRestore();
        vi.restoreAllMocks();
        if (prior) Object.defineProperty(document, 'elementFromPoint', prior);
        else Reflect.deleteProperty(document, 'elementFromPoint');
    };
    return {...f, pane, reset};
}

it('keeps Home controls on their own shelf through redraw, without switching modes or paging', () => {
    const f = focusedHome();
    try {
        f.draw();
        mode(f.shelves()[1], 'list').focus();
        f.draw();
        expect(document.activeElement).toBe(mode(f.shelves()[1], 'list'));
        expect(mode(f.shelves()[1], 'covers').getAttribute('aria-checked')).toBe('true');
        more(f.shelves()[0]).focus();
        f.movie.pop();
        f.draw();
        expect(document.activeElement).toBe(more(f.shelves()[0]));
        expect(more(f.shelves()[0]).textContent).toBe('Show 3 more');
        expect(links(f.shelves()[0])).toHaveLength(16);
        expect(f.mock.writes).toEqual([]);
    } finally { f.reset(); }
});

it('follows a reordered exact cover horizontally only, refusing replacements and scrolled-away targets', () => {
    const f = focusedHome(5);
    try {
        f.draw();
        const strip = (i: number) => f.shelves()[i].querySelector<HTMLElement>('.lhm-flow')!;
        const prior = f.movie[0];
        f.pane.scrollTop = 90;
        links(f.shelves()[0])[0].focus();
        f.movie.push(f.movie.shift()!);
        f.draw();
        expect(document.activeElement).toBe(links(f.shelves()[0])[4]);
        expect(strip(0).scrollLeft).toBe(300);
        expect(strip(1).scrollLeft).toBe(0);
        expect(f.pane.scrollTop).toBe(90);
        f.movie[4] = {...prior, file: f.mock.addFile(prior.file.path,'replacement') as unknown as TFile};
        f.draw();
        expect(document.activeElement).not.toBe(links(f.shelves()[0])[4]);
        links(f.shelves()[0])[0].focus({preventScroll: true});
        strip(0).scrollLeft = 300;
        f.draw();
        expect(document.activeElement).toBe(document.body);
        expect(f.mock.opened).toEqual([]);
    } finally { f.reset(); }
});

it.each([0, 1])('reveals a clipped cover at the nearest complete snap on shelf %i and keeps visible offsets on redraw', index => {
    const f = focusedHome(10, {left: 24, width: 342, cover: 110, step: 122});
    const shelf = () => f.shelves()[index];
    const strip = () => shelf().querySelector<HTMLElement>('.lhm-flow')!;
    const target = () => links(shelf())[4];
    const offset = (x: number) => {
        strip().scrollLeft = x;
        strip().dispatchEvent(new Event('scroll'));
    };
    try {
        f.draw();
        f.pane.scrollTop = 90;
        document.body.classList.add('library-keyboard');
        offset(244);
        expect(target().getBoundingClientRect().right).toBe(378);
        target().focus({preventScroll: true});
        expect(strip().scrollLeft).toBe(366);
        expect(target().getBoundingClientRect().right).toBeLessThanOrEqual(366);
        offset(244);
        f.draw();
        expect(document.activeElement).toBe(target());
        expect(strip().scrollLeft).toBe(366);
        offset(305);
        f.draw();
        expect(strip().scrollLeft).toBe(305);
        expect(document.activeElement).toBe(target());
        links(shelf())[2].focus({preventScroll: true});
        expect(strip().scrollLeft).toBe(244);
        expect(f.pane.scrollTop).toBe(90);
        expect(f.mock.opened).toEqual([]);
    } finally { document.body.classList.remove('library-keyboard'); f.reset(); }
});

it('preserves the actual month control without changing selection or reclaiming another owner’s focus', () => {
    const f = focusedHome(3);
    try {
        Object.assign(f.movie[0].frontmatter, {Status: 'Completed', 'Date Completed': '2026-12-14'});
        const chooser = () => f.root.querySelector<HTMLSelectElement>('.lhm-month-choice')!;
        const bar = (i: number) => f.root.querySelectorAll<HTMLButtonElement>('.lhm-column')[i];
        const clear = () => f.root.querySelector<HTMLButtonElement>('.lhm-review-head .lhm-clear:not(.lhm-reviews-link)')!;
        f.draw();
        chooser().focus();
        f.draw();
        expect(document.activeElement).toBe(chooser());
        bar(11).click();
        expect(f.root.querySelector('.lhm-year .lhm-clear')?.textContent).toBe('Your 2026');
        expect(clear().textContent).toBe('Show recent');
        clear().focus();
        f.draw();
        expect(document.activeElement).toBe(clear());
        expect(chooser().value).toBe('2026-12');
        bar(10).focus();
        f.deps.now = () => new Date(2027, 0, 20);
        f.draw();
        expect(document.activeElement).toBe(bar(9));
        expect(chooser().value).toBe('2026-12');
        clear().focus();
        f.draw();
        expect(document.activeElement).toBe(clear());
        const dialog = document.body.createDiv({cls:'modal'});
        f.draw();
        expect(document.activeElement).toBe(document.body);
        dialog.remove();
        chooser().focus();
        const other = document.body.createEl('button');
        f.deps.cover = () => {other.focus(); return '';};
        f.draw();
        expect(document.activeElement).toBe(other);
    } finally { f.reset(); }
});

it('keeps a followed playlist distinct from the next film and refuses a replacement at the same path', () => {
    const f = focusedHome(1);
    try {
        let playlist = f.mock.addFile('Library/Movies/Playlists/Weekend.md', '');
        Object.assign(f.mock.raw.metadataCache, {getFileCache: () => ({frontmatter: f.movie[0].frontmatter})});
        f.deps.followed = () => [{file: playlist, title: 'Weekend', done: 1, total: 3, next: f.movie[0].file}] as unknown as ReturnType<NonNullable<HomeDeps['followed']>>;
        const destination = () => links(f.shelves()[0]).find(el => el.getAttribute('data-href') === playlist.path)!;
        f.draw();
        destination().focus();
        f.draw();
        expect(document.activeElement).toBe(destination());
        playlist = f.mock.addFile(playlist.path, 'replacement');
        f.draw();
        expect(document.activeElement).toBe(document.body);
        expect(f.mock.opened).toEqual([]);
    } finally { f.reset(); }
});
