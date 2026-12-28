import type {TFile} from 'obsidian';
import type {TitleKind} from './media-customization';
import {DOCUMENT_KINDS, DocumentIssue} from './document-defaults';
import {button, type ButtonKind} from './kit/button';
import {card, stack} from './kit/card';
import {field} from './kit/field';
import {segmented} from './kit/segmented';
import {skeleton, stateLine} from './kit/state';
import type LibraryPlugin from './main';
import {bindOwnedRoot, MobileTaskModal} from './mobile-sheet';
import {movieFieldText} from './movie-custom-properties';
import {captureMovieUpdate, type MovieUpdate, type MovieUpdatePreview} from './movie-custom-update-plan';
import type {MovieField} from './movie-customization';
import {undoFailure} from './undo-feedback';
import {undoToast} from './undo-toast';

const sessions = new WeakMap<LibraryPlugin, Set<MovieUpdateSheet>>();
const message = (error: unknown) => error instanceof DocumentIssue ? error.message
    : 'Library couldn’t read this note. Check its properties and reopen the note.';

export function openMovieUpdate(plugin: LibraryPlugin, file: TFile): void {
    openTitleUpdate(plugin, file, 'movie');
}

export function openTitleUpdate(plugin: LibraryPlugin, file: TFile, kind: TitleKind): void {
    if (plugin.disposed || !plugin.runtimeReady) return;
    if (!sessions.has(plugin)) {
        const sheets = new Set<MovieUpdateSheet>();
        sessions.set(plugin, sheets);
        plugin.register(() => {
            for (const sheet of sheets) sheet.dispose();
            sheets.clear();
            sessions.delete(plugin);
        });
    }
    const sheet = new MovieUpdateSheet(plugin, file, kind);
    sessions.get(plugin)!.add(sheet);
    sheet.open();
}

class MovieUpdateSheet extends MobileTaskModal {
    private release?: () => void;
    private handlers = new AbortController();
    private panel!: HTMLElement;
    private footer!: HTMLElement;
    private movie?: MovieUpdate;
    private readonly changes = new Map<string, string>();
    private writing: boolean | 'insert' = false;
    private busy = false;
    private ended = false;
    private confirming = false;
    private review?: HTMLButtonElement;

    constructor(private readonly plugin: LibraryPlugin, private readonly file: TFile, private readonly kind: TitleKind) {
        super(plugin.app);
    }

    onOpen() {
        this.modalEl.classList.add('library-kit', 'library-movie-update');
        this.release = bindOwnedRoot(this.app, this.modalEl);
        this.setTitle(this.kind === 'movie' ? 'Edit movie properties' : 'Update template writing');
        this.panel = stack(this.contentEl);
        this.panel.addClass('library-movie-update-body');
        this.footer = this.contentEl.createDiv({cls: 'modal-button-container library-movie-update-footer'});
        skeleton(this.panel, 'title');
        skeleton(this.panel, 'block');
        this.action('secondary', 'Cancel', 'cancel', () => this.close());
        void this.loadMovie();
    }

    onClose() {
        this.ended = true;
        this.handlers.abort();
        this.release?.();
        this.contentEl.empty();
        sessions.get(this.plugin)?.delete(this);
    }

    dispose() {
        // Unload can run before the host has updated the plugin's disposed flag.
        this.ended = true;
        super.dispose();
    }

    close(): void {
        if (this.ended || this.plugin.disposed) { super.close(); return; }
        if (this.busy) return;
        if (this.dirty) {
            if (this.confirming) {this.edit(); return;}
            this.reset();
            this.confirming = true;
            this.panel.createDiv({text: 'Discard your unsaved changes to this note?'});
            this.action('secondary', 'Keep editing', 'keep', () => this.edit()).focus();
            this.action('primary', 'Discard changes', 'discard', () => this.finish());
        } else this.finish();
    }

    private get live() {return !this.ended && !this.plugin.disposed && this.modalEl.isConnected;}
    private get dirty() {return this.changes.size > 0 || !!this.writing;}
    private finish() {
        this.ended = true;
        super.close();
    }

    private action(kind: ButtonKind, label: string, identity: string, onClick: () => void) {
        return button(this.footer, {label, identity, kind, signal: this.handlers.signal, onClick: () => {if (this.live && !this.busy) onClick();}});
    }

