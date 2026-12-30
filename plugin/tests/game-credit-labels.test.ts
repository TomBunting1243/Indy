import {Component, type MarkdownPostProcessorContext} from 'obsidian';
import {expect, it, onTestFinished, vi} from 'vitest';
import {CompanyIndex} from '../src/credits-widget';
import {bindMediaCustomization, defaultCustomizationDraft, refreshMediaCustomization, storedMediaCustomization} from '../src/media-customization';
import {noteWidgets, type NoteWidgetDeps} from '../src/note-widgets';
import {DEFAULT_SETTINGS} from '../src/settings';
import {createMockApp, installObsidianDom} from './obsidian-mock';

installObsidianDom();

it.each(['Developers', 'Publishers'])('updates retained %s covers until the Reading view section unloads', async role => {
    const h = createMockApp(), scope = new Component(), root = document.body.createDiv();
    scope.load();
    onTestFinished(() => {scope.unload(); root.remove();});
    const text = '## Credits\n### Developers\n- Studio\n### Publishers\n- Press\n';
    const path = 'Library/Video Games/Source.md', lineStart = role === 'Developers' ? 2 : 4;
    h.addFile(path, text);
    h.addFile('Library/Video Games/Other.md', '');
    h.raw.metadataCache.getFileCache = () => ({frontmatter: {Type: 'game', Developer: 'Studio', Publisher: 'Press', Status: 'Queue'}});
    const settings = structuredClone(DEFAULT_SETTINGS), draft = defaultCustomizationDraft();
    onTestFinished(bindMediaCustomization(h.app, () => settings));
    const rename = (label: string) => {
        draft.profiles.game.labels.Queue = label;
        settings.mediaCustomization = storedMediaCustomization(draft);
        refreshMediaCustomization(h.app);
    };
    const cover = vi.fn(() => 'app://poster');
    root.createEl('ul').createEl('li', {text: lineStart === 2 ? 'Studio' : 'Press'});
    const ctx = {sourcePath: path, getSectionInfo: () => ({text, lineStart, lineEnd: lineStart}),
        addChild: scope.addChild.bind(scope)} as unknown as MarkdownPostProcessorContext;
    await noteWidgets({app: h.app, kindOf: () => 'game', isMobile: () => false, companies: new CompanyIndex(h.app),
        cover} as unknown as NoteWidgetDeps)(root, ctx);
    const badge = () => root.querySelector('.library-cover-word')?.textContent;
    expect(badge()).toBe('Queue');
    rename('Up next');
    expect(badge()).toBe('Up next');
    scope.unload();
    rename('Later');
    expect(badge()).toBe('Up next');
    expect(cover).toHaveBeenCalledTimes(1);
    expect(h.writes).toHaveLength(0);
});
