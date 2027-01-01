import {readFileSync} from 'node:fs';
import {chartUi} from '../src/chunks/bases-chart-ui';
import {afterEach, expect, it, vi} from 'vitest';
import type {LibraryBaseEntry} from '../src/bases-model';
import {aggregateChart, renderChart, type ChartOptions} from '../src/bases-chart';
import {installObsidianDom, TFile} from './obsidian-mock';

const options: ChartOptions = {groupBy: 'note.Status', measure: 'count', chartType: 'bars', locale: 'en-US'};
function note(title: string, properties: Record<string, unknown>, path = title + '.md') {
    return {title, file: new TFile(path), properties, year: '2025'} as unknown as LibraryBaseEntry;
}
function mount(entries: LibraryBaseEntry[], overrides: Partial<ChartOptions> = {}) {
    installObsidianDom();
    const model = aggregateChart(entries, {...options, ...overrides}, 'table');
    const host = document.body.createDiv();
    const open = vi.fn(), current = vi.fn(() => true), resized = vi.fn();
    const handle = renderChart(host, model, undefined, {open, current, resized});
    const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('.library-chart-disclosure')];
    const anchors = () => [...host.querySelectorAll<HTMLAnchorElement>('.library-chart-notes a')];
    return {host, model, open, current, handle, buttons, anchors, resized};
}
afterEach(() => {document.body.replaceChildren();});

it('preserves filtered order, duplicate identities, exact file and modifier navigation in each embed', () => {
    const entries = [note('Twin', {Status: ['Queue', 'Queue']}, 'A.md'), note('Twin', {Status: 'Queue'}, 'B.md'),
        note('Third', {Status: 'Queue'}), note('Fourth', {Status: 'Queue'}), note('Read', {Status: 'Completed'})];
    const a = mount(entries), b = mount(entries);
    expect(a.host.querySelector('[data-tone="green"]')).toBeTruthy();
    expect(a.buttons()[0].getAttribute('aria-label')).toBe('Queue, Count of notes, 4');
    a.buttons()[0].click();
    expect(a.open).not.toHaveBeenCalled();
    expect(a.anchors().map(link => link.textContent)).toEqual(['Twin (2025)A.md', 'Twin (2025)B.md', 'Third (2025)', 'Fourth (2025)']);
    expect(b.anchors()).toHaveLength(0);
    expect(a.host.querySelector('.library-chart-notes li > span')).toBeNull();
    const link = a.anchors()[1];
    link.dispatchEvent(new MouseEvent('click', {ctrlKey: true, cancelable: true}));
    expect(a.open).toHaveBeenCalledWith(entries[1], 'B.md', true);
    a.buttons()[1].click();
    expect(a.buttons()[0].getAttribute('aria-expanded')).toBe('false');
    expect(a.anchors()).toHaveLength(1);
    a.buttons()[1].click();
    expect(a.anchors()).toHaveLength(0);
    a.handle.destroy();
    a.buttons()[0].click();
    expect(a.anchors()).toHaveLength(0);
});

it.each(['sum', 'average'] as const)('uses sparse counts and exact qualified inputs for %s', measure => {
    const rows = [
        note('A', {'formula.When': ['2026-01-01', '2026-01'], When: '1999-01', 'note.Kind': ['X', 'X'], 'formula.Amount': 3, Amount: 99}),
        note('B', {'formula.When': '2026-01-02', 'note.Kind': 'X', 'formula.Amount': '-3'}),
        note('Bad', {'formula.When': '2026-01', 'note.Kind': 'X', 'formula.Amount': '', Amount: 10}),
        note('Other', {'formula.When': null, 'note.Kind': 'Y', 'formula.Amount': -2})
    ];
    const {buttons, anchors, host, model} = mount(rows, {groupBy: 'formula.When', dateBucket: 'month', splitBy: 'note.Kind', measure, numberProperty: 'formula.Amount'});
    expect(model.series).toHaveLength(0);
    expect(model.keys).toEqual(['2026-01', 'Unspecified']);
    expect(model.population).toBe(3);
    expect(buttons().map(el => el.textContent)).toEqual(['0', '-2']);
    expect(host.querySelector('.library-chart-amount > span')?.textContent).toBe(measure === 'sum' ? '0' : '—');
    buttons()[0].click();
    expect(anchors().map(el => el.textContent)).toEqual(['A (2025)', 'B (2025)']);
    expect([...host.querySelectorAll('.library-chart-notes li > span')].map(el => el.textContent)).toEqual(['3', '-3']);
    buttons()[1].click();
    expect(anchors()[0].textContent).toContain('Other');
});