    private reset() {
        this.handlers.abort();
        this.handlers = new AbortController();
        this.confirming = false;
        this.panel.empty();
        this.panel.scrollTop = this.contentEl.scrollTop = 0;
        this.footer.empty();
        this.review = undefined;
    }

    private async loadMovie() {
        try {
            this.movie = await captureMovieUpdate(this.plugin, this.file, () => this.live, this.kind);
            if (this.live) this.edit();
        } catch (error) {
            if (!this.live) return;
            this.reset();
            stateLine(this.panel, {kind: 'failed', text: message(error), signal: this.handlers.signal});
            this.action('secondary', 'Close', 'close', () => this.finish()).focus();
        }
    }

    private target(path: string) {return DOCUMENT_KINDS[this.kind] + ' · ' + path;}

    private edit(error?: string) {
        this.reset();
        const {config, path, choice} = this.movie!;
        this.setTitle(this.kind === 'movie' ? 'Edit movie properties' : 'Update template writing');
        this.panel.createDiv({text: this.target(path), cls: 'library-movie-update-path'});
        if (error) this.alert(error);
        if (this.kind === 'movie' && config.fields.length) {
            const {body} = card(this.panel, {title: 'Personal properties'});
            for (const item of config.fields) this.input(body, item);
        }
        if (config.template.trim()) {
            const {body} = card(this.panel, {title: 'Template writing'});
            if (choice === 'insert' || choice === 'refresh') {
                segmented(body, {
                    name: 'Template writing', identity: 'writing', value: this.writing ? choice : 'keep',
                    options: [{value: 'keep', label: 'Keep as is'}, {value: choice, label: choice === 'insert' ? 'Add writing' : 'Refresh'}],
                    fill: true, signal: this.handlers.signal,
                    onChange: value => {this.writing = value === 'insert' ? 'insert' : value === 'refresh'; this.changed();},
                });
                body.createDiv({cls: 'library-movie-update-hint', text: choice === 'insert'
                    ? 'Add writing from the current template without replacing your text.'
                    : 'Refresh uses the current template and properties. It stops if you’ve edited the writing.'});
            } else {
                body.createDiv({text: 'Keep as is'});
                body.createDiv({cls: 'library-movie-update-hint', text: choice === 'edited'
                    ? 'Your writing has changed. Edit it in the note, or keep it as it is.'
                    : 'Library couldn’t find a safe place to add writing. Check the template placement and the note.'});
            }
        }
        if (!config.fields.length && choice !== 'insert' && choice !== 'refresh') {
            if (!choice) stateLine(this.panel, {kind: 'empty', signal: this.handlers.signal,
                text: this.kind === 'movie' ? 'Set up personal properties or a movie template in Library settings first.'
                    : 'Set up a template for this note type in Library settings first.'});
            this.action('secondary', 'Close', 'close', () => this.finish()).focus({preventScroll: true});
            return;
        }
        this.action('secondary', 'Cancel', 'cancel', () => this.close());
        this.review = this.action('primary', 'Preview changes', 'preview', () => {void this.preview();});
        this.review.disabled = !this.dirty;
        if (!error) this.panel.querySelector<HTMLElement>('input, [role="radio"][aria-checked="true"]')?.focus({preventScroll: true});
    }

    private input(parent: HTMLElement, item: MovieField) {
        const {id, key, type} = item;
        const original = movieFieldText(this.movie!.values[id]);
        const value = this.changes.get(id) ?? original;
        const onInput = (text: string) => {
            if (text === original) this.changes.delete(id);
            else this.changes.set(id, text);
            this.changed();
        };
        const row = parent.createDiv({cls: 'library-movie-update-row'});
        row.createSpan({text: key, cls: 'library-movie-update-label'});
        const options = {name: key, identity: 'property-' + id, signal: this.handlers.signal, value};
        if (type === 'checkbox') {
            segmented(row, {...options, fill: true, onChange: onInput, options: [
                ...(original ? [] : [{value: '', label: 'Unset'}]), {value: 'true', label: 'Yes'}, {value: 'false', label: 'No'},
            ]});
        } else {
            const input = field(row, {...options, onInput, placeholder: type === 'list' ? 'Separate items with commas'
                : type === 'number' ? 'Number' : 'Optional'});
            input.type = type === 'date' ? 'date' : 'text';
            input.value = value;
            if (type === 'number') input.inputMode = 'decimal';
        }
    }

