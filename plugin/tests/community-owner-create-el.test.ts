import {afterEach, expect, it, vi} from 'vitest';
import {bindAddSheetSuggestions} from '../src/add-sheet-suggestions';
import {bindWatchDateHint} from '../src/movie-log-sheet';
import {installObsidianDom} from './obsidian-mock';

afterEach(() => document.body.replaceChildren());

it('creates the suggestion list name in the picker window without touching the active document', () => {
    installObsidianDom();
    const frame = document.body.appendChild(document.createElement('iframe'));
    const win = frame.contentWindow as Window & typeof globalThis;
    installObsidianDom(win);
    const own = vi.spyOn(win, 'createSpan'), other = vi.spyOn(window, 'createSpan');
    const root = win.document.body.createDiv();
    const input = root.createEl('input', {attr: {'aria-labelledby': 'picker-search'}});
    const list = root.createDiv({cls: 'jp-suggest', attr: {role: 'listbox'}});
    const option = list.createEl('button', {text: 'Genre', attr: {role: 'option'}});
    const release = bindAddSheetSuggestions({modalEl: root, picker: {input, root}, render: vi.fn()});
    const id = list.getAttribute('aria-labelledby')!;
    const name = win.document.getElementById(id);
    expect(own).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
    expect(name?.ownerDocument).toBe(win.document);
    expect(name?.hidden).toBe(true);
    expect(name?.nextElementSibling).toBe(list);
    expect(list.firstElementChild).toBe(option);
    expect(document.getElementById(id)).toBeNull();
    release?.();
    expect(name?.isConnected).toBe(false);
    expect(list.hasAttribute('aria-labelledby')).toBe(false);
});

it('creates and updates a detached date hint in the input window while preserving validation and sibling order', () => {
    installObsidianDom();
    const frame = document.body.appendChild(document.createElement('iframe'));
    const win = frame.contentWindow as Window & typeof globalThis;
    installObsidianDom(win);
    const root = win.document.body.createDiv();
    const input = root.createEl('input', {attr: {type: 'date'}});
    const following = root.createDiv('following');
    input.value = '2026-12-31';
    const own = vi.spyOn(win, 'createDiv'), other = vi.spyOn(window, 'createDiv');
    const update = bindWatchDateHint(root, '2026-12-30');
    const id = input.getAttribute('aria-errormessage')!;
    const hint = win.document.getElementById(id);
    expect(own).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
    expect(hint?.ownerDocument).toBe(win.document);
    expect(input.nextElementSibling).toBe(hint);
    expect(hint?.nextElementSibling).toBe(following);
    expect(hint?.textContent).toBe('Choose today or an earlier date.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    update?.('2026-12-30');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.hasAttribute('aria-errormessage')).toBe(false);
    expect(hint?.textContent).toBe('');
});
