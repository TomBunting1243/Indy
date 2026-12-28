import {expect, it, vi} from 'vitest';
import type {App, MarkdownPostProcessorContext} from 'obsidian';
import {referenceBodyProcessor} from '../src/reference-body';

function fixture() {
    const gate = {exists: true, type: 'person'};
    const process = referenceBodyProcessor({
        vault: {getFileByPath: (path: string) => gate.exists ? {path} : null},
        metadataCache: {getFileCache: () => ({frontmatter: {Type: gate.type}})}
    } as unknown as App);
    function hidden(text: string, lineStart: number, title = 'Example', type = 'person') {
        const classes: string[] = [];
        const el = {addClass: (name: string) => classes.push(name)} as unknown as HTMLElement;
        process(el, {
            sourcePath: 'Library/People/' + title + '.md', frontmatter: {Type: type},
            getSectionInfo: () => ({text, lineStart, lineEnd: lineStart})
        } as unknown as MarkdownPostProcessorContext);
        return classes.includes('library-section-hidden');
    }
    return {hidden, gate};
}

it('reuses the full source across reading sections', () => {
    const {hidden} = fixture();
    const text = '# Example\n## Notes\n' + 'My paragraph.\n\n'.repeat(100);
    expect(hidden(text, 0)).toBe(true);
    const split = vi.spyOn(String.prototype, 'split');
    try {
        const outcomes = Array.from({length: 32}, (_, i) => hidden(text, i * 2 + 2));
        const scans = split.mock.contexts.filter(value => String(value) === text).length;
        expect(outcomes).toEqual(Array(32).fill(false));
        expect(scans).toBe(0);
    } finally {split.mockRestore();}
});

it('never carries a hidden title or empty section across edits or file changes', () => {
    const {hidden} = fixture();
    const text = '# Example\n## Notes\n';
    expect(hidden(text, 0)).toBe(true);
    expect(hidden(text, 0, 'Another')).toBe(false);
    expect(hidden(text, 1)).toBe(true);
    expect(hidden(text + 'My text', 1)).toBe(false);
    expect(hidden(text.replace('Example', 'Authored'), 0)).toBe(false);
});

it('rechecks admission on warm hits and keeps authored sections visible', () => {
    const {hidden, gate} = fixture();
    const text = '# Example\n## In My Library\nMy words';
    expect(hidden(text, 0)).toBe(true);
    expect(hidden(text, 1)).toBe(false);
    gate.exists = false;
    expect(hidden(text, 0)).toBe(false);
    gate.exists = true;
    gate.type = 'article';
    expect(hidden(text, 0)).toBe(false);
    gate.type = 'person';
    expect(hidden(text, 0, 'Example', 'article')).toBe(false);
    expect(hidden('---\nType: article\n---\n' + text, 3)).toBe(false);
    expect(hidden(text, 0)).toBe(true);
});

it('drops a generated range as soon as prose or a code fence changes the section', () => {
    const {hidden} = fixture();
    const text = '## Filmography\n```dataview\nLIST\n```';
    expect(hidden(text, 0)).toBe(true);
    expect(hidden(text, 1)).toBe(true);
    expect(hidden(text + '\nMy annotation', 0)).toBe(false);
    expect(hidden('~~~\n' + text + '\n~~~', 1)).toBe(false);
});