it('extends by five and then a partial page, restoring focus to the first new note and refusing a canceled query', () => {
    const {host, buttons, anchors, current, open} = mount(Array.from({length: 12}, (_, i) => note(String(i), {Status: 'Queue'})));
    buttons()[0].click();
    expect(anchors()).toHaveLength(5);
    const more = host.querySelector<HTMLButtonElement>('.library-chart-more')!;
    more.click();
    expect(anchors()).toHaveLength(10);
    expect(document.activeElement).toBe(anchors()[5]);
    expect(more.textContent).toBe('Show 2 more');
    more.click();
    expect(anchors()).toHaveLength(12);
    expect(document.activeElement).toBe(anchors()[10]);
    expect(more.isConnected).toBe(false);
    current.mockReturnValue(false);
    anchors()[0].click();
    expect(open).not.toHaveBeenCalled();
});

it('clears disclosure on paging and leaves formula labels neutral', () => {
    const {host, buttons, anchors} = mount(Array.from({length: 101}, (_, i) => note(String(i), {'formula.Status': i ? String(i) : 'Completed'})), {groupBy: 'formula.Status'});
    expect(host.querySelector('[data-tone]')).toBeNull();
    expect(buttons()).toHaveLength(100);
    const first = buttons()[0];
    first.click();
    host.querySelector<HTMLButtonElement>('.library-bases-chart-pages button:last-child')!.click();
    first.click();
    expect(anchors()).toHaveLength(0);
    expect(buttons()).toHaveLength(1);
    buttons()[0].click();
    expect(anchors()[0].textContent).toBe('100 (2025)');
});

it('reads the batched chart palette with stylesheet-owned invisible probes and removes every probe', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/compat/ui.css', 'utf8'));
    const rule = [...sheet.cssRules].find(r => (r as CSSStyleRule).selectorText === '.jc-color-probe') as CSSStyleRule;
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = rule.cssText;
    const host = document.body.appendChild(document.createElement('div'));
    host.style.setProperty('--interactive-accent', '#123456');
    const original = window.getComputedStyle.bind(window);
    const probes: Array<{position: string; visibility: string; pointer: string; inline: string; color: string; computedColor: string}> = [];
    const read = vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
        const computed = original(element, pseudo);
        if (element instanceof HTMLElement && element.matches(rule.selectorText)) {
            probes.push({position: computed.position, visibility: computed.visibility, pointer: computed.pointerEvents,
                inline: element.style.position + element.style.visibility + element.style.pointerEvents, color: element.style.color, computedColor: computed.color});
        }
        return computed;
    });
    try {
        const palette = chartUi.theme(host);
        expect(probes).toHaveLength(6);
        expect(probes.every(p => p.position === 'absolute' && p.visibility === 'hidden' && p.pointer === 'none' && !p.inline)).toBe(true);
        expect(probes[0].color).toContain('--interactive-accent');
        // JSDOM may return an unresolved CSS variable rather than the browser's RGB value.
        expect(palette.accent).toBe(probes[0].computedColor);
        expect(host.querySelector('.jc-color-probe')).toBeNull();
        chartUi.theme(host);
        expect(probes).toHaveLength(6); // same batched palette cache
    } finally {
        read.mockRestore();
        style.remove();
        host.remove();
    }
});