    private changed() {
        if (this.review) this.review.disabled = !this.dirty;
        this.panel.querySelector('[role="alert"]')?.remove();
    }

    private alert(text: string) {
        const alert = this.panel.createDiv({text, cls: 'library-movie-update-error', attr: {role: 'alert', tabindex: '-1'}});
        alert.focus();
    }

    private lock(busy: boolean) {
        this.busy = busy;
        this.panel.inert = this.footer.inert = busy;
        this.modalEl.setAttr('aria-busy', String(busy));
    }

    private async preview() {
        if (this.busy || !this.live || !this.dirty) return;
        this.lock(true);
        try {
            const plan = await this.movie!.preview(this.changes, this.writing);
            if (!this.live) return;
            this.lock(false);
            this.reset();
            this.setTitle('Preview changes');
            const name = this.panel.createDiv({text: this.target(plan.path), cls: 'library-movie-update-path', attr: {tabindex: '-1'}});
            for (const change of plan.properties) this.comparison(change.key, change);
            if (plan.writing) this.comparison('Template writing', plan.writing, 'No template writing');
            else this.panel.createDiv({cls: 'library-movie-update-hint', text: 'Your writing stays as it is.'});
            const source = this.panel.createEl('details');
            source.createEl('summary', {text: 'Compare the full Markdown'});
            for (const [title, text] of [['Before', plan.before], ['After', plan.after]]) {
                source.createEl('h3', {text: title});
                source.createEl('pre', {text});
            }
            this.action('secondary', 'Back', 'back', () => this.edit());
            this.action('primary', 'Update note', 'update', () => {void this.update(plan);});
            name.focus({preventScroll: true});
        } catch (error) {
            this.lock(false);
            if (this.live) this.edit(message(error));
        }
    }

    private comparison(title: string, change: {before: string; after: string}, empty = 'Unset') {
        const {body} = card(this.panel, {title});
        body.addClass('library-movie-update-comparison');
        for (const [label, text] of [['Before', change.before], ['After', change.after]]) {
            const side = body.createDiv();
            side.createDiv({text: label, cls: 'library-movie-update-hint'});
            side.createDiv({text: text || empty, cls: 'library-movie-update-value'});
        }
    }

    private async update(plan: MovieUpdatePreview) {
        if (this.busy || !this.live) return;
        this.lock(true);
        let undo: () => Promise<void>;
        try {
            undo = await plan.apply();
        } catch (error) {
            this.lock(false);
            if (!this.live) return;
            if (error instanceof Error && 'hasPartialWrites' in error && error.hasPartialWrites) {
                this.handlers.abort();
                this.handlers = new AbortController();
                this.changes.clear();
                this.writing = false;
                this.footer.empty();
                this.action('secondary', 'Close', 'close', () => this.finish());
                this.alert('Library couldn’t confirm the update. Compare the Markdown above with the note before editing again.');
            } else this.edit(message(error));
            return;
        }
        const {plugin} = this;
        this.lock(false);
        try {
            undoToast('Updated ' + this.file.basename, undo, 'Undo',
                {doc: this.modalEl.ownerDocument, active: () => !plugin.disposed && plugin.runtimeReady});
            this.finish();
        } catch {
            // A failed notice must never submit the note again or lose its receipt.
            this.reset();
            this.changes.clear();
            this.writing = false;
            this.setTitle('Note updated');
            this.panel.createDiv({text: plan.path});
            this.action('secondary', 'Undo', 'undo', () => {
                this.lock(true);
                void undo().then(() => this.finish(), (error: unknown) => {
                    this.lock(false);
                    this.panel.querySelector('[role="alert"]')?.remove();
                    if (!(error instanceof Error && 'retryableUndo' in error && error.retryableUndo === true)) {
                        this.footer.querySelector('button')?.remove();
                    }
                    this.alert(undoFailure(error));
                });
            });
            this.action('primary', 'Done', 'done', () => this.finish()).focus();
        }
    }
}
