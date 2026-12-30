import {mountCustomize} from './widget-actions';
import {RECENT_KEY, recentPaths} from './recent-titles';
import {MobileSuggestModal} from './mobile-sheet';
// Library Search shares editor link rows for movies, TV, books and games.
import {Keymap, Notice, Platform, type App} from 'obsidian';
import type {LibraryEditorSuggest, LibraryEditorSuggestion} from './editor-suggest';

// The expansion count is bounded by the search limit and may still be growing.
type SearchItem = LibraryEditorSuggestion | {kind: 'all'; total: number};
const SHOWN = 20, CEILING = 500;
const MOVIE_FOLDER_UNAVAILABLE = 'The Movies folder is unavailable. Check Media folders in Settings → Library.';
const movieQuery = (query: string): boolean => /^\s*kind:movie(?:\s|$)/iu.test(query);

export function searchEmptyText(query: string, search: Pick<LibraryEditorSuggest, 'movieFolderUnavailable' | 'searchPending'>): string {
    return movieQuery(query) && search.movieFolderUnavailable ? MOVIE_FOLDER_UNAVAILABLE
        : search.searchPending?.(query) ? 'Indexing your library…' : query.trim() ? 'No matching titles.' : '';
}

export class LibrarySearchModal extends MobileSuggestModal<SearchItem> {
    protected expanded = '';
    private idleLast: SearchItem | undefined;
    private request = 0;
    private stopLibraryScope?: () => void;
    private stopControls?:()=>void;
    constructor(app: App, protected readonly search: LibraryEditorSuggest, private readonly initial = '') {
        super(app);
        this.limit = CEILING + 1;
        const handheld = Platform.isMobile || this.modalEl.ownerDocument.body.classList.contains('is-mobile');
        this.setPlaceholder(handheld ? 'Search your library' : 'Search your library, or try kind:movie director:"martin scorsese"');
        this.setInstructions([{command: '↑↓', purpose: 'move'}, {command: '↵', purpose: 'open'}, {command: '⌘↵', purpose: 'open in new tab'}, {command: 'esc', purpose: 'close'}]);
        this.modalEl.addClass('library-search', 'library-ui');
        this.emptyStateText = 'No matching titles.';
        this.scope.register(['Mod'], 'Enter', evt => {this.selectActiveSuggestion(evt); return false;});
    }
    onOpen(): void {
        void super.onOpen();
        if(this.constructor===LibrarySearchModal && this.inputEl.parentElement) this.stopControls=mountCustomize(this.app,this.inputEl.parentElement,'search-results');
        this.search.prime();
        this.stopLibraryScope = this.search.watchLibraryScope(movieChanged => {
            if (!this.modalEl.isConnected) return;
            if (movieChanged && this.search.movieFolderUnavailable && !movieQuery(this.inputEl.value)) new Notice(MOVIE_FOLDER_UNAVAILABLE);
            this.inputEl.dispatchEvent(new Event('input'));
        }, () => this.inputEl.value);
        if (this.initial) {this.inputEl.value = this.initial; this.inputEl.dispatchEvent(new Event('input'));}
    }
    onClose(): void {
        this.stopControls?.();
        this.stopLibraryScope?.();
        this.stopLibraryScope = undefined;
        this.request++;
        super.onClose();
    }
    getSuggestions(query: string): SearchItem[] | Promise<SearchItem[]> {
        const request = ++this.request;
        this.idleLast = undefined;
        if (!query.trim()) {
            this.emptyStateText = searchEmptyText(query, this.search);
            const pending = this.search.idle(recentPaths(this.app.loadLocalStorage(RECENT_KEY)), this.app.workspace.getActiveFile()?.path ?? null).then(({items, recentCount}) => {
                if (request !== this.request || this.inputEl.value.trim()) return [];
                if (recentCount && items.length > recentCount) this.idleLast = items[recentCount - 1];
                return items;
            });
            // SuggestModal applies every resolved promise, including an obsolete []. Replay the
            // latest input after that continuation, in the same microtask checkpoint before paint.
            void pending.then(() => {
                if (request !== this.request || this.inputEl.value.trim()) queueMicrotask(() => {
                    if (this.modalEl.isConnected) this.inputEl.dispatchEvent(new Event('input'));
                });
            });
            return pending;
        }
        const all = this.search.searchAll(query, CEILING, undefined, this.expanded === query ? CEILING : SHOWN);
        this.emptyStateText = searchEmptyText(query, this.search);
        return all.length <= SHOWN || this.expanded === query ? all : [...all.slice(0, SHOWN), {kind: 'all', total: all.length}];
    }
    renderSuggestion(value: SearchItem, el: HTMLElement): void {
        if (value.kind !== 'all') {this.search.renderSuggestion(value, el, this.constructor===LibrarySearchModal?'search':'picker'); if (value === this.idleLast) el.addClass('library-search-idle-last'); return;}
        el.addClass('library-editor-suggest-row', 'library-search-all');
        const text = value.total >= CEILING ? `Show the first ${CEILING} results`
            : this.search.searchPending?.(this.inputEl.value) ? `Show ${value.total} results so far`
            : `Show all ${value.total} results`;
        el.createSpan({text});
    }
    selectSuggestion(value: SearchItem, evt: MouseEvent | KeyboardEvent): void {
        if (value.kind !== 'all') {
            if (value.kind === 'link' && !this.search.canChooseSearchResult(value)) {
                this.inputEl.dispatchEvent(new Event('input'));
                return;
            }
            super.selectSuggestion(value, evt);
            return;
        }
        this.expanded = this.inputEl.value;
        this.inputEl.dispatchEvent(new Event('input'));
    }
    onChooseSuggestion(value: SearchItem, evt: MouseEvent | KeyboardEvent): void {
        if (value.kind !== 'link' || !this.search.canChooseSearchResult(value)) return;
        void this.app.workspace.getLeaf(Keymap.isModEvent(evt)).openFile(value.row.file);
    }
}
