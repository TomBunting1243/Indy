import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Component, type TFile} from 'obsidian';
import {mountArticleBookUi} from '../src/article-book-ui';
import {prepareArticleBookSource} from '../src/article-book-stats';
import {highlightsIn, type SlotboxIndex} from '../src/slotbox-note';
import {createMockApp, installObsidianDom} from './obsidian-mock';

vi.mock('obsidian', async original => {
    const actual = await original<Record<string, unknown>>();
    class SearchComponent {
        inputEl: HTMLInputElement;
        constructor(parent: HTMLElement) {this.inputEl = parent.appendChild(document.createElement('input'));}
        setPlaceholder(value: string) {this.inputEl.placeholder = value; return this;}
        setValue(value: string) {this.inputEl.value = value; return this;}
        onChange(fn: (value: string) => void) {this.inputEl.addEventListener('input', () => fn(this.inputEl.value)); return this;}
    }
    return {...actual, SearchComponent};
});

beforeEach(() => installObsidianDom());
afterEach(() => document.body.replaceChildren());

it('marks only the full segmented Highlights heading across repaints, leaving fragments and stats unmarked', async () => {
    const m = createMockApp(), text = '---\nType: book\n---\n## Highlights\n\n> A quiet passage\n\n**Note: A thought**\n';
    const file = m.addFile('Library/Books/Example.md', text) as unknown as TFile;
    m.raw.metadataCache.getFileCache = () => ({frontmatter: {Type: 'book'}});
    const highlights = highlightsIn(text), slotbox = {forSource: async () => new Map(), subscribe: () => () => {}} as unknown as SlotboxIndex;
    const source = () => ({path: file.path, text, highlights});
    const root = document.body.createDiv(), fragmentRoot = document.body.createDiv(), statsRoot = document.body.createDiv();
    const scope = new Component(); scope.load();
    try {
        mountArticleBookUi(root, file, scope, 'highlights', {app: m.app, slotbox, source});
        const heading = root.querySelector('h2')!;
        expect(heading.classList.contains('library-ab-segmented-heading')).toBe(true);
        const all = root.querySelectorAll<HTMLButtonElement>('.library-ab-segments button')[1];
        expect(all.textContent).toBe('All 1');
        all.focus(); all.click();
        expect(heading.isConnected).toBe(false);
        expect(root.querySelector('h2')?.classList.contains('library-ab-segmented-heading')).toBe(true);
        expect(root.querySelectorAll('.library-ab-segments')).toHaveLength(1);
        expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true');
        const row = prepareArticleBookSource(text, highlights).all[0];
        const lines = text.split('\n');
        mountArticleBookUi(fragmentRoot, file, scope, {first: row.highlight.lineStart, last: lines.length - 1, index: 0, row, lines, text}, {app: m.app, slotbox, source});
        mountArticleBookUi(statsRoot, file, scope, 'stats', {app: m.app, slotbox, source});
        expect(fragmentRoot.querySelector('.library-ab-entry')).not.toBeNull();
        expect(fragmentRoot.querySelector('.library-ab-segmented-heading')).toBeNull();
        expect(statsRoot.querySelector('.library-ab-stat')).not.toBeNull();
        expect(statsRoot.querySelector('.library-ab-segmented-heading')).toBeNull();
        expect(m.writes).toEqual([]);
        expect(m.texts.get(file.path)).toBe(text);
        await Promise.resolve();
    } finally {scope.unload();}
});
