import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {defineSchema} from '../src/lens';
import {mountPicker} from '../src/library-picker';
import type {SavedLenses} from '../src/saved-lenses';
import {createMockApp, installObsidianDom, type Scope} from './obsidian-mock';

// The base test Menu does not expose menu commands or support icons.
const commands = new Map<string, () => void>();
vi.mock('obsidian', async original => ({
    ...await original<typeof import('obsidian')>(),
    Menu: class {
        addSeparator() {}
        showAtPosition() {}
        addItem(build: (item: this) => void) { build(this); }
        title = '';
        setTitle(title: string) { this.title = title; return this; }
        setIcon() { return this; }
        setChecked() { return this; }
        onClick(run: () => void) { commands.set(this.title, run); }
    },
}));

beforeEach(() => { commands.clear(); installObsidianDom(); });
let cleanup: () => void;
afterEach(() => { cleanup?.(); });

function setup(sheet = true, separateSaveAction = false, saved?: SavedLenses) {
    const host = document.body.createDiv({cls: sheet ? 'modal library-lens-sheet' : 'inline-host'});
    const nativeClose = host.createEl('button');
    const scopes: Scope[] = [];
    const keymap = {
        pushScope(scope: Scope) { scopes.push(scope); },
        popScope(scope: Scope) { expect(scopes.pop()).toBe(scope); },
    };
    const picker = mountPicker(host.createDiv({cls: 'fp-lens-picker'}), {
        app: Object.assign(createMockApp().app, {keymap}), id: 'test-inline-naming', title: 'Movies', inline: true, compact: true,
        schema: defineSchema<{title: string}>({text: ['title']}), rows: [], separateSaveAction, saved,
        item: () => { throw new Error('Empty fixture'); },
    });
    cleanup = () => { picker.destroy(); host.remove(); expect(scopes).toHaveLength(0); };
    const save = vi.fn();
    const open = () => {
        picker.askName('Save search', 'Highlights', save);
        const card = host.querySelector<HTMLElement>('.jp-peek-card')!;
        const field = card.querySelector('input')!;
        const [cancel, submit] = Array.from(card.querySelectorAll('button'));
        return {card, field, cancel, submit};
    };
    return {picker, nativeClose, save, open, scopes};
}

it('suspends only the picker, labels the naming group and restores prior focus on Cancel or Escape', () => {
    const {picker, nativeClose, save, open} = setup();
    const tool = picker.root.querySelector<HTMLButtonElement>('.jp-tool')!;
    const header = picker.root.querySelector('.jp-head')!;
    header.setAttribute('inert', '');
    tool.focus();
    const {card, field, cancel, submit} = open();
    expect(document.activeElement).toBe(field);
    expect(card.getAttribute('role')).toBe('group');
    expect(document.getElementById(card.getAttribute('aria-labelledby')!)?.textContent).toBe('Save search');
    expect(field.getAttribute('aria-label')).toBe('Search name');
    expect(submit.textContent).toBe('Save');
    expect(nativeClose.closest('[inert]')).toBeNull();
    expect(card.closest('[inert]')).toBeNull();
    expect(picker.input.closest('[inert]')).toBeTruthy();
    expect(tool.closest('[inert]')).toBeTruthy();
    cancel.click();
    expect(document.activeElement).toBe(tool);
    expect(header.hasAttribute('inert')).toBe(true);
    expect(picker.input.closest('[inert]')).toBeNull();
    expect(card.isConnected).toBe(false);
    picker.input.focus();
    const next = open();
    next.submit.focus();
    const escape = new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true});
    next.submit.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(picker.input);
    expect(save).not.toHaveBeenCalled();
});

it('ignores blank names, submits once and retires a pending prompt when the sheet closes', () => {
    const {picker, save, open} = setup();
    const {field, submit} = open();
    field.value = '  ';
    submit.click();
    expect(field.isConnected).toBe(true);
    field.value = ' Highlights ';
    field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    expect(save).toHaveBeenCalledWith('Highlights');
    expect(picker.input.closest('[inert]')).toBeNull();
    submit.click();
    const pending = open();
    picker.destroy();
    pending.submit.click();
    expect(save).toHaveBeenCalledTimes(1);
});

