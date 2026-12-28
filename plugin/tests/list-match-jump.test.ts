import {afterEach, expect, it, vi} from 'vitest';
import {installObsidianDom} from './obsidian-mock';
import {listLines, parseBulkLines, reviewCount, type ListCandidate, type ListLine} from '../src/list-add';
import {listMatchJump} from '../src/list-add-sheet';

afterEach(() => {document.body.replaceChildren(); vi.unstubAllGlobals();});

function fixture() {
    installObsidianDom();
    let resize!: () => void;
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) {resize = callback;}
        observe() {}
        disconnect = disconnect;
    });
    const sheet = document.body.createDiv(), heading = sheet.createDiv(), count = heading.createSpan();
    const body = sheet.createDiv(), list = body.createDiv();
    list.style.overflowY = 'auto';
    const area = {height: 300, content: 1000};
    Object.defineProperties(list, {clientHeight: {get: () => area.height}, scrollHeight: {get: () => area.content}});
    const candidate: ListCandidate = {id: '12', title: 'River', year: '2025', fact: '', cover: ''};
    const lines = listLines(parseBulkLines(Array.from({length: 12}, (_, i) => 'Ferry ' + i).join('\n')));
    const states: ListLine['state'][] = ['repeat', 'none', 'ambiguous', 'chosen', 'library', 'unchecked',
        'conflict', 'on-playlist', 'conflict', 'ambiguous', 'match', 'ambiguous'];
    lines.forEach((line, i) => {
        line.state = states[i];
        line.chooseAgain = i !== 8;
        line.candidates = [candidate];
        if (i === 3 || i === 10) {line.candidate = candidate; line.ticked = true;}
    });
    const clicked = vi.fn(), reveal = vi.fn();
    const rows = lines.map(() => {
        const row = list.createEl('button');
        row.addEventListener('click', clicked);
        row.scrollIntoView = reveal;
        return row;
    });
    rows[9].disabled = true;
    const cursor = {last: -1, offered: false};
    const scope = {version: 1, active: true};
    const control = listMatchJump(list, count, lines, rows, cursor, version => version === scope.version && scope.active);
    const refresh = (ready = true) => control.update(reviewCount(lines.map(l => l.state), lines.map(l => l.ticked)), scope.version, ready);
    const jump = () => heading.querySelector<HTMLButtonElement>('[data-fd-control="list-next-match"]')!;
    refresh();
    return {rows, lines, scope, jump, cursor, refresh, count, area, body, list, resize, clicked, reveal, disconnect, control};
}

it('advances only to actual open choices in order, wraps, and never selects or opens one', () => {
    const {lines, rows, jump, cursor, count, clicked, reveal} = fixture();
    const original = JSON.stringify(lines);
    expect(jump().textContent).toBe('Next match · 3');
    expect(count.textContent).toBe('2 to add · 2 in library · 3 matches to review');
    for (const i of [2, 6, 11, 2]) {
        jump().click();
        expect(document.activeElement).toBe(rows[i]);
        expect(rows[i].classList.contains('is-match-target')).toBe(true);
    }
    cursor.last = 6; // Direct chooser visit updates the same cursor.
    jump().click();
    expect(document.activeElement).toBe(rows[11]);
    expect(reveal).toHaveBeenCalledTimes(5);
    expect(clicked).not.toHaveBeenCalled();
    expect(JSON.stringify(lines)).toBe(original);
});

it('keeps access to the last unresolved match, removes the action at zero and restores normal counts', () => {
    const {lines, jump, refresh, count, rows} = fixture();
    lines[2].state = 'none';
    lines[6].state = 'repeat';
    refresh();
    expect(jump().textContent).toBe('Next match · 1');
    jump().click();
    expect(document.activeElement).toBe(rows[11]);
    lines[11].state = 'chosen';
    lines[9].state = 'unchecked';
    refresh();
    expect(jump()).toBeNull();
    expect(count.textContent).toBe('2 to add · 2 in library · 0 to choose');
});

it('measures fitting lists and either scroll owner again when layout changes', () => {
    const {area, resize, jump, list, body} = fixture();
    area.height = area.content;
    resize();
    expect(jump()).toBeNull();
    list.style.overflowY = 'visible';
    Object.defineProperties(body, {clientHeight: {value: 320}, scrollHeight: {value: 1100}});
    resize();
    expect(jump().textContent).toBe('Next match · 3');
});

it('rejects inactive, unsettled, stale, detached and disposed actions, and disconnects observations', () => {
    const {jump, refresh, control, disconnect, scope, reveal} = fixture();
    const old = jump();
    scope.active = false;
    old.click();
    scope.active = true;
    scope.version++;
    old.click();
    refresh(false);
    expect(jump()).toBeNull();
    refresh();
    old.click();
    const removed = jump();
    removed.remove();
    removed.click();
    control.dispose();
    expect(disconnect).toHaveBeenCalledOnce();
    document.body.append(removed);
    removed.click();
    expect(reveal).not.toHaveBeenCalled();
});
