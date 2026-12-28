import {guideExamples, type GuideVisit} from './setup-guide-model';
import {drawGuideCover} from './setup-guide-images';
import {createSetupPreview} from './setup-stage';
import {hubSectionForKey} from './hub-sections';
import {Scope, type App} from 'obsidian';
import type {Toast} from './undo-toast';
import {button} from './kit/button';
import {icon as drawIcon} from './kit/icon';
import {card} from './kit/card';
import {list, row} from './kit/row';
import type {Medium} from './media-lens-schemas';
import {MEDIA_LIBRARIES, openLibraryHub} from './library-nav';
import {createSetupPages, previewSetupPages, type SetupPage} from './setup-pages';

export interface SetupPageContext {
    paths: Partial<Record<Medium, string>>;
    guided: boolean;
    visit?: GuideVisit;
    skipPages?: boolean;
    title?: HTMLElement;
    beforeOpen?: () => void;
    setupMore: () => void;
    add: (medium: Medium) => void;
}

export function mountSetupPages(panel: HTMLElement, app: App, signal: AbortSignal, current: () => boolean,
    alive: () => boolean, saved: boolean, close: HTMLButtonElement, back: () => void, dispose: () => void, changed: Map<string, SetupPage>,
    context?: SetupPageContext) {
    const guided = context?.guided;
    const pageTitle = context?.title?.textContent ?? 'Home and collection pages';
    const assigned = MEDIA_LIBRARIES.flatMap(({medium, label, icon, path}) => {
        const folder = medium && context?.paths[medium];
        return medium && folder ? [{medium, label, folder, icon, path}] : [];
    });
    function assignedPage(page: SetupPage) {
        const medium = MEDIA_LIBRARIES.find(item => item.path === page.path)?.medium;
        return !medium || !context || Boolean(context.paths[medium]);
    }
    let firstVisit = guided;
    let finished = false;
    const libraryName = 'Library', historyCommand = 'Recent changes';
    const active = () => !signal.aborted && current();
    const body = panel.createDiv('library-setup-choices');
    const stage = guided && assigned.length ? body.createDiv('ls-stage ls-pages') : undefined;
    const work = stage?.createDiv('ls-stage-work') ?? body;
    const previewPane = stage && createSetupPreview(stage);
    const preferred = assigned.find(item => item.medium === context?.visit?.selected) ?? assigned[0];
    const addWithoutLookup = 'Add without lookup';
    const manualHint = '(Manual on smaller screens).';
    const addHelp = 'Search a catalog or choose ' + addWithoutLookup + ' ' + manualHint;
    const intro = work.createEl('p', {text: guided
        ? 'Pages are optional. Home links your collections. Each collection page groups titles by status.'
        : libraryName + ' creates missing folders and leaves existing notes unchanged.'});
    const toolbar = work.createDiv('library-page-toolbar');
    const status = toolbar.createDiv({cls: 'library-page-status', attr: {role: 'status', tabindex: -1}});
    const selection = toolbar.createDiv();
    const undo = work.createDiv('library-page-undo');
    const content = work.createDiv('library-page-content');
    const foot = panel.createDiv('library-setup-foot');
    const backLabel = 'Back to setup';
    const backButton = button(foot, {label: 'Back', kind: 'quiet', signal, onClick: back});
    backButton.setAttr('aria-label', backLabel);
    backButton.addClass('library-setup-back');
    const label = backButton.querySelector('.fd-btn__label')!;
    label.createSpan({text: backLabel.slice('Back'.length)});
    const done = button(foot, {label: 'Done', kind: 'secondary', signal, onClick: () => {
        if (!active() || writing) return;
        if (guided && !finished) render([]);
        else dispose();
    }});
    const action = foot.createDiv();
    let pages: SetupPage[] = [];
    let writing = false;
    let previewFailed = false;
    let creationToast: Toast | undefined;
    const Controller = panel.ownerDocument.defaultView?.AbortController ?? AbortController;
    let controls = new Controller();
    signal.addEventListener('abort', () => controls.abort(), {once: true});

    function reset() {
        controls.abort();
        controls = new Controller();
        selection.empty();
        undo.empty();
        if (previewPane) {
            previewPane.element.hidden = true;
            previewPane.element.removeClass('is-compact-preview');
            previewPane.show(undefined, '');
            stage?.removeClass('is-ready');
            action.removeClass('ls-add-action');
        }
        intro.hidden = false;
        status.removeClass('is-result');
        status.removeClass('is-success');
        done.classList.replace('fd-btn--primary', 'fd-btn--secondary');
        content.empty();
        action.empty();
        body.scrollTop = 0;
    }

    async function preview(retry = false) {
        if (!active() || writing) return;
        finished = false;
        context?.title?.setText(pageTitle);
        done.querySelector('.fd-btn__label')?.setText(guided ? 'Skip pages' : saved ? 'Skip' : 'Done');
        reset();
        pages = [];
        const pending = controls.signal;
        const checking = () => active() && !pending.aborted;
        status.setText('Checking pages…');
        if (retry) status.focus();
        try {
            const fresh = await previewSetupPages(app, checking);
            if (!checking()) return;
            previewFailed = false;
            pages = fresh.filter(page => !guided || assignedPage(page)).map(page => changed.get(page.path) ?? page);
            render();
        } catch {
            if (!checking()) return;
            previewFailed = true;
            status.setText('Couldn’t check which pages exist. Check again to refresh the list.');
            retryButton();
        }
    }

    function retryButton(more = false) {
        const choose = pages.every(page => page.status === 'ready') ? 'Choose pages' : 'Choose more pages';
        button(content, {label: more ? choose : 'Check again', kind: 'secondary', signal: controls.signal, onClick: () => void preview(true)});
    }

    function addAction(ctx: SetupPageContext) {
        const single = assigned.length === 1 ? assigned[0] : undefined;
        function dismissCreation() {
            try {creationToast?.hide();} catch { /* A missing notice must not prevent Add. */ }
            creationToast = undefined;
        }
        function launch(medium: Medium) {
            if (!active() || writing) return;
            dismissCreation();
            ctx.add(medium);
        }
        if (!assigned.length) {
            button(action, {label: 'Choose folder', kind: 'primary', signal: controls.signal, onClick: ctx.setupMore});
            return;
        }
        if (single) {
            button(action, {label: 'Add ' + (single.medium === 'tv' ? 'TV' : single.medium),
                kind: 'primary', signal: controls.signal, onClick: () => launch(single.medium)});
            return;
        }
        const signal = controls.signal;
        const chooser = panel.ownerDocument.createElement('div');
        chooser.addClass('library-setup-choices');
        const chooserStage = chooser.createDiv('ls-stage ls-add-chooser');
        const destinations = chooserStage.createDiv('ls-stage-work');
        const choices = list(card(destinations).body);
        const help = createSetupPreview(chooserStage);
        function showHelp(medium: Medium) {
            help.show(medium, 'Enter details by hand').createEl('p', {
                text: 'Choose ' + addWithoutLookup + ' in the Add window ' + manualHint,
            });
        }
        showHelp(preferred.medium);
        const mouse = panel.ownerDocument.defaultView?.matchMedia?.('(any-hover: hover) and (any-pointer: fine)');
        for (const {medium, label, folder} of assigned) {
            const destination = row(choices, {title: label, meta: folder, signal, onClick: () => {restore(); launch(medium);}});
            destination.removeClass('is-bare');
            const portrait = destination.createSpan('ls-add-portrait');
            destination.prepend(portrait);
            drawGuideCover(portrait, medium);
            destination.addEventListener('focusin', () => showHelp(medium), {signal});
            destination.addEventListener('pointerenter', event => {
                if (event.pointerType === 'mouse' && mouse?.matches) showHelp(medium);
            }, {signal});
        }
        const chooserFoot = panel.ownerDocument.createElement('div');
        chooserFoot.addClass('library-setup-foot');
        const resultsTitle = ctx.title?.textContent ?? '';
        const dialog = panel.closest('dialog');
        const keymap = app.keymap;
        let scope: Scope | undefined;
        function releaseScope() {
            if (!scope) return;
            const owned = scope;
            scope = undefined;
            keymap.popScope(owned);
        }
        signal.addEventListener('abort', releaseScope, {once: true});
        let scrollTop = 0;
        const add = button(action, {label: 'Add a title', kind: 'primary', signal, onClick: () => {
            if (!active() || writing) return;
            dismissCreation();
            scrollTop = body.scrollTop;
            body.replaceWith(chooser);
            foot.replaceWith(chooserFoot);
            ctx.title?.setText('Add a title');
            chooser.scrollTop = 0;
            if (dialog?.open && keymap && typeof Scope === 'function' && !scope) {
                const owned = new Scope();
                owned.register([], 'Escape', event => {
                    if (scope === owned) return escapeChooser(event);
                });
                scope = owned;
                keymap.pushScope(owned);
            }
            (ctx.title ?? choices.querySelector('button'))?.focus({preventScroll: true});
        }});
        function restore() {
            if (!active() || !chooser.isConnected) return;
            releaseScope();
            chooser.replaceWith(body);
            chooserFoot.replaceWith(foot);
            ctx.title?.setText(resultsTitle);
            body.scrollTop = scrollTop;
            add.focus({preventScroll: true});
        }
        button(chooserFoot, {label: 'Back', kind: 'quiet', signal, onClick: restore}).addClass('library-setup-back');
        button(chooserFoot, {label: 'Done', kind: 'secondary', signal, onClick: () => {releaseScope(); dispose();}});
        // Settings can consume Escape before a DOM listener or native dialog cancel.
        function escapeChooser(event: KeyboardEvent) {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing ||
                event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (!dialog?.open || !chooser.isConnected || !active()) return;
            const focused = panel.ownerDocument.activeElement;
            if (!focused || event.target !== focused || focused.closest('dialog, [role="dialog"], [popover]') !== dialog) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            restore();
            return false;
        }
        panel.ownerDocument.defaultView?.addEventListener('keydown', escapeChooser, {capture: true, signal});
        dialog?.addEventListener('cancel', event => {
            if (event.target !== dialog || !chooser.isConnected || !active()) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            restore();
        }, {capture: true, signal});
    }

    function render(result?: SetupPage[]) {
        reset();
        const signal = controls.signal;
        const selected = new Map<string, HTMLInputElement>();
        let lastChecked: string | undefined;
        finished = !!result;
        const eligible = pages.filter(page => page.status === 'ready' && assignedPage(page));
        const toggle = !result && eligible.length ? button(selection, {label: 'Select all', kind: 'quiet', signal, onClick: () => {
            const all = [...selected.values()].every(input => input.checked);
            lastChecked = undefined;
            selected.forEach(input => {input.checked = !all;});
            update();
        }}) : undefined;
        const visible = guided && result ? pages.filter(page => page.status !== 'ready') : pages;
        const foldersOnly = assigned.filter(item => !visible.some(page => page.path === item.path));
        if (guided && result && foldersOnly.length) {
            const folders = list(card(content).body);
            for (const {label, folder, icon} of foldersOnly) {
                row(folders, {title: label, meta: folder, leading: {kind: 'icon', icon}, signal});
            }
        }
        if (guided && result && assigned.length === 1 && assigned[0].medium === 'book') {
            const details = content.createEl('details', {cls: 'library-artwork-help'});
            details.createEl('summary', {text: 'Where images go'});
            const storage = 'Artwork folder beside the note', google = 'Google Books';
            const download = 'Library: Page actions… → Download current poster';
            details.createEl('p', {text: 'Downloads go in the ' + storage + '. ' + google + ' covers stay online.'});
            details.createEl('p', {text: download});
        }
        const rows = visible.length ? card(content).body : undefined;
        for (const page of visible) {
            const hub = MEDIA_LIBRARIES.find(item => item.path === page.path)!;
            const name = hub.medium ? hub.label : 'Home';
            const selectable = !result && eligible.includes(page);
            const line = rows!.createEl(selectable ? 'label' : 'div', {cls: 'library-page-row'});
            if (selectable) {
                const input = line.createEl('input', {attr: {type: 'checkbox'}});
                input.checked = !!firstVisit;
                selected.set(page.path, input);
                input.addEventListener('change', () => {
                    if (input.checked && hub.medium) lastChecked = page.path;
                    else if (lastChecked === page.path) lastChecked = undefined;
                    update();
                }, {signal});
            }
            const copy = line.createSpan();
            const title = copy.createEl('strong', {text: name});
            const folder = hub.medium && context?.paths[hub.medium];
            if (folder && folder !== page.path.slice(0, page.path.lastIndexOf('/'))) {
                copy.createSpan({text: 'Titles · ' + folder});
                copy.createSpan({text: 'Page · ' + page.path});
            } else copy.createSpan({text: page.path});
            if (page.status === 'existing' || page.status === 'created') {
                const state = copy.createSpan({text: page.status === 'created' ? 'Created' : 'Existing'});
                if (stage && result) {
                    state.addClass('ls-page-state');
                    title.after(state);
                }
                if (page.message) copy.createSpan({text: page.message});
                const open = button(line, {label: 'Open', kind: 'quiet', signal, onClick: () => {
                    if (!active() || writing) return;
                    context?.beforeOpen?.();
                    dispose();
                    if (alive()) openLibraryHub(app, page.path, alive, {receiptActive: alive, canCreate: () => false});
                }});
                open.setAttr('aria-label', 'Open ' + name);
            } else if (context && page.status === 'ready' && !assignedPage(page)) {
                const setup = button(line, {label: 'Set up', kind: 'quiet', signal, onClick: context.setupMore});
                setup.setAttr('aria-label', 'Set up ' + name);
            } else if (!selectable) {
                copy.createSpan({text: page.message ?? (page.status === 'ready' ? 'Skipped' : 'Couldn’t verify this page. Check your vault before trying again.')});
            }
        }
        firstVisit = false;
        const retry = previewFailed || pages.some(page => ['failed', 'cancelled', 'blocked'].includes(page.status));
        if (retry || result && eligible.length) retryButton(!retry);
        if (result) {
            const count = result.filter(page => page.status === 'created' || page.status === 'changed').length;
            done.querySelector('.fd-btn__label')?.setText('Done');
            intro.hidden = true;
            status.addClass('is-result');
            status.setText(!count && result.some(page => page.status === 'failed') ? 'Couldn’t confirm page creation.'
                : count + (count === 1 ? ' page created.' : ' pages created.'));
            if (result.some(page => page.status === 'created' && !page.message)) undo.setText('To undo page creation, open ' + historyCommand + '.');
            if (guided && context) {
                const warning = pages.some(page => page.status === 'changed' || page.status === 'created' && page.message);
                context.title?.setText(retry || warning ? 'Review your pages' : 'Your library is ready');
                const summary = assigned.length + (assigned.length === 1 ? ' collection set up.' : ' collections set up.');
                const detail = previewFailed ? ' Couldn’t check which pages exist. No pages created in this step.'
                    : retry || warning ? ' Check the messages beside each page.' : '';
                const receipt = summary + (count ? ' ' + status.textContent : '') + detail;
                if (!retry && !warning && assigned.length) {
                    status.empty();
                    status.addClass('is-success');
                    drawIcon(status, 'circle-check', 'library-receipt-icon');
                    status.createSpan({text: receipt});
                    if (previewPane) {
                        stage?.addClass('is-ready');
                        previewPane.element.hidden = false;
                        previewPane.show(preferred.medium, 'Add your first title').createEl('p', {
                            text: assigned.length === 1 ? addHelp : 'Choose Queue for what’s next or Backlog for later.',
                        });
                    }
                    const learn = 'Library: Open handbook';
                    content.createEl('p', {cls: 'library-setup-reminder', text: 'Revisit the examples with ' + learn + '.'});
                } else status.setText(receipt);
                if (stage) action.addClass('ls-add-action');
                addAction(context);
            } else if (count) done.classList.replace('fd-btn--secondary', 'fd-btn--primary');
            body.scrollTop = 0;
            status.focus({preventScroll: true});
            return;
        }
        if (!toggle) {
            intro.hidden = true;
            status.setText(pages.every(page => page.status === 'existing') ? (guided ? 'All selected pages already exist.' : 'All five pages already exist.') : 'No pages available to create.');
            return;
        }
        const create = button(action, {label: '', kind: 'primary', signal, onClick: () => void save(paths())});
        function paths() {
            return [...selected].filter(([, input]) => input.checked).map(([path]) => path);
        }
        function showExample(checked: string[]) {
            if (!previewPane) return;
            const hubs = MEDIA_LIBRARIES.filter(hub => checked.includes(hub.path));
            const home = hubs.some(hub => !hub.medium);
            const collection = hubs.find(hub => hub.path === lastChecked)
                ?? hubs.find(hub => hub.medium === preferred.medium)
                ?? hubs.find(hub => hub.medium);
            previewPane.element.hidden = false;
            previewPane.element.addClass('is-compact-preview');
            if (!collection?.medium && !home) {
                previewPane.show(undefined, 'No pages selected').createEl('p', {text: 'Select a page to see an example or skip this step.'});
                return;
            }
            const medium = collection?.medium;
            const example = previewPane.show(medium, 'Example page').createDiv('library-page-example');
            if (!collection || !medium) {
                example.createEl('strong', {text: 'Home'});
                example.createEl('p', {text: 'Linked collections · ' + assigned.map(item => item.label).join(' · ')});
                return;
            }
            const sample = guideExamples()[medium];
            const practice = context?.visit?.examples?.[medium]?.status ?? sample.status;
            const key = practice === 'Watched' || practice === 'Finished' ? 'completed' : practice.toLowerCase().replace(' ', '-');
            const section = hubSectionForKey(medium, key);
            const group = section && (section.heading === practice || key === 'in-progress')
                ? section.heading : sample.status;
            example.createDiv({cls: 'ls-page-path', text: (home ? 'Home / ' : '') + collection.label});
            example.createEl('h4', {cls: 'ls-page-group', text: group});
            example.createEl('strong', {text: sample.title});
            example.createEl('p', {text: sample.year + ' · ' + sample.creator});
        }
        function update() {
            const checked = paths();
            showExample(checked);
            const n = checked.length;
            status.setText(n + ' of ' + selected.size + ' selected');
            toggle?.querySelector('.fd-btn__label')?.setText(n === selected.size ? 'Deselect all' : 'Select all');
            create.disabled = !n;
            create.querySelector('.fd-btn__label')?.setText(!n ? 'Create pages' : n === 1 ? 'Create 1 page' : 'Create ' + n + ' pages');
        }
        update();
    }

    async function save(paths: string[]) {
        if (!active() || writing || !paths.length) return;
        writing = true;
        close.disabled = backButton.disabled = done.disabled = true;
        reset();
        status.setText('Creating pages…');
        status.focus();
        let results: SetupPage[];
        try {
            results = await createSetupPages(app, paths, active, alive, toast => {creationToast = toast;});
        } catch {
            results = paths.map(path => ({path, status: 'failed', message: 'Couldn’t verify page creation. Check your vault before trying again.'}));
        }
        if (!active()) return;
        writing = false;
        close.disabled = backButton.disabled = done.disabled = false;
        for (const page of results) if (page.status === 'changed') changed.set(page.path, page);
        pages = pages.map(page => results.find(item => item.path === page.path) ?? page);
        render(results);
    }
    if (guided && context.skipPages) render([]);
    else void preview();
}
