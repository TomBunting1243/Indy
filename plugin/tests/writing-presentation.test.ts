import {afterEach, expect, it} from 'vitest';
import type {MarkdownPostProcessorContext} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {noteLines, pageRhythm} from '../src/page-rhythm';
import {documentSlot} from '../src/document-layout';
import {movieWritingSlot, movieWritingStamp} from '../src/movie-writing-marker';
import {insertTitleWriting} from '../src/movie-custom-document';
import {defaultTitleProfile} from '../src/media-customization';
import {bindWidgetSettings} from '../src/widget-settings';

installObsidianDom();
afterEach(() => {document.body.replaceChildren();});

const parts = ['My notebook.', 'Handwritten coda.', 'Summary:: Keep this.', 'None', 'What did I think? '.repeat(20).trim()];
const original = documentSlot(movieWritingSlot, 'My notebook.\n\n' + movieWritingStamp + '0000000000000000 -->');
const edited = original.replace('My notebook.', parts.join('\n\n'));

it.each(['movie', 'tv-episode'])('keeps edited %s writing between Summary and Review in ordinary Markdown', kind => {
    const mock = createMockApp(), path = 'Library/Startup/' + kind + '.md';
    const plot = 'Real plot. '.repeat(28).trim();
    const text = ['---', 'Type: ' + kind, 'Title: 🌊', '---', '> [!summary]', '> ' + plot, '', edited, '', '## Review'].join('\n').replaceAll('\n','\r\n');
    mock.addFile(path, text);
    bindWidgetSettings(mock.app, {read: () => ({all: {'summary.length': 'short'}}), revision: () => ''});
    const run = pageRhythm({app: mock.app, kindOf: () => kind, tv: () => null});
    function draw(line: string, html: string, span = 0) {
        const el = document.body.createDiv(), lineStart = text.split('\r\n').indexOf(line);
        expect(lineStart).toBeGreaterThan(0);
        el.innerHTML = html;
        run(el, {sourcePath: path, getSectionInfo: () => ({text, lineStart, lineEnd: lineStart + span}),
            addChild: (child: {load(): void}) => child.load()} as unknown as MarkdownPostProcessorContext);
        return el;
    }
    const real = draw('> [!summary]', '<div class="callout" data-callout="summary"><div class="callout-title">Summary</div><div class="callout-content"><p>' + plot + '</p></div></div>', 1);
    expect(real.classList.contains('library-summary-callout')).toBe(true);
    expect(real.classList.contains('is-folded')).toBe(true);
    real.querySelector<HTMLButtonElement>('button')!.click();
    expect(real.textContent).toContain(plot);
    expect(real.classList.contains('is-folded')).toBe(false);
    for (const part of parts) {
        const html = '<p>' + part + '</p>', result = draw(part, html);
        expect.soft(result.innerHTML).toBe(html);
        expect.soft(result.className).toBe('');
    }
    expect(document.querySelectorAll('.library-summary-callout,.library-summary-label')).toHaveLength(1);
});

it('leaves generated writing alone on first paint and when the index becomes ready', async () => {
    const source = '---\nType: book\nTitle: Harbor\n---\n> [!summary]\n> Plot.\n\n## Review\n\nReview text.\n';
    const text = insertTitleWriting({...defaultTitleProfile('book'), after:'summary', template:'About {{ title }}.'}, source);
    const lineStart = text.split('\n').indexOf('About Harbor.');
    expect(lineStart).toBeGreaterThan(0);
    const mock = createMockApp(), path = 'Library/Startup/book.md';
    mock.addFile(path, text);
    let release!: (ready: boolean) => void, ready = false;
    const readiness = {ready: () => ready, active: () => true, wait: () => new Promise<boolean>(resolve => {release = resolve;})};
    const run = pageRhythm({app: mock.app, kindOf: () => 'book', tv: () => null, readiness});
    const el = document.body.createDiv(), html = '<p>About Harbor.</p>';
    el.innerHTML = html;
    run(el, {sourcePath: path, getSectionInfo: () => ({text, lineStart, lineEnd: lineStart}),
        addChild: (child: {load(): void}) => child.load()} as unknown as MarkdownPostProcessorContext);
    expect(el.innerHTML).toBe(html);
    ready = true;
    release(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(el.innerHTML).toBe(html);
    expect(el.className).toBe('');
});

it('indexes literal and edited slots once, excluding fenced examples and restoring outside headings', () => {
    const example = documentSlot('writing-example', 'Fenced.');
    const literal = documentSlot('writing-personal', '## Details\n\nMy 🌊.');
    const text = ['---','Title: 🌊','---','~~~',example,'~~~',literal,edited,'## Review','Outside.'].join('\n').replaceAll('\n','\r\n');
    const note = noteLines(text);
    expect(noteLines(text)).toBe(note);
    expect(note.writingRanges.map(({from,to}) => text.slice(from,to).trim())).toEqual([
        '## Details\r\n\r\nMy 🌊.', parts.join('\r\n\r\n') + '\r\n\r\n' + movieWritingStamp + '0000000000000000 -->',
    ]);
    const rows = [...note.writing].map(i => note.lines[i].trim()).filter(Boolean);
    expect(rows).toEqual(['## Details','My 🌊.',...parts,movieWritingStamp + '0000000000000000 -->']);
    expect(note.h2[note.lines.indexOf('My 🌊.\r')]).toBe(-1);
    expect(note.h2[note.lines.length - 1]).toBe(note.lines.length - 2);
});
