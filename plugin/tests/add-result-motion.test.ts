import {readFileSync} from 'node:fs';
import {afterEach, expect, it, vi} from 'vitest';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {defineSchema, JackLens} from '../src/lens';
import {installObsidianDom, setIcon} from './obsidian-mock';

const rows = [{title: 'Harbor 1'}, {title: 'Harbor 2'}, {title: 'Mountain'}];
const css = new CSSStyleSheet();
css.replaceSync(readFileSync('src/compat/picker.css', 'utf8'));
const noRefade = Array.from(css.cssRules).find((rule) =>
    'selectorText' in rule && (rule as CSSStyleRule).selectorText.includes(':not(.jp-first-results)')) as CSSStyleRule;

function mount(view: 'grid' | 'list', items = rows) {
    installObsidianDom();
    vi.stubGlobal('localStorage', {getItem: () => null, setItem: vi.fn()});
    return JackPicker().mount(document.body, {
        obsidian: {setIcon}, Lens: JackLens, schema: defineSchema({text: ['title']}),
        id: 'movie-add:motion', mediaKind: 'movie', title: 'Add movie',
        view, rows: items, onPick: vi.fn(), item: (row: typeof rows[number]) => row,
    });
}
const listbox = () => document.querySelector<HTMLElement>('.jp-results > [role=listbox]')!;
const type = (input: HTMLInputElement, text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input', {bubbles: true}));
};

afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

it.each(['grid', 'list'] as const)('allows one %s entrance, not a recompute fade', view => {
    const picker = mount(view);
    try {
        expect(noRefade.style.animation).toBe('none');
        const initial = listbox();
        expect(initial.classList.contains('jp-first-results')).toBe(true);
        expect(initial.matches(noRefade.selectorText)).toBe(false);
        picker.input.focus();

        type(picker.input, 'Harbor');
        const two = listbox();
        expect(two).not.toBe(initial);
        expect(two.matches(noRefade.selectorText)).toBe(true);
        expect(picker.items).toEqual(rows.slice(0, 2));
        expect(document.activeElement).toBe(picker.input);

        const firstResult = two.querySelector('[role=option]');
        type(picker.input, 'Harbo');
        expect(listbox().matches(noRefade.selectorText)).toBe(true);
        expect(listbox().querySelector('[role=option]')).toBe(firstResult);
        expect(picker.items).toEqual(rows.slice(0, 2));

        type(picker.input, 'Harbor 2');
        expect(listbox().matches(noRefade.selectorText)).toBe(true);
        expect(picker.items).toEqual([rows[1]]);

        type(picker.input, 'No titles match');
        expect(listbox()).toBeNull();
        type(picker.input, '');
        expect(listbox().matches(noRefade.selectorText)).toBe(true);
        expect(picker.items).toEqual(rows);
        expect(document.activeElement).toBe(picker.input);
    } finally { picker.destroy(); }
});

it('does not spend the initial entrance on an empty or pending list', () => {
    const picker = mount('grid', []);
    try {
        expect(listbox()).toBeNull();
        picker.setRows(rows);
        expect(listbox().classList.contains('jp-first-results')).toBe(true);
        expect(listbox().matches(noRefade.selectorText)).toBe(false);
        picker.refresh();
        expect(listbox().matches(noRefade.selectorText)).toBe(true);
        picker.setRows(rows.slice(1));
        expect(listbox().matches(noRefade.selectorText)).toBe(true);
        expect(picker.items).toEqual(rows.slice(1));
    } finally { picker.destroy(); }
});
