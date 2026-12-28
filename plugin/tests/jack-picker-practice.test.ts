import {afterEach, expect, it, vi} from 'vitest';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {JackLens, defineSchema} from '../src/lens';
import {installObsidianDom, setIcon} from './obsidian-mock';

installObsidianDom();
const storageKey = 'jack.picker.v1';
const rows = [
    {title: 'Unsafe', cover: 'data:image/png;base64,AAAA'},
    {title: 'Local', cover: 'app://local/cover.jpg'},
];

function mount(api: ReturnType<typeof JackPicker>) {
    const host = document.body.createDiv();
    const picker = api.mount(host, {
        id: 'example', inline: true, obsidian: {setIcon}, Lens: JackLens,
        rows, schema: defineSchema({text: ['title']}), item: (row: typeof rows[number]) => row,
    });
    const view = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('.jp-view button')]
        .find(button => button.textContent === name)!;
    return {host, view, close() {picker.destroy(); host.remove();}};
}

afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

it('remembers the practice view across mounts without consulting window storage', () => {
    const storage = {getItem: vi.fn(() => '{"example":{"view":"grid"}}'), setItem: vi.fn()};
    vi.stubGlobal('localStorage', storage);
    const preferences = new Map<string, unknown>();
    const drawCover = vi.fn((parent: HTMLElement) => parent.createSpan({text: 'Sample cover'}));
    const factory = JackPicker as unknown as (options: {practice: {preferences: typeof preferences;
        drawCover: typeof drawCover}}) => ReturnType<typeof JackPicker>;
    const api = factory({practice: {preferences, drawCover}});
    const first = mount(api);
    expect(first.view('List').getAttribute('aria-pressed')).toBe('true');
    first.view('Posters').click();
    expect(preferences.get('example')).toEqual({view: 'grid'});
    first.close();
    const reopened = mount(api);
    expect(reopened.view('Posters').getAttribute('aria-pressed')).toBe('true');
    expect(reopened.host.querySelector('.jp-cover')?.textContent).toContain('Sample cover');
    expect(reopened.host.querySelector('.jp-cover img')).toBeNull();
    reopened.close();
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
});

it('keeps normal persisted preferences and rejects data covers while displaying local images', () => {
    const original = {example: {view: 'grid', recent: ['Kite']}, other: {view: 'list'}};
    const storage = {getItem: vi.fn(() => JSON.stringify(original)), setItem: vi.fn()};
    vi.stubGlobal('localStorage', storage);
    const {host, view, close} = mount(JackPicker());
    expect(storage.getItem).toHaveBeenCalledWith(storageKey);
    expect(view('Posters').getAttribute('aria-pressed')).toBe('true');
    expect([...host.querySelectorAll('.jp-cover img')].map(img => img.getAttribute('src'))).toEqual([rows[1].cover]);
    view('List').click();
    expect(storage.setItem).toHaveBeenCalledWith(storageKey, JSON.stringify({...original, example: {view: 'list', recent: ['Kite']}}));
    close();
});
