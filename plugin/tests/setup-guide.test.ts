import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {installObsidianDom} from './obsidian-mock';
import {mountSetupGuide} from '../src/setup-guide';
import {drawGuideCover, drawGuideStill} from '../src/setup-guide-images';
import {
    createPractice, guideAirDates, guideBase, guideEpisodes, guideFolder, guidePages, guideRecord,
    matchesGuideExample, type GuideView, type GuideVisit,
} from '../src/setup-guide-model';

installObsidianDom();
let controller: AbortController;
let dialog: HTMLDialogElement;
let title: HTMLElement;
let tools: HTMLElement;
let host: HTMLElement;
const request = vi.fn();
const restore: Array<() => void> = [];

function domMethod(proto: object, name: string, value: unknown) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (descriptor) return;
    Object.defineProperty(proto, name, {configurable: true, value});
    restore.push(() => {Reflect.deleteProperty(proto, name);});
}

beforeEach(() => {
    domMethod(HTMLElement.prototype, 'appendText', function (this: HTMLElement, text: string) {this.append(text);});
    domMethod(DocumentFragment.prototype, 'createSpan', HTMLElement.prototype.createSpan);
    domMethod(DocumentFragment.prototype, 'createDiv', HTMLElement.prototype.createDiv);
    vi.stubGlobal('fetch', request);
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'clear').mockImplementation(() => {});
    dialog = document.body.createEl('dialog');
    dialog.open = true;
    title = dialog.createEl('h2', {text: 'Welcome to Library', attr: {tabindex: '-1'}});
    tools = dialog.createDiv('library-guide-tools');
    host = dialog.createDiv();
    controller = new AbortController();
});

afterEach(() => {
    controller.abort();
    dialog.remove();
    for (const release of restore.splice(0)) release();
    try {
        expect(request).not.toHaveBeenCalled();
        expect(Storage.prototype.getItem).not.toHaveBeenCalled();
        expect(Storage.prototype.setItem).not.toHaveBeenCalled();
        expect(Storage.prototype.removeItem).not.toHaveBeenCalled();
        expect(Storage.prototype.clear).not.toHaveBeenCalled();
    } finally {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    }
});

function mount(visit: GuideVisit = {}, handbook = false, replay = false) {
    controller.abort();
    host.replaceChildren();
    tools.replaceChildren();
    title.textContent = 'Welcome to Library';
    controller = new AbortController();
    const returnToSetup = vi.fn();
    mountSetupGuide(host, controller.signal, tools, handbook, title, visit, {replay, returnToSetup});
    return returnToSetup;
}

function el<T extends HTMLElement = HTMLElement>(selector: string, parent = host) {
    const item = parent.querySelector<T>(selector);
    expect(item, selector).toBeTruthy();
    return item!;
}
function button(label: string, parent = host) {
    const match = [...parent.querySelectorAll<HTMLButtonElement>('button')].find(item =>
        !item.closest('[hidden]') && (item.textContent?.trim() === label || item.getAttribute('aria-label') === label));
    expect(match, label).toBeDefined();
    return match!;
}
const tool = (label: string) => button(label, tools);
const view = (expected: GuideView) => expect(el('.ls-workflow').dataset.view).toBe(expected);
const cancel = () => dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
const key = (target: Element, name: string, options: KeyboardEventInit = {}) =>
    target.dispatchEvent(new KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true, ...options}));
function type(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
}

const pickerInput = () => el<HTMLInputElement>('.jp-input');
const matches = () => [...host.querySelectorAll<HTMLButtonElement>('.jp-results [role=option]')];
function pick(year: number) {
    const option = matches().find(row => row.textContent?.includes(String(year)));
    expect(option, 'Vertigo ' + year).toBeDefined();
    option!.click();
}
const submit = () => el<HTMLButtonElement>('.jp-actions .mod-cta');
const searchInput = () => el<HTMLInputElement>('input[role=combobox]');
function search(query: string) {
    type(searchInput(), query);
    return [...host.querySelectorAll<HTMLElement>('[role=listbox] [role=option]')];
}

