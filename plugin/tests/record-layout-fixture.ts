import type {App} from 'obsidian';
import {expect, onTestFinished} from 'vitest';
import type LibraryPlugin from '../src/main';
import {bindWidgetActions} from '../src/widget-actions';

// Unbound renderers omit Customize, which can conceal a third grid item.
export function enableRecordControls(app: App) {
    Object.assign(app.workspace, {containerEl: document.body, iterateAllLeaves() {}, on() {}, offref() {}});
    onTestFinished(bindWidgetActions({app} as LibraryPlugin));
}

export function recordContent(root: HTMLElement, label: string) {
    const section = [...root.querySelectorAll('section')].find(node => node.querySelector('h2')?.textContent === label);
    expect(section, label).toBeDefined();
    expect(section!.children, label).toHaveLength(2);
    const [head, content] = section!.children;
    expect(head.querySelector(':scope > h2')?.textContent).toBe(label);
    expect(head.querySelectorAll(':scope > button.library-customize'), label).toHaveLength(1);
    expect(content.querySelector('.library-customize'), label).toBeNull();
    return content;
}
