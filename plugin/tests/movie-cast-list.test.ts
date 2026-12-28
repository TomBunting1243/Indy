import {EditorState} from '@codemirror/state';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {EditorView} from '@codemirror/view';
import {editorInfoField, editorLivePreviewField, type MarkdownFileInfo, type MarkdownPostProcessorContext} from 'obsidian';
import {MarkdownRenderer} from './obsidian-mock';
import {renderMovie} from '../src/movie-writer';
import {enhanceCast, enhanceMovieCast} from '../src/credits-widget';
import {liveBlocks, liveWidgets, type LiveWidgetDeps} from '../src/live-widgets';
import {noteWidgets, type NoteWidgetDeps} from '../src/note-widgets';
import {createMockApp, installObsidianDom} from './obsidian-mock';

installObsidianDom();
const names = Array.from({length: 75}, (_, i) => i ? `Actor ${i}` : 'Renée Lee');
const credits = names.map((name, i) => `${name} · Role ${i} (uncredited)`);
function movie(size = 75) {
    const cast = credits.slice(0, size);
    return ['---', 'Type: movie', 'Movie Schema Version: 1', 'Starring:',
        ...names.slice(0, Math.min(size, 10)).map((name, i) => i ? '  - ' + name : '  - "[[Library/People/Renée Lee|Renée Lee]]"'),
        '---', '', '## Credits', '', '### Cast', '', ...cast.map(line => '- ' + line), '', '### Crew', '', '**Director**: Other', ''].join('\n');
}
function rendered(size = 75) {
    const host = createDiv(), list = host.createEl('ul');
    for (const credit of credits.slice(0, size)) {
        const item = list.createEl('li');
        item.createSpan({cls: 'list-bullet'});
        item.append(credit);
    }
    return host;
}
async function read(host: HTMLElement, text: string, compact = false, kind = 'movie') {
    const mock = createMockApp(), path = 'Library/Movies/Movie.md';
    mock.addFile(path, text);
    const lines = text.split(/\r?\n/u), lineStart = lines.lastIndexOf('### Cast') + 2;
    const ctx = {sourcePath: path, getSectionInfo: () => ({text, lineStart, lineEnd: lines.indexOf('### Crew') - 2}),
        addChild: vi.fn()} as unknown as MarkdownPostProcessorContext;
    await noteWidgets({app: mock.app, kindOf: () => kind, isMobile: () => compact} as unknown as NoteWidgetDeps)(host, ctx);
}
const live = (text: string, kind = 'movie') => liveBlocks(text, kind).find(block => block.kind === 'credits');
describe('generated movie Cast', () => {
    it('accepts writer output in CRLF with a retained heading and a small cast', async () => {
        const cast = names.slice(0, 3).map((name, i) => ({id: i + 1, name, character: 'Role ' + i + ' (uncredited)'}));
        const text = renderMovie({title: 'Film', credits: {cast, crew: [{id: 4, name: 'Other', job: 'Director'}]}},
            'Queue', undefined, '2025-01-01').content.replaceAll('\n', '\r\n');
        const reading = rendered(3);
        await read(reading, text);
        expect(reading.querySelectorAll('.library-credit')).toHaveLength(3);
        const section = rendered(3), heading = section.createEl('h3', {text: 'Cast'});
        section.prepend(heading);
        const editor = EditorState.create({doc: text});
        const block = live(editor.doc.toString())!;
        expect(editor.doc.sliceString(block.from, block.to)).toBe(block.source);
        expect(enhanceMovieCast(section, true, block.movieCast!)).toBe(1);
        expect(section.firstElementChild).toBe(heading);
        expect(section.querySelectorAll('.library-credit')).toHaveLength(3);
        expect(section.querySelector('button')).toBeNull();
    });
    it('keeps the original role-first paragraph path and its anchors', () => {
        const host = createDiv();
        host.innerHTML = '<p><strong>Lead</strong>: <a>One</a><br><strong>Friend</strong>: <a>Two</a></p>';
        const anchor = host.querySelector('a');
        expect(enhanceCast(host, false, ['**Lead**: [[One]]', '**Friend**: [[Two]]'])).toBe(1);
        expect(host.querySelector('.library-credit-name a')).toBe(anchor);
    });
    it.each([true, false])('keeps all names and roles through disclosure, compact = %s', async compact => {
        const host = rendered();
        await read(host, movie(), compact);
        const items = [...host.querySelectorAll('.library-credit')];
        expect(items).toHaveLength(75);
        expect(items.map(item => item.querySelector('.library-credit-name')?.textContent)).toEqual(names);
        expect(items.map(item => item.querySelector('.library-credit-role')?.textContent)).toEqual(credits.map(line => line.split(' · ')[1]));
        const shown = () => host.querySelectorAll('.library-credit:not(.is-hidden)').length;
        expect(shown()).toBe(compact ? 4 : 6);
        const button = host.querySelector('button')!;
        document.body.append(host);
        onTestFinished(() => host.remove());
        expect(button.textContent).toBe('See all 75');
        button.click();
        expect(shown()).toBe(75);
        expect(button.textContent).toBe('Show less');
        button.click();
        expect(shown()).toBe(compact ? 4 : 6);
        expect(host.querySelector('a')).toBeNull();
    });
    it.each(['markdown-preview-view', 'cm-scroller'])('keeps focus and restores a long cast inside its own %s', async cls => {
        const outer = document.body.createDiv({cls: 'markdown-preview-view'});
        try {
            const pane = outer.createDiv({cls}), host = rendered(10);
            pane.append(host);
            await read(host, movie(10), true);
            const opener = host.querySelector<HTMLButtonElement>('button.library-cast-toggle')!;
            const items = host.querySelectorAll<HTMLElement>('.library-credit');
            expect(items[3].nextElementSibling).toBe(opener);
            expect(items[4].previousElementSibling).toBe(opener);
            pane.getBoundingClientRect = () => new DOMRect(0, 100, 320, 400);
            Object.defineProperties(pane, {clientHeight: {value: 400}, scrollHeight: {value: 1600}});
            pane.scrollTop = 200;
            opener.getBoundingClientRect = () => new DOMRect(0, 400 - pane.scrollTop, 90, 44);
            let bottom = 600;
            items[9].getBoundingClientRect = () => new DOMRect(0, bottom - 50, 320, 50);
            opener.focus();
            opener.click();
            expect(host.querySelectorAll('button')).toHaveLength(1); // Both ends fit exactly.
            opener.click();
            bottom++;
            opener.click();
            expect(document.activeElement).toBe(opener);
            expect(opener.getAttribute('aria-expanded')).toBe('true');
            expect(pane.scrollTop).toBe(200);
            const end = host.querySelector<HTMLButtonElement>('button.library-cast-end')!;
            expect(items[9].nextElementSibling).toBe(end);
            expect(end.textContent).toBe('Show less');
            pane.scrollTop = 700;
            end.getBoundingClientRect = () => new DOMRect(0, 350, 90, 44);
            end.focus();
            const focus = vi.spyOn(opener, 'focus');
            end.click();
            expect(end.isConnected).toBe(false);
            expect(document.activeElement).toBe(opener);
            expect(focus).toHaveBeenCalledWith({preventScroll: true});
            expect(opener.getAttribute('aria-expanded')).toBe('false');
            expect(host.querySelectorAll('.library-credit:not(.is-hidden)')).toHaveLength(4);
            expect(opener.getBoundingClientRect().top).toBe(350);
            expect(outer.scrollTop).toBe(0);
            end.click();
            expect(opener.getAttribute('aria-expanded')).toBe('false');
            pane.scrollTop = 200;
            opener.click();
            const nextEnd = host.querySelector<HTMLButtonElement>('button.library-cast-end')!;
            nextEnd.focus();
            pane.scrollTop = 700;
            const other = outer.createEl('button');
            opener.addEventListener('focus', () => other.focus(), {once: true});
            nextEnd.click();
            expect(document.activeElement).toBe(other);
            expect(pane.scrollTop).toBe(700);
        } finally { outer.remove(); }
    });
    it.each([29, 30])('falls back to 24 additional names without pane geometry, total %i', async size => {
        const host = rendered(size);
        await read(host, movie(size));
        document.body.append(host);
        onTestFinished(() => host.remove());
        const opener = host.querySelector('button')!;
        opener.click();
        expect(host.querySelectorAll('button')).toHaveLength(size === 30 ? 2 : 1);
        opener.click();
        expect(host.querySelectorAll('button')).toHaveLength(1);
    });
    it('recognizes live source and reevaluates metadata-only edits', () => {
        const original = movie(), changed = original.replace('  - Actor 1', '  - Another');
        expect(live(original)?.movieCast).toBeTruthy();
        expect(live(changed)?.source).toBe(live(original)?.source);
        expect(live(changed)?.movieCast).toBeUndefined();
        expect(live(original, 'tv-show')?.movieCast).toBeUndefined();
    });
    it('declines incomplete or conflicting evidence and other media', async () => {
        const text = movie(3);
        for (const source of [text.replace('Version: 1', 'Version: 2'), text + '\n## Credits',
            text.replace('Library/People/Renée Lee', 'Library/People/Someone Else'),
            text.replace('### Cast', '### Cast\n<!-- my notes -->'), text.replace('### Cast', '### Cast\n~~~~')]) {
            const host = rendered(3);
            await read(host, source);
            expect(host.querySelector('ul')).toBeTruthy();
            expect(live(source)?.movieCast).toBeUndefined();
        }
        const partial = rendered(2), tv = rendered(3);
        await read(partial, text);
        await read(tv, text, false, 'tv-show');
        expect(partial.querySelector('ul')).toBeTruthy();
        expect(tv.querySelector('ul')).toBeTruthy();
    });
    it.each(['- Extra', '- [[Actor]] · Guest', '- Name · Role · Other', '- Name · ', '  - Name · Role',
        '- [x] Name · Role', '- **Name** · Role', '<!-- note -->', '#### Notes', 'Personal prose', '', '### Cast'])('leaves a mixed source alone: %s', async extra => {
        const text = movie(3).replace('- Actor 1 · Role 1 (uncredited)', extra);
        const host = rendered(3), before = host.innerHTML;
        await read(host, text);
        expect(host.innerHTML).toBe(before);
        expect(live(text)?.movieCast).toBeUndefined();
    });
    it.each(['<a href="x">Renée Lee</a> · Role 0 (uncredited)', '<ul><li>Nested</li></ul>', 'Another role', '<!--hidden-->Renée Lee · Role 0 (uncredited)'])('preserves rendered markup and stale lists: %s', async html => {
        const host = rendered(3), list = host.firstElementChild!;
        list.firstElementChild!.innerHTML = html;
        const before = host.innerHTML;
        await read(host, movie(3));
        expect(host.innerHTML).toBe(before);
        expect(host.firstElementChild).toBe(list);
    });
});