it('starts in the real Add movie picker with two different matches and nothing selected', () => {
    mount();
    view('add');
    expect(title.textContent).toBe('Practice');
    expect(el('.ls-workflow__safe', dialog).textContent).toBe('Sample art. Your vault stays unchanged');
    expect(el('.ls-workflow__safe-phone').textContent?.trim()).toBe('Sample art. Your vault stays unchanged.');
    expect(pickerInput().value).toBe('Vertigo');
    expect(matches()).toHaveLength(2);
    expect(matches().every(row => row.textContent?.includes('Vertigo'))).toBe(true);
    expect(matches().map(row => row.textContent).join(' ')).toContain('1958');
    expect(matches().map(row => row.textContent).join(' ')).toContain('2019');
    expect(matches().every(row => row.getAttribute('aria-selected') === 'false')).toBe(true);
    expect(submit().disabled).toBe(true);
    expect(el('[data-value="Queue"]').getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.ls-guide__tile, .ls-guide__next')).toBeNull();
    expectLocalMedia();
});

it('explains status while its menu is open and restores the note cue on dismissal', () => {
    const practice = createPractice();
    practice.view = 'note';
    practice.id = 'book';
    mount({practice});
    const cue = el('.ls-workflow__hint');
    const original = cue.textContent;
    expect(original).toBeTruthy();
    el('[data-fd-control="guide-status"]').click();
    expect(dialog.querySelector('[role="menu"]')).toBeTruthy();
    expect(cue.textContent).toBe('A status shows your plans or progress, like Queue for what’s next.');
    expect(cancel()).toBe(false);
    expect(dialog.querySelector('[role="menu"]')).toBeNull();
    view('note');
    expect(cue.textContent).toBe(original);
});

it.each([
    [1958, 'Alfred Hitchcock', 'Jeon Kye-soo'],
    [2019, 'Jeon Kye-soo', 'Alfred Hitchcock'],
] as const)('adds the %i match once, stays on Add and opens only its own note', async (year, director, other) => {
    mount();
    pick(year);
    const commit = submit();
    expect(commit.textContent).toContain('Add to queue');
    expect(commit.disabled).toBe(false);
    commit.click();
    commit.click();
    await vi.waitFor(() => expect(host.querySelector('.ls-add__receipt')).toBeTruthy());
    view('add');
    const receipt = el('.ls-add__receipt');
    expect(receipt.textContent).toContain('Vertigo');
    expect(button('Undo', receipt).disabled).toBe(false);
    button('Open', receipt).click();
    view('note');
    expect(el('h1').textContent).toContain('Vertigo ' + year);
    expect(host.textContent).toContain(director);
    expect(host.textContent).not.toContain(other);
    expect(host.textContent).toContain('Queue');
    expectLocalMedia();
    tool('Search').click();
    const results = search('Vertigo');
    expect(results).toHaveLength(1);
    expect(results[0].textContent).toContain(director);
    expect(search(other)).toHaveLength(0);
    expect(search('kind:movie year:' + year)).toHaveLength(1);
    tool('Back').click();
    view('note');
    tool('Back').click();
    view('add');
    button('Undo', el('.ls-add__receipt')).click();
    view('add');
    expect(pickerInput().value).toBe('Vertigo');
    expect(host.querySelector('.ls-add__receipt')).toBeNull();
    tool('Search').click();
    expect(search('Vertigo')).toHaveLength(0);
});

it('filters only added records and handles arrows, IME, opening and Back from a search', () => {
    mount();
    tool('Search').click();
    view('search');
    const input = searchInput();
    expect(document.activeElement).toBe(input);
    const rows = search('');
    expect(rows).toHaveLength(3);
    expect(rows.map(row => row.textContent).join(' ')).not.toContain('Vertigo');
    key(input, 'ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(rows[1].id);
    key(input, 'Enter', {isComposing: true});
    view('search');
    expect(search('not a real title')).toHaveLength(0);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    expect(search('978-0-345-33968-3')).toHaveLength(1);
    key(input, 'Enter');
    view('note');
    expect(el('h1').textContent).toContain('The Hobbit');
    expect(cancel()).toBe(false);
    view('search');
    expect(searchInput().value).toBe('978-0-345-33968-3');
    expect(search('CBS')[0].textContent).toContain('The Twilight Zone');
    expect(search('Switch')[0].textContent).toContain('A Short Hike');
    expectLocalMedia();
    key(searchInput(), 'Escape');
    view('add');
    expect(cancel()).toBe(true);
});

it('restores search and navigation after replay, undoes reset, and isolates new dialogs', () => {
    const visit: GuideVisit = {};
    mount(visit);
    tool('Search').click();
    const row = search('Tolkien')[0];
    row.click();
    view('note');
    mount(visit);
    view('note');
    expect(el('h1').textContent).toContain('The Hobbit');
    tool('Reset').click();
    view('add');
    expect(pickerInput().value).toBe('Vertigo');
    button('Undo').click();
    view('note');
    tool('Back').click();
    view('search');
    expect(host.querySelectorAll('[role=option]')).toHaveLength(1);
    mount();
    view('add');
    row.click();
    view('add');
    tool('Search').click();
    expect(searchInput().value).toBe('');
    expect(host.querySelectorAll('[role=option]')).toHaveLength(3);
});

it('ignores detached actions and stops responding after the setup owner aborts', () => {
    mount();
    const openSearch = tool('Search');
    openSearch.click();
    const oldRow = search('The Hobbit')[0];
    const oldInput = searchInput();
    tool('Back').click();
    oldRow.click();
    key(oldInput, 'Enter');
    view('add');
    const reset = tool('Reset');
    const visit: GuideVisit = {};
    mount(visit);
    tool('Search').click();
    reset.click();
    view('search');
    const current = search('The Hobbit')[0];
    controller.abort();
    expect(dialog.hasAttribute('data-view')).toBe(false);
    expect(cancel()).toBe(true);
    current.click();
    expect(visit.practice?.view).toBe('search');
});

it('opens the handbook directly and can return to it from a practice exercise', () => {
    mount({}, true);
    view('handbook');
    expect(title.textContent).toBe('Indy handbook');
    expect(document.activeElement).toBe(tool('Back'));
    tool('Back').click();
    view('add');
    tool('Handbook').click();
    const chapters = [...host.querySelectorAll<HTMLButtonElement>('.ls-handbook__topics button')];
    const select = el<HTMLSelectElement>('.ls-handbook__select');
    expect(chapters).toHaveLength(6);
    for (const chapter of chapters) {
        chapter.click();
        expect(select.value).toBe(chapter.textContent);
        expect(el('article h3').textContent).toBe(chapter.textContent);
    }
    select.value = 'Find titles again';
    select.dispatchEvent(new Event('change', {bubbles: true}));
    button('Try finding The Hobbit').click();
    view('search');
    expect(host.querySelectorAll('[role=option]')).toHaveLength(1);
    expect(el('[role=option]').textContent).toContain('The Hobbit');
    tool('Back').click();
    view('handbook');
    button('Add your first movie').click();
    button('Try adding Vertigo').click();
    view('add');
    expect(pickerInput().value).toBe('Vertigo');
});

it('returns from the handbook to the exact invoking tool', () => {
    mount();
    const handbook = tool('Handbook');
    handbook.click();
    expect(document.activeElement).toBe(tool('Back'));
    expect(cancel()).toBe(false);
    view('add');
    expect(document.activeElement).toBe(handbook);
});

it('adds a plain manual title with no catalog credits, year, cover or markup', () => {
    const visit: GuideVisit = {};
    mount(visit);
    button('Add without lookup').click();
    view('manual');
    const name = 'An _untitled_ film';
    const input = el<HTMLInputElement>('.jp-step input[aria-label=Title]');
    for (const invalid of [' ', '../invalid']) {
        type(input, invalid);
        expect(submit().disabled).toBe(true);
    }
    type(input, name);
    submit().click();
    view('manual');
    type(el<HTMLInputElement>('.jp-step input[aria-label=Title]'), name);
    expect(submit().disabled).toBe(true);
    button('Open', el('.ls-add__receipt')).click();
    view('note');
    expect(el('h1').textContent).toBe(name);
    expect(host.querySelector('h1 em, h1 strong, img')).toBeNull();
    expect(host.textContent).not.toContain('Hitchcock');
    controller.abort();
    const item = visit.practice!.items.find(entry => entry.manual)!;
    expect(item).toMatchObject({title: name, creator: '', year: 0, inLibrary: true});
    expect(guideBase(item)).toBe(name);
    expect(guideRecord(item).rows).toHaveLength(0);
    expect(matchesGuideExample(item, 'Kim Novak')).toBe(false);
});

it('retains the chosen destination, receipt and Undo across setup replay without sharing a visit', () => {
    const visit: GuideVisit = {};
    const exit = mount(visit);
    expect(tool('Skip to setup')).toBeDefined();
    pick(1958);
    el('[data-value=Backlog]').click();
    submit().click();
    view('add');
    expect(exit).not.toHaveBeenCalled();
    tool('Set up collections').click();
    expect(exit).toHaveBeenCalledOnce();
    mount(visit, false, true);
    expect(tool('Back to setup')).toBeDefined();
    button('Open', el('.ls-add__receipt')).click();
    expect(host.textContent).toContain('Backlog');
    tool('Back').click();
    button('Undo', el('.ls-add__receipt')).click();
    expect(el('[data-value=Backlog]').getAttribute('aria-pressed')).toBe('true');
    expect(matches().find(row => row.getAttribute('aria-selected') === 'true')?.textContent).toContain('1958');
    mount();
    expect(el('[data-value=Queue]').getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.ls-add__receipt')).toBeNull();
});

it('switches Add media from the picker title and scopes the Library source to that medium', () => {
    mount();
    const heading = el('.jp-title[role=button]');
    key(heading, 'Enter');
    const choices = [...dialog.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')];
    expect(choices).toHaveLength(4);
    const books = choices.find(choice => /book/i.test(choice.textContent ?? ''))!;
    books.click();
    expect(dialog.querySelector('[role=menu]')).toBeNull();
    expect(el('.jp-title').textContent).toMatch(/book/i);
    button('Library', el('.jp-seg-source')).click();
    type(pickerInput(), '');
    const library = matches();
    expect(library).toHaveLength(1);
    expect(library[0].textContent).toContain('The Hobbit');
    el('.jp-title').click();
    expect(dialog.querySelector('[role=menu]')).toBeTruthy();
    controller.abort();
    expect(dialog.querySelector('[role=menu]')).toBeNull();
});

it('supports picker keyboard selection and commits only with the explicit shortcut', async () => {
    mount();
    const input = pickerInput();
    input.focus();
    key(input, 'ArrowDown');
    const list = el('.jp-results [role=listbox]');
    expect(document.activeElement).toBe(list);
    key(list, 'Enter');
    expect(matches().filter(row => row.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    expect(host.querySelector('.ls-add__receipt')).toBeNull();
    // Picking redraws the listbox. Send the shortcut to its restored focus target.
    expect(document.activeElement).toBe(el('.jp-results [role=listbox]'));
    key(document.activeElement!, 'Enter', {ctrlKey: true});
    await vi.waitFor(() => expect(host.querySelector('.ls-add__receipt')).toBeTruthy());
    view('add');
    button('Undo', el('.ls-add__receipt')).click();
    expect(matches().filter(row => row.getAttribute('aria-selected') === 'true')).toHaveLength(1);
});

it('keeps both Vertigo records and all other offline metadata distinct in catalog searches', () => {
    const {items} = createPractice();
    const ids = (query: string) => items.filter(item => matchesGuideExample(item, query)).map(item => item.id);
    const record = (id: string) => guideRecord(items.find(item => item.id === id)!);
    expect(ids('Vertigo')).toEqual(['movie', 'alternate']);
    for (const [term, id] of [
        ['kind:movie year:1958', 'movie'], ['Kim Novak', 'movie'], ['director:Hitchcock', 'movie'],
        ['kind:movie year:2019', 'alternate'], ['Jeon Kye-soo', 'alternate'], ['Chun Woo-hee', 'alternate'],
        ['creator:Serling', 'tv'], ['CBS', 'tv'], ['69455', 'tv'], ['Time Enough at Last', 'tv'],
        ['Perchance to Dream', 'tv'], ['A World of His Own', 'tv'], ['1959-11-27', 'tv'],
        ['year:1937', 'book'], ['ISBN-10: 0 345 33968 1', 'book'], ['ISBN-13: 978 0 345 33968 3', 'book'],
        ['978-0-345-33968-3', 'book'], ['author:Tolkien', 'book'], ['Switch', 'game'], ['developer:Robinson-Yu', 'game'],
    ]) expect(ids(term), term).toEqual([id]);
    for (const term of ['kind:tv year:1958', 'kind:game Kim Novak', 'year:195', 'year:19580', '978-0-345-33968-4']) {
        expect(ids(term), term).toEqual([]);
    }
    expect(record('movie').facts).toContain('2h 8m');
    expect(record('alternate').facts).toContain('1h 54m');
    expect(record('movie').rows.flat().join(' ')).toContain('James Stewart');
    expect(record('alternate').rows.flat().join(' ')).not.toContain('Hitchcock');
    expect(record('tv').rows.flat().join(' ')).toContain('156 episodes');
    expect(record('book').rows.flat().join(' ')).toContain('Del Rey');
    expect(record('game').rows.flat().join(' ')).toContain('Nintendo Switch');
    expect(guidePages).toBe(320);
    expect(guideEpisodes).toHaveLength(36);
    expect(guideAirDates).toHaveLength(36);
    expect(guideEpisodes.slice(7, 9)).toEqual(['Time Enough at Last', 'Perchance to Dream']);
    expect(guideAirDates.slice(7, 9)).toEqual(['1959-11-20', '1959-11-27']);
    expect(guideAirDates[35]).toBe('1960-07-01');
    expect(guideFolder('game')).toBe('Library/Video Games');
});

function expectLocalMedia() {
    expect(host.querySelectorAll('a[href], image, [srcset], source, iframe, object, embed, link[href]')).toHaveLength(0);
    for (const image of host.querySelectorAll('img')) {
        const source = image.getAttribute('src') ?? '';
        const match = /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/]+={0,2})$/u.exec(source);
        expect(Boolean(match), image.className).toBe(true);
        const bytes = atob(match![2]);
        const signature = match![1] === 'jpeg' ? bytes.startsWith('\xff\xd8\xff') : match![1] === 'png'
            ? bytes.startsWith('\x89PNG\r\n\x1a\n') : bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP';
        expect(signature).toBe(true);
        expect(image.alt).toBe('');
    }
}

it('renders five distinct local covers and four distinct local stills with safe decode failure', () => {
    for (const item of createPractice().items) drawGuideCover(host.createDiv(), item.medium, item.id === 'alternate');
    for (const medium of ['movie', 'game'] as const) {
        drawGuideStill(host.createDiv(), medium, 'left');
        drawGuideStill(host.createDiv(), medium, 'right');
    }
    expectLocalMedia();
    expect(host.querySelectorAll('img.ls-guide-cover-image')).toHaveLength(5);
    expect(host.querySelectorAll('img.ls-guide-still-image')).toHaveLength(4);
    expect(new Set([...host.querySelectorAll('img')].map(image => image.src)).size).toBe(9);
    for (const selector of ['img.ls-guide-cover-image', 'img.ls-guide-still-image']) {
        const image = el(selector);
        const parent = image.parentElement!;
        image.dispatchEvent(new Event('error'));
        image.dispatchEvent(new Event('error'));
        expect(image.isConnected).toBe(false);
        expect(parent.querySelectorAll('svg')).toHaveLength(1);
    }
    const stale = el('img');
    const parent = stale.parentElement!;
    stale.remove();
    stale.dispatchEvent(new Event('error'));
    expect(parent.childElementCount).toBe(0);
});


it('keeps image fallback artwork in a popout with real SVG namespaces and attributes', () => {
    const frame = document.body.createEl('iframe');
    const realm = frame.contentWindow as Window & typeof globalThis;
    installObsidianDom(realm);
    const target = realm.document.body.createDiv();
    try {
        drawGuideStill(target, 'game', 'right');
        const image = target.querySelector('img')!;
        expect(image.ownerDocument).toBe(realm.document);
        expect(image.alt).toBe('');
        image.dispatchEvent(new realm.Event('error'));
        const svg = target.querySelector('svg')!;
        expect(image.isConnected).toBe(false);
        expect(svg.ownerDocument).toBe(realm.document);
        expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
        expect(svg.getAttribute('viewBox')).toBe('410 24 440 264');
        expect(svg.querySelectorAll('path,rect,circle,g').length).toBeGreaterThan(0);
        for (const child of svg.querySelectorAll('*')) {
            expect(child.ownerDocument).toBe(realm.document);
            expect(child.namespaceURI).toBe('http://www.w3.org/2000/svg');
        }
    } finally {frame.remove();}
});