it.each([[false, false], [true, true]])('leaves other naming layouts alone (sheet %s, separate save %s)', (sheet, separate) => {
    const {picker, open} = setup(sheet, separate);
    const {card, cancel} = open();
    expect(card.closest('.library-lens-naming')).toBeNull();
    expect(picker.input.closest('[inert]')).toBeNull();
    cancel.click();
    expect(document.activeElement).toBe(picker.input);
});

it.each(['Save', 'Enter'])('returns focus before %s hands the name to the save callback', action => {
    const {picker, open, save} = setup();
    const tool = picker.root.querySelector<HTMLButtonElement>('.jp-tool')!;
    const prior = action === 'Save' ? tool : picker.input;
    prior.focus();
    const focus = vi.spyOn(prior, 'focus');
    const {field, submit} = open();
    save.mockImplementationOnce(() => {
        expect(prior.closest('[inert]')).toBeNull();
        expect(document.activeElement).toBe(prior);
    });
    if (action === 'Save') submit.click();
    else field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    expect(save).toHaveBeenCalledWith('Highlights');
    expect(focus).toHaveBeenCalledWith({preventScroll: true});
});

it('prefers Sort when focus came from elsewhere, then uses query if Sort is hidden', () => {
    const {picker, nativeClose, open} = setup();
    const tool = picker.root.querySelector<HTMLButtonElement>('.jp-tool')!;
    nativeClose.focus();
    open().submit.click();
    expect(document.activeElement).toBe(tool);
    const next = open();
    tool.hidden = true;
    next.submit.click();
    expect(document.activeElement).toBe(picker.input);
});

it('does not move focus away from a newer prompt or into a suspended sheet', () => {
    const {picker, open} = setup();
    const stale = open();
    const current = open();
    stale.submit.click();
    expect(document.activeElement).toBe(current.field);
    const sheet = picker.root.closest('.library-lens-sheet')!;
    sheet.classList.add('library-sheet-suspended');
    current.submit.click();
    expect(picker.root.contains(document.activeElement)).toBe(false);
});

it('keeps Sort focused through the compact menu save resolving, even if the query previously had focus', async () => {
    let resolve!: () => void;
    const pending = new Promise<void>(done => { resolve = done; });
    const saved = {list: () => [], save: vi.fn(() => pending), remove: vi.fn()};
    const {picker} = setup(true, false, saved);
    const tool = picker.root.querySelector<HTMLButtonElement>('.jp-tool')!;
    picker.input.value = 'Highlights';
    picker.input.focus();
    tool.click();
    commands.get('Save search…')!();
    picker.root.querySelector<HTMLButtonElement>('.jp-peek-actions .mod-cta')!.click();
    expect(saved.save).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(tool);
    resolve();
    await pending;
    expect(document.activeElement).toBe(tool);
});

it('owns plain Escape only for the lifetime of the active Lens prompt', () => {
    const {picker, scopes, open, save} = setup();
    const tool = picker.root.querySelector<HTMLButtonElement>('.jp-tool')!;
    tool.focus();
    const old = open();
    const current = open();
    expect(old.field.isConnected).toBe(false);
    expect(scopes).toHaveLength(1);
    expect(scopes[0].handlers).toMatchObject([{modifiers: [], key: 'Escape'}]);
    const handle = scopes[0].handlers[0].func;
    const composing = new KeyboardEvent('keydown', {key: 'Escape', isComposing: true, cancelable: true});
    handle(composing);
    expect(composing.defaultPrevented).toBe(false);
    expect(current.field.isConnected).toBe(true);
    const escape = new KeyboardEvent('keydown', {key: 'Escape', cancelable: true});
    expect(handle(escape)).toBe(false);
    expect(escape.defaultPrevented).toBe(true);
    expect(scopes).toHaveLength(0);
    expect(document.activeElement).toBe(tool);
    expect(save).not.toHaveBeenCalled();
    open().cancel.click();
    expect(scopes).toHaveLength(0);
    open().submit.click();
    expect(scopes).toHaveLength(0);
    open();
    picker.destroy();
    expect(scopes).toHaveLength(0);
});
