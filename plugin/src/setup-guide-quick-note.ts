import {TextAreaComponent} from 'obsidian';
import {button} from './kit/button';
import {inspectMarkdown} from './markdown-regions';
import type {GuideContext} from './setup-guide-model';

export function mountGuideQuickNote(parent: HTMLElement, ctx: GuideContext): void {
    const {signal, example: {title, note: initial = ''}} = ctx;
    const root = parent.createDiv('ls-practice-sheet library-quick-note-modal library-ui library-kit');
    root.createEl('h2', {text: 'Quick note'}).createSpan({cls: 'library-modal-context', text: title});
    const input = new TextAreaComponent(root).setValue(initial).setPlaceholder('What do you want to remember?').inputEl;
    input.rows = 4;
    input.addClass('library-quick-note-input');
    input.setAttribute('aria-label', 'Quick note');
    const status = root.createDiv({cls: 'library-finish-error', attr: {role: 'status'}});
    const controls = root.createDiv('modal-button-container library-finish-actions');
    function save() {
        if (signal.aborted || !root.isConnected) return;
        const note = input.value.trim() ? input.value : '';
        if (note === initial) return ctx.back();
        // Same content checks as quick-note-text, without creating or rendering Markdown.
        const error = /^ {0,3}#{1,2}[ \t]+/mu.test(note) ? 'Use smaller headings within Quick note.'
            : /^ {0,3}(?:> *)?\[![^\]]+\]/mu.test(note) || inspectMarkdown(note, () => {}).closing
                ? 'Check the callout or comment markers in Quick note.' : '';
        if (error) {
            input.setAttribute('aria-invalid', 'true');
            status.setText(error);
            input.focus();
            return;
        }
        ctx.save({note}, title + ' · quick note saved');
    }
    input.addEventListener('input', () => {
        input.removeAttribute('aria-invalid');
        status.empty();
    }, {signal});
    button(controls, {label: 'Cancel', kind: 'secondary', signal, onClick: () => ctx.back()});
    button(controls, {label: 'Save', kind: 'primary', signal, onClick: save});
    root.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing || event.shiftKey || event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) save();
    }, {signal});
    // The guide is already open. Focus inside the initiating tap for phone keyboards.
    if (!signal.aborted) input.focus({preventScroll: true});
}
