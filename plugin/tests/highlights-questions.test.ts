import {afterEach, expect, it, vi} from 'vitest';
import type {ToggleComponent as HostToggle} from 'obsidian';
import {Component, ToggleComponent} from './obsidian-mock';
import {bindHighlightsQuestions} from '../src/highlights-questions';

afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

function fixture(withInput = true) {
    const scope = new Component();
    scope.load();
    const root = document.body.appendChild(document.createElement('div'));
    const toggle = new ToggleComponent(root).setValue(false);
    const input = document.createElement('input');
    input.type = 'checkbox';
    if (withInput) toggle.toggleEl.append(input);
    const frames = new Map<number, FrameRequestCallback>();
    let serial = 0;
    const win = toggle.toggleEl.ownerDocument.defaultView!;
    vi.spyOn(win, 'requestAnimationFrame').mockImplementation(callback => {
        frames.set(++serial, callback);
        return serial;
    });
    vi.spyOn(win, 'cancelAnimationFrame').mockImplementation(id => {frames.delete(id);});
    const flush = () => {
        const pending = [...frames.values()];
        frames.clear();
        for (const callback of pending) callback(0);
    };
    const filter = {questions: false}, change = vi.fn(), active = vi.fn(() => true);
    const nativeChange = vi.fn();
    input.addEventListener('change', nativeChange);
    input.addEventListener('input', nativeChange);
    const setValue = vi.spyOn(toggle, 'setValue');
    const clearQuestions = bindHighlightsQuestions(root, toggle as unknown as HostToggle, 'filter-questions', filter, change, scope, active);
    const clear = () => {filter.questions = false; clearQuestions(); change();};
    return {root, scope, toggle, input, filter, change, active, nativeChange, setValue, frames, flush, clear};
}

it('labels the native checkbox and repairs stale checked state after each host activation and Clear', () => {
    const {toggle, input, filter, change, nativeChange, setValue, flush, clear} = fixture();
    expect(toggle.toggleEl.getAttribute('aria-labelledby')).toBe('filter-questions');
    expect.soft(input.getAttribute('aria-labelledby')).toBe('filter-questions');
    expect(input.hasAttribute('aria-checked')).toBe(false);
    expect(input.hasAttribute('tabindex')).toBe(false);
    input.focus();
    for (const enabled of [true, false, true]) {
        toggle.toggleEl.click();
        expect(filter.questions).toBe(enabled);
        expect(toggle.getValue()).toBe(enabled);
        expect(input.checked).toBe(!enabled);
        flush();
        expect(input.checked).toBe(enabled);
        expect(document.activeElement).toBe(input);
    }
    clear();
    expect(input.checked).toBe(true);
    flush();
    expect(input.checked).toBe(false);
    expect(setValue.mock.calls).toEqual([[true], [false], [true], [false]]);
    expect(change).toHaveBeenCalledTimes(4);
    expect(nativeChange).not.toHaveBeenCalled();
});

it.each(['activation', 'Clear'])('repairs %s while the same Reading root is temporarily detached', action => {
    const {root, toggle, input, filter, nativeChange, flush, clear} = fixture();
    toggle.toggleEl.click();
    if (action === 'Clear') {
        flush();
        clear();
    }
    const expected = action === 'activation';
    expect(filter.questions).toBe(expected);
    expect(input.checked).toBe(!expected);
    root.remove();
    expect(input.isConnected).toBe(false);
    flush();
    document.body.append(root);
    expect(input.checked).toBe(expected);
    expect(toggle.getValue()).toBe(expected);
    expect(nativeChange).not.toHaveBeenCalled();
});

it('reads the latest filter once after rapid changes and leaves an already correct input alone', () => {
    const {toggle, input, frames, flush, clear} = fixture();
    const checked = vi.spyOn(input, 'checked', 'set');
    toggle.toggleEl.click();
    clear();
    expect(frames.size).toBe(1);
    flush();
    expect(checked).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) toggle.toggleEl.click();
    flush();
    expect(checked.mock.calls).toEqual([[true]]);
});

it('keeps host-only controls usable when there is no checkbox', () => {
    const {toggle, filter, change, clear, frames} = fixture(false);
    toggle.toggleEl.click();
    expect(filter.questions).toBe(true);
    clear();
    expect(toggle.getValue()).toBe(false);
    expect(change).toHaveBeenCalledTimes(2);
    expect(frames.size).toBe(0);
});

it.each(['replace', 'detach', 'move', 'remove input', 'inactive', 'unload'])('ignores a stale frame after %s', reason => {
    const {scope, toggle, input, active, frames} = fixture();
    toggle.toggleEl.click();
    const [queued] = frames.values();
    expect(queued).toBeTypeOf('function');
    const replacement = input.cloneNode() as HTMLInputElement;
    if (reason === 'replace') {
        input.replaceWith(replacement);
        document.body.append(input);
    } else if (reason === 'detach') toggle.toggleEl.remove();
    else if (reason === 'move') document.body.append(toggle.toggleEl);
    else if (reason === 'remove input') input.remove();
    else if (reason === 'inactive') active.mockReturnValue(false);
    else {scope.unload(); expect(frames.size).toBe(0);}
    queued(0);
    expect(input.checked).toBe(false);
    expect(replacement.checked).toBe(false);
});

it('uses a replacement checkbox only after a fresh activation', () => {
    const {toggle, input, flush} = fixture();
    toggle.toggleEl.click();
    const replacement = document.createElement('input');
    replacement.type = 'checkbox';
    replacement.checked = true;
    input.replaceWith(replacement);
    toggle.toggleEl.click();
    flush();
    expect(replacement.getAttribute('aria-labelledby')).toBe('filter-questions');
    expect(replacement.checked).toBe(false);
    expect(input.checked).toBe(false);
});
