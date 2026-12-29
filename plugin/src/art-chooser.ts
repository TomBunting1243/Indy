import {titleKind} from './media-customization';
import {mountCustomize} from './widget-actions';
import {artworkGrid} from './title-widget-display';
import {validateArt} from './validate-art';
import {currentPosterUrl, downloadCurrentPoster} from './current-poster';
import {catalogImageUrl, createImages} from './images';
import {validComponent} from './media-folders';
import {setIcon, type App, type TFile} from 'obsidian';
import {MobileModal} from './mobile-sheet';
import {artName, type ArtOption, type ArtRole} from './art-model';
import {preserveMediaFrontmatter, splitMediaFrontmatter} from './media-frontmatter';
import {undoNotice, type ProductionEdits, type ProductionPatch} from './production-edits';
import {stringValue} from './lens';
import {AttachmentBatch, AttachmentChanged, captureAttachmentNote, type AttachmentNote} from './attachment-ownership';
import {BookArtUnavailable, captureArtLookup, checkBookArtwork, type ArtLookup} from './art-sources';
import type {MediaFolderRevision} from './media-folders';

export interface ArtSources {
    readMediaFolders?: () => MediaFolderRevision;
    load(file: TFile, kind: string, role: ArtRole, lookup: ArtLookup): Promise<ArtOption[]>;
    fetch(url: string): Promise<ArrayBuffer>;
}
export function artFolder(file: TFile): string {
    return file.path.slice(0, file.path.lastIndexOf('/') + 1) + 'Artwork';
}