describe('Cast belongs to the active Credits section', () => {
    it.each(['# My notes', '   # My notes', '#\tMy notes', '  ##\tOther', '## Other', '#', '   ##',
        'My notes\n===', 'My notes\n  ---\t', '### Notes', '<!-- comment -->', 'My notes'])('leaves the list native after %j in both modes', async boundary => {
        const text = movie().replace('### Cast', boundary + '\n\n### Cast');
        const host = rendered(), original = host.firstElementChild;
        await read(host, text);
        expect.soft(host.firstElementChild === original).toBe(true);
        expect.soft(host.querySelectorAll('.library-credits-cast')).toHaveLength(0);
        expect(live(text)?.movieCast).toBeUndefined();
    });
    it('declines a second lookalike Cast heading even after Crew', async () => {
        const text = movie(3) + '\n### Cast&nbsp;\n\n' + credits.slice(0, 3).map(line => '- ' + line).join('\n');
        const host = rendered(3), original = host.firstElementChild;
        await read(host, text);
        expect(host.firstElementChild).toBe(original);
        expect(live(text)?.movieCast).toBeUndefined();
    });
    it('does not borrow Credits from a YAML comment for a standalone Cast', async () => {
        const text = movie(3).replace('---\n\n## Credits', '## Credits\n---');
        const host = rendered(3), original = host.firstElementChild;
        await read(host, text);
        expect(host.firstElementChild).toBe(original);
        expect(live(text)?.movieCast).toBeUndefined();
    });
    it('accepts the real body headings despite YAML comments and extra blank lines', async () => {
        const text = movie(3).replace('Type: movie', 'Type: movie\n## Credits\n### Cast').replace('## Credits\n\n', '## Credits\n \t\n\n');
        const host = rendered(3);
        await read(host, text);
        expect(host.querySelectorAll('.library-credit')).toHaveLength(3);
        expect(live(text)?.movieCast).toBeTruthy();
    });
});

