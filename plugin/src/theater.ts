import {mountCustomize} from './widget-actions';
import {widgetEnabled} from './widget-settings';
import {collectionPosterSignals} from './movie-status-display';
import {MobileSuggestModal} from './mobile-sheet';

import {Notice, setIcon, type App, type Component, type MarkdownView, type TFile} from 'obsidian';
import {TheaterWatchFlow, readTheaterRevision, type RevisionValue} from './theater-flow';
import type {MovieLogDraft} from './production-bridge-movie';
import {priorMovieWatch} from './movie-rewatch';
import {displayDate} from './display-format';
import {paintPosterSignals} from './poster-signals';
import {createImages} from './images';
import {currentPosterUrl} from './current-poster';
import {isTheaterMovie, isTheaterFile, theaterFilms, theaterRecord, type TheaterRecord} from './theater-model';
import {ProductionEdits} from './production-edits';
import {captureMovieCreationScope, checkCurrentMovieScope, LEGACY_MEDIA_FOLDERS, validComponent, type MediaFolderRevision, type MovieCreationScope} from './media-folders';
import {isScopedMovieChild, isScopedMovieNote} from './movie-note-eligibility';
import {splitMediaFrontmatter} from './media-frontmatter';
import {isResearchRunPath, isTrackingPath} from './tracking-fence';
import {isTrackingFrontmatter, matchesRetainedWriteKind} from './tracking-write-retired';
import {watchFeedback, watchUnconfirmed} from './watch-feedback';
import {THEATER_CHANGED, type TheaterChoice, type OpenTheaterChild} from './watch-source';
export interface TheaterDeps {app: App; openTheater?: (movie: TFile, ...args: Parameters<OpenTheaterChild>) => ReturnType<OpenTheaterChild>; readMediaFolders?: () => MediaFolderRevision; logWatch(file: TFile, theater: string, back?: (draft: MovieLogDraft) => void, initialDraft?: MovieLogDraft): Promise<unknown>}
const caches = new WeakMap<App, Map<string, RevisionValue<TheaterRecord | null> & {file?: TFile}>>();
/** Reads at once on a page's first open: on a phone a whole library read in parallel stalls the page. */
const READS = 8;
const scalar = (value: unknown): string => typeof value === 'string' ? value : '';
type Film = {file: TFile; scope?: MovieCreationScope; check(source?: string): void};
type FilmInventory = {films: Film[]; scope?: MovieCreationScope; failure?: string};
type Venue = Pick<TheaterChoice, 'file' | 'path'>;
function currentVenue(app: App, venue: Venue): boolean {
    return venue.file.path === venue.path && app.vault.getFileByPath(venue.path) === venue.file && isTheaterFile(app, venue.file);
}
function current(film: Film, source?: string): boolean {
    try {film.check(source); return true;}
    catch {return false;}
}
function movieFiles({app, readMediaFolders}: TheaterDeps): FilmInventory {
    // Let Seen here report a failed read rather than projecting an empty shelf.
    const scope = readMediaFolders && captureMovieCreationScope(app.vault, readMediaFolders);
    const movies: Film[] = [];
    for (const file of app.vault.getMarkdownFiles()) {
        const {path} = file;
        if (scope) {
            const selected = scope;
            if (!isScopedMovieChild(file, selected) || !validComponent(file.name) || isResearchRunPath(path) || isTrackingPath(path)) continue;
            const active = ProductionEdits.sessionGuard(app);
            const valid = (fm: Record<string, unknown> | undefined) => fm && !isTrackingFrontmatter(fm)
                && Object.keys(fm).filter(key => key.toLowerCase() === 'type').length === 1
                && scalar(fm.Type ?? fm.type).trim().toLowerCase() === 'movie'
                && isScopedMovieNote(fm, path) && matchesRetainedWriteKind(fm, 'movie');
            const film: Film = {file, scope: selected.path === LEGACY_MEDIA_FOLDERS.movie ? undefined : selected, check: source => {
                checkCurrentMovieScope(app.vault, selected);
                if (!active() || file.path !== path || app.vault.getFileByPath(path) !== file || !isScopedMovieChild(file, selected)
                    || !valid(app.metadataCache.getFileCache(file)?.frontmatter)
                    || (source !== undefined && !valid(splitMediaFrontmatter(source).fm))) throw Error('This film changed. Choose it again.');
            }};
            if (current(film)) movies.push(film);
            continue;
        }
        if (!isTheaterMovie(path) || path.split('/').some(part => part.startsWith('.') || part.toLowerCase() === 'resume_session.md')
            || scalar(app.metadataCache.getFileCache(file)?.frontmatter?.Type).toLowerCase() !== 'movie') continue;
        try {
            const guard = ProductionEdits.forwardGuard(app, file);
            movies.push({file, check: source => {
                if (file.path !== path || app.vault.getFileByPath(path) !== file) throw Error('This film changed. Choose it again.');
                guard(source);
            }});
        } catch { /* A displaced or unavailable film is outside this theater's inventory. */ }
    }
    return {films: movies, scope};
}
async function projection(deps: TheaterDeps, theater: string, movies: Film[]) {
    const {app} = deps;
    let cache = caches.get(app); if (!cache) {cache = new Map(); caches.set(app, cache);}
    const paths = new Set<string>();
    const result: Array<{film: Film; record: TheaterRecord}> = [];
    for (let at = 0; at < movies.length; at += READS) {
        const batch = await Promise.all(movies.slice(at, at + READS).map(async film => {
            if (!current(film)) return null;
            const {file} = film, {path} = file;
            paths.add(path);
            if (cache.get(path)?.file !== file) cache.delete(path);
            const fm = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
            const revision = `${file.stat.mtime}:${file.stat.size}:${JSON.stringify(fm)}`;
            const pending = readTheaterRevision(cache, path, revision, async () => {
                if (!current(film)) return null;
                const content = await app.vault.cachedRead(file);
                if (!current(film, content)) return null;
                return theaterRecord({path, title: scalar(fm.Title) || file.basename, frontmatter: fm, content});
            });
            const entry = cache.get(path)!;
            entry.file = file;
            const record = await pending;
            if (!record && cache.get(path) === entry) cache.delete(path);
            return record && {film, record};
        }));
        for (const entry of batch) if (entry) result.push(entry);
    }
    for (const path of cache.keys()) if (!paths.has(path)) cache.delete(path);
    const candidates = new Map<string, TFile[]>();
    return theaterFilms(result.filter(({film}) => current(film)).map(({record}) => record), theater, (value, source) => {
        const link = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/u.exec(value.trim()), target = link?.[1];
        if (!target) return null;
        if (!target.includes('/')) {
            // Share only the ordered candidates during this synchronous pass. Pending
            // theaters still need their metadata and revision checked on every visit.
            const name = target.replace(/\.md$/u, '');
            let files = candidates.get(name);
            if (!files) {
                files = app.vault.getMarkdownFiles().filter(file => file.basename === name);
                candidates.set(name, files);
            }
            let matches = 0;
            for (const file of files) if (isTheaterFile(app, file)) matches++;
            if (matches !== 1) return null;
        }
        const resolved = app.metadataCache.getFirstLinkpathDest(target, source);
        return resolved && isTheaterFile(app, resolved) ? resolved.path : null;
    });
}
function filmFeedback(error: unknown): string {
    if (watchUnconfirmed(error)) return watchFeedback(error, 'save');
    if (error instanceof Error) {
        switch (error.message) {
            case 'This film changed. Choose it again.':
            case 'Library: the media folder or note changed. Reopen the title.':
                return 'The movie folder or note changed. Reopen the film picker.';
            case 'Library: Movie watch history needs review before logging.':
            case 'Library: choose a Movie note with unambiguous properties.':
                return watchFeedback(error, 'save');
        }
        // A closed sheet may have already turned its opening or save failure into safe guidance.
        if (error.cause) {
            const saved = watchFeedback(error.cause, 'save');
            if (error.message === saved) return saved;
        }
    }
    return watchFeedback(error, 'open');
}
function inventoryFeedback(error: unknown): string {
    switch (error instanceof Error ? error.message : '') {
        case 'Library: selected Movie folder is unavailable':
            return 'The Movies folder is unavailable. Check Media folders in Settings → Library.';
        case 'Library: selected Movie folder settings changed':
        case 'Library: selected Movie folder moved or was replaced':
            return 'The movie folder or note changed. Reopen the film picker.';
        default: return 'Couldn’t read the Movies folder. Try again.';
    }
}
function pickerInventory(deps: TheaterDeps): FilmInventory {
    try {
        const inventory = movieFiles(deps);
        inventory.films.sort((a, b) => a.file.basename.localeCompare(b.file.basename));
        return inventory;
    } catch (error) {
        return {films: [], failure: inventoryFeedback(error)};
    }
}
class FilmPicker extends MobileSuggestModal<TFile> {
    constructor(app: App, private deps: TheaterDeps, private theater: Venue, private returnFocus: HTMLElement, private flow = new TheaterWatchFlow(),
        private inventory = pickerInventory(deps)) {
        super(app);
        this.modalEl.addClass('library-theater-film-picker');
        this.setPlaceholder('Choose a film');
    }
    onOpen(): void {void super.onOpen(); this.inputEl.value = this.flow.query; this.inputEl.dispatchEvent(new Event('input', {bubbles: true}));}
    getSuggestions(query: string): TFile[] {
        if (this.inventory.scope) {
            try {checkCurrentMovieScope(this.app.vault, this.inventory.scope);}
            catch (error) {this.emptyStateText = inventoryFeedback(error); return [];}
        }
        const search = query.trim().toLocaleLowerCase();
        const files = this.inventory.films.filter(film => current(film)).map(({file}) => file);
        this.emptyStateText = this.inventory.failure ?? (files.length && search ? 'No matching films.' : 'No films available to log.');
        return search ? files.filter(file => (scalar(this.app.metadataCache.getFileCache(file)?.frontmatter?.Title) || file.basename).toLocaleLowerCase().includes(search)) : files;
    }
    renderSuggestion(file: TFile, el: HTMLElement): void {
        const film = this.inventory.films.find(row => row.file === file);
        if (!film || !current(film)) return;
        const fm = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
        const source: unknown = fm.display_cover ?? fm.Cover ?? fm.cover ?? fm.poster_url ?? currentPosterUrl('movie', fm);
        const image = createImages(this.app).display(source, 'card', file.path);
        el.addClass('library-theater-film-choice');
        const art = el.createDiv({cls: 'library-theater-choice-art', attr: {'aria-hidden': 'true'}});
        if (!image) setIcon(art, 'film');
        else {
            const poster = art.createEl('img', {attr: {alt: '', loading: 'lazy', decoding: 'async'}});
            poster.addEventListener('error', () => {
                if (poster.parentElement !== art || poster.getAttribute('src') !== image) return;
                poster.remove();
                if (!art.firstElementChild) setIcon(art, 'film');
            }, {once: true});
            poster.src = image;
        }
        const text = el.createDiv(); text.createDiv({text: scalar(fm.Title) || file.basename});
        const meta = text.createDiv({cls: 'library-theater-choice-meta', text: [scalar(fm.Year), fm['Date Completed'] ? 'Watched' : 'Unwatched'].filter(Boolean).join(' · ')});
        void this.app.vault.cachedRead(file).then(content => {
            if (current(film, content)) meta.setText([scalar(fm.Year), priorMovieWatch(fm, content) ? 'Watched' : 'Unwatched'].filter(Boolean).join(' · '));
        }, () => meta.setText('Watch history unavailable'));
    }
    onChooseSuggestion(file: TFile): void {
        const film = this.inventory.films.find(row => row.file === file);
        const path = file.path;
        let returnedToPicker = false;
        const run = async () => {
            try {
                if (!currentVenue(this.app, this.theater)) throw Error(THEATER_CHANGED);
                if (!film) throw Error('This film changed. Choose it again.');
                film.check();
                if (film.scope) {
                    const alive = ProductionEdits.sessionGuard(this.app);
                    const {openMovieFolderLogSheet} = await import('./movie-folder-log-sheet');
                    film.check();
                    if (!currentVenue(this.app, this.theater)) throw Error(THEATER_CHANGED);
                    const {openTheater} = this.deps;
                    await openMovieFolderLogSheet(this.app, file, film.scope, alive, () => current(film), this.theater.file,
                        openTheater && ((...args) => openTheater(file, ...args)));
                    return;
                }
                await this.deps.logWatch(file, this.theater.path, draft => {
                    if (!currentVenue(this.app, this.theater)) {new Notice(THEATER_CHANGED); return;}
                    if (!current(film)) {
                        new Notice('This film changed. Reopen the film picker.');
                        return;
                    }
                    returnedToPicker = true;
                    this.flow.remember(path, draft);
                    new FilmPicker(this.app, this.deps, this.theater, this.returnFocus, this.flow, this.inventory).open();
                }, this.flow.draft(path));
            } catch (error) {new Notice(filmFeedback(error));}
            finally {if (!returnedToPicker) this.restoreFocus();}
        };
        void run();
    }
    private restoreFocus(): void {
        if (this.returnFocus.isConnected) {this.returnFocus.focus(); return;}
        const view = this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view as MarkdownView).find(view => view.file?.path === this.theater.path);
        const action = [...view?.containerEl.querySelectorAll<HTMLElement>('.library-theater-log') ?? []].find(node => node.getBoundingClientRect().width > 0);
        action?.focus();
    }
    onClose(): void {this.flow.query = this.inputEl.value; super.onClose(); this.restoreFocus();}
}
export async function mountTheaterHeader(root: HTMLElement, file: TFile, _scope: Component, deps: TheaterDeps): Promise<void> {
    if (!currentVenue(deps.app, {file, path: file.path})) return;
    const {app} = deps, fm = app.metadataCache.getFileCache(file)?.frontmatter ?? {}, images = createImages(app);
    root.empty(); root.addClass('library-header', 'library-ui', 'library-theater'); const header = root;
    const crumbs = header.createDiv({cls: 'library-header-crumbs'});
    crumbs.createSpan({text: 'Theaters'});
    const banner = images.display(fm.banner, 'banner', file.path);
    if (banner) header.createDiv({cls: 'library-header-banner'}).createEl('img', {attr: {src: banner, alt: '', decoding: 'async'}});
    const identity = header.createDiv({cls: 'library-theater-identity'}), text = identity.createDiv({cls: 'library-header-text'});
    text.createEl('h1', {cls: 'library-header-title', text: file.basename});
    mountCustomize(app,identity,'theater-header');
    const facts = text.createDiv({cls: 'library-header-facts', text: scalar(fm.City)});
    const action = identity.createEl('button', {cls: 'mod-cta library-header-primary library-theater-log', text: 'Log a watch here'});
    const venue = {file, path: file.path};
    action.addEventListener('click', () => {
        if (!currentVenue(app, venue)) {new Notice(THEATER_CHANGED); return;}
        new FilmPicker(app, deps, venue, action).open();
    });
    const shelf = header.createDiv({cls: 'library-theater-shelf'}); shelf.createEl('h2', {text: 'Seen here'});
    const status = shelf.createDiv({cls: 'library-theater-status', text: 'Loading watches…'}); status.setAttribute('role', 'status');
    const address = scalar(fm.Address);
    if (address && widgetEnabled(app, 'library', 'theater-header.address')) {
        const location = header.createDiv({cls: 'library-theater-location'}); location.createDiv({text: address});
        location.createEl('a', {text: 'Open in maps', href: `https://maps.apple.com/?q=${encodeURIComponent(address)}`, cls: 'external-link', attr: {rel: 'noopener', target: '_blank'}});
    }
    let films;
    try {
        const inventory = movieFiles(deps);
        films = await projection(deps, file.path, inventory.films);
        if (inventory.scope) checkCurrentMovieScope(app.vault, inventory.scope);
    } catch {status.setText('Watches could not be read'); return;}
    const visits = films.reduce((n, f) => n + f.visits, 0);
    facts.setText([scalar(fm.City), `${visits} ${visits === 1 ? 'visit' : 'visits'}`, `${films.length} ${films.length === 1 ? 'film' : 'films'}`].filter(Boolean).join(' · '));
    status.remove();
    if (!films.length) shelf.createDiv({cls: 'library-theater-status', text: 'No watches logged here'});
    else {
        mountCustomize(app,shelf,'theater-visits');
        const showDate = widgetEnabled(app, 'library', 'theater-visits.date');
        const grid = shelf.createDiv({cls: 'library-poster-row library-theater-posters'});
        for (const film of films) {
            const movie = app.vault.getFileByPath(film.path); if (!movie) continue;
            const mf = app.metadataCache.getFileCache(movie)?.frontmatter ?? {}, link = grid.createEl('a', {cls: 'library-poster', attr: {href: film.path}});
            link.addEventListener('click', event => {event.preventDefault(); void app.workspace.openLinkText(film.path, file.path);});
            const cover = link.createDiv({cls: 'library-poster-cover'}), art = images.display(mf.display_cover ?? mf.Cover ?? mf.cover ?? mf.poster_url, 'cover', film.path);
            if (art) cover.createEl('img', {attr: {src: art, alt: '', loading: 'lazy', decoding: 'async'}});
            else {cover.addClass('is-typographic'); cover.createSpan({cls: 'library-poster-typo', text: film.title});}
            paintPosterSignals(cover, collectionPosterSignals(app, mf, 'movie'));
            const block = link.createDiv({cls: 'library-poster-text'});
            block.createDiv({cls: 'library-poster-title', text: film.title});
            if (showDate) block.createDiv({cls: 'library-poster-meta'}).createSpan({cls: 'library-poster-fact', text: displayDate(film.latest)});
        }
    }
    // The note's existing map and human-authored body follow unchanged in both modes.
}