// Compare only known provider size variants. A local filename or an arbitrary
// URL ending in the same basename cannot establish that the images match.
function artIdentity(url: string): string {
    return url.replace(/^(https?:\/\/image\.tmdb\.org\/t\/p\/)(?:original|[wh]\d+)\//u, '$1')
        .replace(/^(https?:\/\/images\.igdb\.com\/igdb\/image\/upload\/)t_[a-z0-9_]+\//u, '$1')
        .replace(/^(https?:\/\/covers\.openlibrary\.org\/b\/id\/\d+)-[SML]\.jpg$/u, '$1.jpg');
}

/** Narrow art-only permission, preserving all untouched YAML and prose. Loaded only on an art edit. */
export function patchArt(text: string, patch: ProductionPatch, file: TFile): string {
    const display = Object.hasOwn(patch, 'display_cover') ? 'display_cover' : 'display_banner';
    const path = patch[display], prefix = artFolder(file) + '/';
    if (typeof path !== 'string' || !path.startsWith(prefix) || !validComponent(path.slice(prefix.length))
        || !path.endsWith('.jpg') || Object.keys(patch).length !== 1) throw new Error('Library: invalid art edit');
    const {fm, body} = splitMediaFrontmatter(text);
    return preserveMediaFrontmatter(text, {...fm, ...patch}, body);
}

export interface PreparedArtNote {
    readonly before: string;
    check(): void;
    replace(after: string, label: string, checkImages: () => void, restoreImages: () => void): Promise<() => Promise<void>>;
}
interface SaveArtOptions {returnUndo?: boolean; prepared?: PreparedArtNote;}

/** A failed request can race a stale selection too. Keep a partial-write warning intact. */
async function checkedFailure(error: unknown, lookup?: ArtLookup) {
    if (!lookup || error instanceof AttachmentChanged || error instanceof Error && 'hasPartialWrites' in error) return error;
    try {await lookup.verify(); lookup.check();}
    catch (changed) {return changed;}
    return error;
}

/** A surrounding sheet can own the returned Undo and suppress this chooser's notice; pass its silent edits writer. */
export async function saveArt(app: App, file: TFile, role: ArtRole, option: ArtOption, sources: ArtSources, edits: ProductionEdits, options: SaveArtOptions = {}): Promise<() => Promise<void>> {
    const note = await captureAttachmentNote(app, file, options.prepared);
    return writeArt(note, role, option, sources, edits, options);
}

/** Dedicated title actions pin the displayed URL (and their own scoped writer) before confirmation. */
export async function saveCurrentPoster(app: App, file: TFile, kind: string, sources: ArtSources, edits: ProductionEdits,
    options: SaveArtOptions & {expectedUrl: string}, get: typeof fetch = (target, init) => activeWindow.fetch(target, init)): Promise<() => Promise<void>> {
    const note = await captureAttachmentNote(app, file, options.prepared);
    const lookup = captureArtLookup(note, kind, sources.readMediaFolders);
    return writeCurrentPoster(note, lookup, options.expectedUrl, sources, edits, options, get);
}

async function writeCurrentPoster(note: AttachmentNote, lookup: ArtLookup, expectedUrl: string, sources: ArtSources,
    edits: ProductionEdits, options: SaveArtOptions, get: typeof fetch): Promise<() => Promise<void>> {
    await lookup.verify();
    if (currentPosterUrl(lookup.kind, note.fm) !== expectedUrl) throw new AttachmentChanged(note.path);
    const poster: ArtOption = {id: expectedUrl, thumb: expectedUrl, full: expectedUrl, group: ''};
    return writeArt(note, 'poster', poster, {...sources, fetch: url => downloadCurrentPoster(lookup.kind, url, get)}, edits, options, lookup, true);
}

async function writeArt(note: AttachmentNote, role: ArtRole, option: ArtOption, sources: ArtSources, edits: ProductionEdits, options: SaveArtOptions, lookup?: ArtLookup, currentPoster = false) {
    // Direct saves must respect the same ownership boundary as the picker and Checkup.
    if (lookup?.kind === 'book' || !lookup) checkBookArtwork(note.fm);
    const {file, before} = note, directory = artFolder(file), batch = new AttachmentBatch(lookup ? {...note, check: lookup.check} : note, directory, currentPoster);
    try {
        await batch.beforeWrite();
        if (lookup?.kind === 'tv-season') await lookup.verify();
        batch.check();
        const url = catalogImageUrl(option.full);
        if (!url) throw new Error('Unsupported artwork source.');
        const bytes = (await sources.fetch(url)).slice(0);
        batch.check();
        await validateArt(bytes);
        const name = await batch.create(bytes, names => artName(file.basename, role, names));
        const {fm} = note;
        const label = (stringValue(fm.Title ?? '') || file.basename.replace(/\s*\(\d{4}\)$/u, '')) + ' · ' + role + ' changed';
        const patch = {[role === 'poster' ? 'display_cover' : 'display_banner']: directory + '/' + name};
        const after = patchArt(before, patch, file);
        await batch.beforeWrite();
        if (lookup?.kind === 'tv-season') await lookup.verify();
        batch.check();
        const undo = options.prepared ? await options.prepared.replace(after, label, () => {lookup?.check(); batch.checkImages();}, batch.checkImages)
            : await edits.replace([{file, before, after, validate: batch.check}], label, undefined, {guard: note.alive, exactText: true, pairedAttachment: true});
        await batch.confirm(after);
        note.owner();
        const restore = () => batch.undo(undo);
        if (!options.returnUndo) undoNotice(label, restore, 'Undo', {active: note.alive});
        return restore;
    } catch (error) {return batch.fail(error);}
}

export function chooseArt(app: App, file: TFile, kind: string, role: ArtRole, sources: ArtSources, edits: ProductionEdits, options: SaveArtOptions & {returnUndo: true}): Promise<(() => Promise<void>) | null>;
export function chooseArt(app: App, file: TFile, kind: string, role: ArtRole, sources: ArtSources, edits: ProductionEdits): Promise<boolean>;
export function chooseArt(app: App, file: TFile, kind: string, role: ArtRole, sources: ArtSources, edits: ProductionEdits, options: SaveArtOptions = {}): Promise<boolean | (() => Promise<void>) | null> {
    return new Promise(resolve => {
        const prepared = options.prepared;
        class ArtSheet extends MobileModal {
            protected sheetSize = 'task' as const;
            private picked: ArtOption | null = null;
            private note?: AttachmentNote;
            private lookup?: ArtLookup;
            private saved = false;
            private undo?: () => Promise<void>;
            private saving = false;
            private uncertain = false;
            private closed = false;
            private generation = 0;
            onOpen(): void {
                this.modalEl.addClasses(['library-art-modal', 'library-ui', `is-${role}`]);
                this.setTitle(role === 'poster' ? 'Change poster' : 'Change banner');
                const mobilePoster = role === 'poster' && this.modalEl.classList.contains('library-mobile-sheet');
                const destinationRow = mobilePoster ? this.contentEl.createDiv({cls: 'library-art-destination'}) : undefined;
                const destination = (destinationRow ?? this.contentEl).createEl('p', {cls: 'library-document-path', text: 'Save in ' + artFolder(file)});
                const body = this.contentEl.createDiv({cls: 'library-art-body'});
                const errorEl = this.contentEl.createDiv({cls: 'library-art-error', attr: {role: 'alert', 'aria-atomic': 'true'}});
                const download = (destinationRow ?? this.contentEl).createEl('button', {text: 'Download current poster', cls: 'library-art-download', attr: {type: 'button'}});
                let currentUrl: string | null = null;
                let loading = false;
                let retry: HTMLButtonElement | undefined;
                const actions = this.contentEl.createDiv({cls: 'modal-button-container'});
        if(titleKind(kind)) mountCustomize(this.app,actions,'artwork',kind);
                const cancel = actions.createEl('button', {text: 'Cancel', attr: {type: 'button'}});
                cancel.addEventListener('click', () => this.close());
                const primary = actions.createEl('button', {cls: 'mod-cta', attr: {type: 'button'}});
                const sync = () => {
                    const tiles = body.querySelectorAll<HTMLButtonElement>('button[data-id]');
                    const more = body.querySelector<HTMLButtonElement>('.library-art-more');
                    if (more) {
                        if (this.uncertain) more.hidden = true;
                        more.disabled = more.hidden || this.saving;
                    }
                    if (retry) {
                        retry.hidden = this.uncertain;
                        retry.disabled = this.saving || this.uncertain;
                    }
                    download.hidden = !currentUrl || this.uncertain;
                    download.disabled = download.hidden || this.saving;
                    primary.hidden = !tiles.length || this.uncertain;
                    primary.disabled = primary.hidden || !this.picked || this.saving;
                    primary.setText(this.saving ? 'Saving…' : role === 'poster' ? 'Use this poster' : 'Use this banner');
                    const canChoose = !primary.hidden || more?.hidden === false;
                    destination.hidden = this.uncertain || (!loading && !canChoose && download.hidden);
                    if (destinationRow) destinationRow.hidden = destination.hidden;
                    const closeOnly = destination.hidden && (!retry || retry.hidden);
                    cancel.setText(closeOnly ? 'Close' : 'Cancel');
                    cancel.toggleClass('library-art-close', closeOnly);
                    for (const tile of Array.from(tiles)) {
                        const picked = tile.dataset.id === this.picked?.id;
                        tile.toggleClass('is-picked', picked); tile.setAttr('aria-pressed', String(picked));
                        tile.disabled = this.saving || this.uncertain || !tile.classList.contains('is-loaded');
                    }
                };
                const save = (run: () => Promise<() => Promise<void>>) => {
                    if (!this.note || !this.lookup || this.saving || this.uncertain || this.closed) return;
                    this.saving = true; cancel.disabled = true; errorEl.empty(); sync();
                    void run().then(undo => {this.undo = undo; this.saved = true; this.saving = false; this.close();}, async (cause: unknown) => {
                        const error = await checkedFailure(cause, this.lookup);
                        if (this.closed) return;
                        this.saving = false; cancel.disabled = false;
                        this.uncertain = error instanceof AttachmentChanged || error instanceof Error && 'hasPartialWrites' in error;
                        if (this.uncertain) {
                            // Downloading the current poster can finish before alternatives arrive.
                            // Retire that lookup before revealing the recovery instructions.
                            this.generation++;
                            body.hidden = true;
                            if (loading) body.empty();
                            loading = false;
                            this.picked = null;
                            currentUrl = null;
                        }
                        errorEl.setText(this.uncertain && error instanceof Error ? error.message
                            : role === 'poster' ? 'Couldn’t save that poster · try again' : 'Couldn’t save that banner · try again');
                        sync();
                        errorEl.scrollIntoView?.({block: 'start'});
                    });
                };
                primary.addEventListener('click', () => {
                    const {picked, note, lookup} = this;
                    if (picked && note && lookup) save(() => writeArt(note, role, picked, sources, edits, options, lookup));
                });
                download.addEventListener('click', () => {
                    const {note, lookup} = this, url = currentUrl;
                    if (!url || download.disabled || !note || !lookup) return;
                    save(() => writeCurrentPoster(note, lookup, url, sources, edits, options, (target, init) => this.modalEl.ownerDocument.defaultView!.fetch(target, init)));
                });
                const load = async () => {
                    if (this.saving || this.uncertain || this.closed || loading) return;
                    loading = true; retry = undefined; currentUrl = null;
                    const generation = ++this.generation; this.picked = null; body.empty(); errorEl.empty(); sync();
                    const skeleton = artworkGrid(body.createDiv({cls: 'library-shots-grid library-art-grid'}),this.app,kind);
                    for (let i = 0; i < 8; i++) skeleton.createDiv({cls: 'library-shot-tile is-placeholder'});
                    try {
                        this.note ??= await captureAttachmentNote(app, file, prepared);
                        if (this.closed || generation !== this.generation) return;
                        this.lookup ??= captureArtLookup(this.note, kind, sources.readMediaFolders, () => !this.closed);
                        this.lookup.check();
                        if (kind === 'book') checkBookArtwork(this.note.fm);
                        if (role === 'poster' && !prepared) {
                            await this.lookup.verify();
                            if (this.closed || generation !== this.generation) return;
                            currentUrl = currentPosterUrl(kind, this.note.fm);
                            sync();
                        }
                        const loaded = (await sources.load(file, kind, role, this.lookup)).flatMap(option => {
                            const thumb = catalogImageUrl(option.thumb), full = catalogImageUrl(option.full);
                            return thumb && full ? [{...option, thumb, full}] : [];
                        });
                        if (this.closed || generation !== this.generation) return;
                        await this.lookup.verify();
                        if (this.closed || generation !== this.generation) return;
                        this.lookup.check();
                        body.empty();
                        const {fm} = this.note;
                        const current = stringValue((role === 'poster'
                            ? fm.display_cover ?? fm.Cover ?? fm.cover ?? fm.poster_url ?? currentPosterUrl(kind, fm)
                            : fm.display_banner ?? fm.Banner ?? fm.banner ?? fm.banner_url) ?? '');
                        const currentSrc = createImages(app).display(current, role === 'poster' ? 'cover' : 'banner', file.path);
                        if (current.trim()) {
                            const reference = mobilePoster ? body.createDiv({cls: 'library-art-reference'}) : body;
                            const heading = reference.createDiv({cls: 'library-art-heading', text: 'Current'});
                            const unavailable = () => {
                                heading.setAttr('role', 'status');
                                heading.setAttr('aria-live', 'polite');
                                heading.setText(`Current ${role} preview unavailable.`);
                            };
                            if (!currentSrc) unavailable();
                            else {
                                const grid = artworkGrid(reference.createDiv({cls: 'library-shots-grid library-art-grid'}),this.app,kind);
                                const tile = grid.createDiv({cls: 'library-shot-tile library-art-current'});
                                // Capture a non-bubbling image error before assigning the source.
                                tile.addEventListener('error', event => {
                                    if (this.closed || generation !== this.generation || !body.contains(reference) || grid.parentElement !== reference
                                        || heading.parentElement !== reference || event.target !== tile.querySelector('img')) return;
                                    grid.remove();
                                    unavailable();
                                }, {capture: true, once: true});
                                this.image(tile, currentSrc, 'Current');
                            }
                        }
                        const identity = artIdentity(current);
                        const options = current ? loaded.filter(option => artIdentity(option.full) !== identity && artIdentity(option.thumb) !== identity) : loaded;
                        if (!options.length) {
                            body.createDiv({cls: 'library-shots-empty', text: current
                                ? role === 'poster' ? 'No other posters found' : 'No other banners found'
                                : role === 'poster' ? 'No posters found for this title' : 'No banners found for this title'});
                            return;
                        }
                        // A custom image grid follows the screenshot chooser; no native control picks art.
                        const both = options.some(o => o.group === 'English') && options.some(o => o.group === 'Other');
                        const groups = new Map<string, {grid: HTMLElement; heading?: HTMLElement}>(), failed = new Set<string>(), drawn = new Set<string>();
                        for (const group of [...new Set(options.map(o => o.group))]) {
                            const heading = both ? body.createDiv({cls: 'library-art-heading'}) : undefined;
                            groups.set(group, {grid: artworkGrid(body.createDiv({cls: 'library-shots-grid library-art-grid'}),this.app,kind), heading});
                        }
                        const more = body.createEl('button', {cls: 'library-art-more', attr: {type: 'button'}});
                        const counts = () => {
                            for (const [group, section] of groups) {
                                const count = options.filter(o => o.group === group && !failed.has(o.id)).length;
                                section.heading?.setText(`${group}  ${count}`);
                                // Undrawn options still count toward Show all. Mounted tiles can be waiting for lazy images.
                                if (mobilePoster) section.grid.hidden = !section.grid.childElementCount;
                                if (section.heading) section.heading.hidden = count === 0 || section.grid.hidden;
                            }
                            const live = options.filter(o => !failed.has(o.id));
                            more.setText(`Show all ${live.length}`); more.hidden = live.every(o => drawn.has(o.id));
                            if (!live.length) {
                                for (const {grid} of groups.values()) grid.remove();
                                body.createDiv({cls: 'library-shots-empty', text: role === 'poster'
                                    ? 'Couldn’t load poster previews. Check your connection and try again.'
                                    : 'Couldn’t load banner previews. Check your connection and try again.'});
                            }
                        };
                        const draw = (option: ArtOption, index: number) => {
                            if (drawn.has(option.id) || failed.has(option.id)) return;
                            drawn.add(option.id);
                            const tile = groups.get(option.group)!.grid.createEl('button', {cls: 'library-shot-tile', attr: {type: 'button', 'data-id': option.id, 'aria-pressed': 'false'}});
                            tile.disabled = true;
                            const ready = () => {tile.disabled = this.saving || this.uncertain || this.closed || failed.has(option.id);};
                            this.image(tile, option.thumb, `${role === 'poster' ? 'Poster' : 'Banner'} ${index + 1}`, ready).addEventListener('error', () => {
                                if (this.closed || generation !== this.generation) return;
                                failed.add(option.id); tile.remove(); if (this.picked?.id === option.id) this.picked = null; counts(); sync();
                            }, {once: true});
                            tile.addEventListener('click', () => {
                                if (tile.disabled || this.closed || this.saving || this.uncertain || failed.has(option.id)) return;
                                this.picked = this.picked?.id === option.id ? null : option;
                                errorEl.empty(); sync();
                            });
                        };
                        options.slice(0, 24).forEach(draw); counts();
                        more.addEventListener('click', () => {if (more.disabled) return; options.forEach(draw); counts(); sync();});
                    } catch (cause) {
                        if (this.closed || generation !== this.generation) return;
                        const error = await checkedFailure(cause, this.lookup);
                        if (this.closed || generation !== this.generation) return;
                        body.empty();
                        if (error instanceof BookArtUnavailable) {
                            body.createDiv({cls: 'library-shots-empty', text: error.message});
                            return;
                        }
                        if (!this.note || error instanceof AttachmentChanged) {
                            this.uncertain = true;
                            body.createDiv({cls: 'library-shots-empty', text: error instanceof AttachmentChanged
                                ? error.message : 'The title is unavailable. Reopen the note and choose again.'});
                            return;
                        }
                        const message = error instanceof Error && /^(?:TMDB|IGDB) isn’t set up in Library’s settings$/u.test(error.message) ? error.message : role === 'poster' ? 'Couldn’t load posters · try again' : 'Couldn’t load banners · try again';
                        body.createDiv({cls: 'library-shots-empty', text: message});
                        retry = body.createEl('button', {text: 'Try again', attr: {type: 'button'}});
                        retry.addEventListener('click', () => void load());
                    } finally {
                        if (!this.closed && generation === this.generation) {
                            loading = false;
                            sync();
                        }
                    }
                };
                void load();
            }
            private image(tile: HTMLElement, src: string, label: string, ready?: () => void): HTMLImageElement {
                const selectable = tile.matches('button');
                const image = tile.createEl('img', {attr: {alt: selectable ? '' : label, loading: 'lazy', decoding: 'async'}});
                const loaded = () => {tile.addClass('is-loaded'); ready?.();};
                image.addEventListener('load', loaded, {once: true});
                image.src = src;
                if (image.complete && image.naturalWidth) loaded();
                if (selectable) {
                    setIcon(tile.createSpan({cls: 'library-shot-check'}), 'check');
                    tile.createSpan({cls: 'library-visually-hidden', text: label});
                }
                return image;
            }
            close(): void {if (!this.saving) super.close();}
            onClose(): void {this.closed = true; this.generation++; this.contentEl.empty(); resolve(options.returnUndo ? this.undo ?? null : this.saved);}
        }
        new ArtSheet(app).open();
    });
}