it('retains guarded People navigation in an authored Live Preview Cast list', async () => {
    const m = createMockApp(), parent = document.body.createDiv('markdown-source-view is-live-preview');
    const text = movie(2).split('### Cast')[0] + '### Cast\n\n- [[Library/People/Renée Lee|Renée Lee]] · Lead\n- [[Other]] · Friend';
    const file = m.addFile('Library/Movies/Film.md', text);
    const renderer = vi.spyOn(MarkdownRenderer, 'render').mockImplementation(async (_app, source, section) => {
        if (!source.startsWith('### Cast')) return;
        section.innerHTML = '<h3>Cast</h3><ul><li><a class="internal-link" data-href="Library/People/Renée Lee">Renée Lee</a> · Lead</li>' +
            '<li><a class="internal-link" data-href="Other">Other</a> · Friend</li></ul>';
    });
    const state = EditorState.create({doc: text, extensions: [
        editorLivePreviewField.init(() => true), editorInfoField.init(() => ({file}) as unknown as MarkdownFileInfo),
        liveWidgets({app: m.app, kindOf: () => 'movie', isMobile: () => false, enabled: () => true,
            height: () => undefined, remember: vi.fn()} as unknown as LiveWidgetDeps),
    ]});
    const view = new EditorView({state, parent});
    try {
        await Promise.resolve();
        const links = parent.querySelectorAll<HTMLAnchorElement>('.library-live-credits li a');
        expect(links).toHaveLength(2);
        expect(parent.querySelector('.library-credits-cast')).toBeNull();
        expect(m.writes).toHaveLength(0);
        expect(m.opened).toHaveLength(0);
        expect(links[0].matches('.library-person.is-unresolved')).toBe(true);
        expect(links[1].className).toBe('internal-link');
        const click = () => new MouseEvent('click', {bubbles: true, cancelable: true, metaKey: true});
        // No active People owner. Only the recognized link suppresses Obsidian's empty-note creation.
        expect(links[0].dispatchEvent(click())).toBe(false);
        expect(links[1].dispatchEvent(click())).toBe(true);
        expect(m.writes).toHaveLength(0);
        expect(view.state.doc.toString()).toBe(text);
    } finally {view.destroy(); parent.remove(); renderer.mockRestore();}
});
