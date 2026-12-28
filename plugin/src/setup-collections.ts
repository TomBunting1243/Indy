import {guideExamples, type GuideMedium, type GuideVisit} from './setup-guide-model';
import {createSetupPreview} from './setup-stage';
import type {SetupChoices} from './setup-preference';
import {posterSetting, posterStorageHelp} from './poster-storage-help';
import {button} from './kit/button';
import {icon} from './kit/icon';
import {card} from './kit/card';
import {MEDIA_LIBRARIES} from './library-nav';
import type {Medium} from './media-lens-schemas';
import type {StandardFolderPreview} from './setup-standard-folders';

function checkbox(container: HTMLElement, title: string, detail: string, checked: boolean, symbol?: string) {
    const line = container.createEl('label', {cls: 'library-page-row'});
    const input = line.createEl('input', {attr: {type: 'checkbox'}});
    input.checked = checked;
    if (symbol) icon(line, symbol, 'library-collection-icon');
    const copy = line.createSpan();
    copy.createEl('strong', {text: title});
    copy.createSpan({text: detail});
    return input;
}

/** The returned reader reports only an explicit change to the displayed choice. */
export function posterChoice(container: HTMLElement, value: boolean | undefined, extraHint = ''): () => Partial<SetupChoices> {
    if (value === undefined) {
        container.createEl('p', {text: posterStorageHelp});
        return () => ({});
    }
    const hint = 'Save supported images in the Artwork folder.';
    const box = checkbox(container, posterSetting, hint + extraHint, value);
    const details = container.createEl('details', {cls: 'library-artwork-help'});
    details.createEl('summary', {text: 'Where images go'});
    details.ontoggle = () => {
        if (details.open && details.isConnected) details.scrollIntoView?.({block: 'nearest'});
    };
    const action = 'Library: Page actions… → Download current poster';
    details.createEl('p', {text: 'Images stay online by default. If a download fails, the online link stays.'});
    details.createEl('p', {text: 'Turning downloads off keeps existing files.'});
    details.createEl('p', {text: 'For one poster, use ' + action + '.'});
    const screenshots = 'Screenshots';
    details.createEl('p', {text: 'Chosen game images go in the ' + screenshots + ' folder beside the note.'});
    const google = 'Google Books';
    details.createEl('p', {text: 'Movie stills and ' + google + ' covers stay online.'});
    return () => box.checked === value ? {} : {downloadNewPosters: box.checked};
}

export function mountCollections(parent: HTMLElement, preview: StandardFolderPreview, signal: AbortSignal,
    values: Readonly<SetupChoices> | undefined, custom: (trigger: HTMLElement) => void, submit: (selection: Medium[]) => void, cancel: () => void,
    addReplay?: (intro: HTMLElement) => void, presentation?: {visit: GuideVisit; refresh?: () => void}) {
    const body = parent.createDiv('library-setup-choices library-collections');
    const destination = preview.createParent
        ? 'We’ll create Library and a folder for each collection you choose.'
        : 'Each collection gets a folder in Library.';
    const intro = body.createEl('p', {text: destination + ' No titles will be added.'});
    addReplay?.(intro);
    const grid = body.createDiv('ls-stage');
    const folders = grid.createDiv('ls-stage-work library-collection-folders');
    let lastChecked: GuideMedium | undefined;
    const toolbar = folders.createDiv('library-page-toolbar');
    const count = toolbar.createDiv({cls: 'library-page-status', attr: {role: 'status'}});
    const boxes = new Map<Medium, HTMLInputElement>();
    const selected = () => [...boxes].filter(([, box]) => box.checked).map(([medium]) => medium);
    const toggle = button(toolbar, {kind: 'quiet', label: 'Deselect all', signal, onClick: () => {
        const check = selected().length !== boxes.size;
        lastChecked = undefined;
        boxes.forEach(box => {box.checked = check;});
        update();
    }});
    const rows = card(folders).body;
    for (const {medium, path} of preview.choices) {
        const {label, icon} = MEDIA_LIBRARIES.find(item => item.medium === medium)!;
        const box = checkbox(rows, label, path, true, icon);
        box.addEventListener('change', () => {
            if (box.checked) lastChecked = medium;
            else if (lastChecked === medium) lastChecked = undefined;
            update();
        }, {signal});
        boxes.set(medium, box);
    }
    const existing = button(folders, {label: 'Use existing or custom folders…', kind: 'link', icon: 'folder-open', signal, onClick: () => custom(existing)});
    const aside = grid.createDiv('ls-stage-aside');
    const sample = createSetupPreview(aside);
    sample.element.classList.add('is-compact-preview', 'library-note-example');
    const options = aside.createDiv('library-collection-options');
    const notes = card(options, {title: 'New notes'}).body;
    const markdownOnly = values?.markdownOnlyNewNotes;
    const markdown = markdownOnly === undefined ? undefined : checkbox(notes, 'Markdown only',
        'Keep properties and plain text. Skip pages during this setup.', markdownOnly);
    const readPoster = posterChoice(notes, values?.downloadNewPosters);
    const examples = guideExamples();
    notes.addEventListener('change', updateExample, {signal});
    if (presentation) presentation.refresh = () => {
        lastChecked = undefined;
        updateExample();
    };
    function updateExample() {
        const visit = presentation?.visit;
        const preferred = lastChecked ?? visit?.selected;
        const choice = preview.choices.find(({medium}) => medium === preferred && boxes.get(medium)?.checked)
            ?? preview.choices.find(({medium}) => boxes.get(medium)?.checked);
        if (!choice) {
            sample.show(undefined, 'Select a collection to preview a note.');
            return;
        }
        const {medium, path} = choice;
        const {title, year} = visit?.examples?.[medium] ?? examples[medium];
        const base = medium === 'book' ? title : `${title} (${year})`;
        const tree = sample.show(medium, 'Example note');
        function line(cls: string, symbol: string, text: string) {
            const row = tree.createDiv('ls-example-line ' + cls);
            icon(row, symbol);
            row.createSpan({text});
        }
        line('ls-example-root', 'folder-open', medium === 'tv' ? `${path}/${base}/` : path + '/');
        line('ls-example-file', 'file-text', base + '.md');
        const download = readPoster().downloadNewPosters ?? values?.downloadNewPosters;
        if (download !== undefined) {
            const image = medium === 'book' || medium === 'game' ? 'cover' : 'poster';
            line('ls-example-image', 'image', download ? 'Artwork/ for supported images' : 'Online ' + image);
        }
    }
    const command = 'Library: Set up collections';
    body.createDiv({cls: 'library-collection-hint', text: 'To return, run ' + command + ' from the command palette.'});
    const foot = parent.createDiv('library-setup-foot');
    button(foot, {kind: 'quiet', label: 'Not now', signal, onClick: cancel}).addClass('library-setup-back');
    const confirm = button(foot, {kind: 'primary', label: '', signal, onClick: () => submit(selected())});
    function update() {
        updateExample();
        const n = selected().length;
        count.setText(n + ' of ' + boxes.size + ' selected');
        toggle.querySelector('.fd-btn__label')?.setText(n === boxes.size ? 'Deselect all' : 'Select all');
        confirm.disabled = !n;
        confirm.querySelector('.fd-btn__label')?.setText(!n ? 'Set up collections' : 'Set up ' + n + (n === 1 ? ' collection' : ' collections'));
    }
    update();
    return (): Partial<SetupChoices> => ({
        ...(markdown && markdown.checked !== markdownOnly ? {markdownOnlyNewNotes: markdown.checked} : {}),
        ...readPoster(),
    });
}
