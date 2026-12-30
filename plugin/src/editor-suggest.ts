import {mountCustomize} from './widget-actions';
import {widgetEnabled} from './widget-settings';
import {displayGrade} from './display-format';
import {eligibleStatusMedium,statusText} from './movie-status-display';
import {EditorSuggest, Platform, setIcon, type App, type Editor, type EditorPosition, type EditorSuggestContext, type EditorSuggestTriggerInfo, type TFile} from 'obsidian';
import type {LibraryIndex, MediaRow} from './library-index';
import {editorMedia, statusTone} from './editor-media';
import {fold, parse, parseTyped, run, suggest, type FacetValue, type Schema, type Suggestion} from './lens';
import {validGrade, indexMediaStatuses, schema as librarySchema, names, movieLibrarySchema, tvLibrarySchema, bookLibrarySchema, gameLibrarySchema, type LibrarySchemaRow, type Medium} from './media-lens-schemas';
import {loadChunk} from './module-loader';
import {editorComposing} from './host-seams';
import {searchCredits, type SearchCredit} from './search-credits';
import {isTrackingPath} from './tracking-fence';

export interface IndexedSuggestionRow {medium: Medium; row: MediaRow;}
export interface LibraryEditorSuggestOptions {
    images?: {display(raw: unknown, role: 'cover', from: string): string};
    isMobile?: () => boolean;
    /** Already-cached preview metadata supplied by the host; never reads note bodies. */
    previewRows?: () => IndexedSuggestionRow[];
    isComposing?: (editor: Editor) => boolean;
}
export type SuggestionIndex = Pick<LibraryIndex, 'rows' | 'on'> & Partial<Pick<LibraryIndex,
    'ensureSearchCredits' | 'isSearchCreditsPending' | 'searchCreditsRevision' | 'isMediaPending' | 'ready' | 'scopedFolderPath' | 'mediaScopeRevision' | 'isScopedMember' | 'scopedMovieFolderPath' | 'movieScopeRevision' | 'isScopedMovieMember'>> & {readonly isReady?: boolean};
type SearchMatch = IndexedSuggestionRow & {credit?: SearchCredit};
type LinkSuggestion = SearchMatch & {kind: 'link'; parentFolder?: string; distinction?: string; showYear?: boolean};
const CREDIT_LABEL: Record<SearchCredit['role'], string> = {
    Director: 'Directed by', Writer: 'Writing credit ·', Starring: 'Cast ·', 'Created By': 'Created by', Author: 'By', Developer: 'Developed by',
};
export type LibraryEditorSuggestion = LinkSuggestion | {kind: 'lens'; suggestion: Suggestion; json: boolean};
export interface LibrarySuggestTrigger extends EditorSuggestTriggerInfo {kind: 'link' | 'lens'; medium?: Medium; json?: boolean;}
const KIND_FILTER = /^\s*kind:((?:movie|tv|book|game)(?:,(?:movie|tv|book|game))*)(?![\w,])\s*/iu;
const MEDIA: Medium[] = ['movie', 'tv', 'book', 'game'];
const MEDIA_FOLDERS = ['Library/Movies', 'Library/TV', 'Library/Books', 'Library/Video Games'];
const PREVIEW_FOLDERS = ['Projects/Library System/Media Pages', 'Projects/Library System/Plugin Proof'];
const within = (path: string, folder: string): boolean => path === folder || path.startsWith(folder + '/');
const LABELS: Record<Medium, string> = {movie: 'Movie', tv: 'TV', book: 'Book', game: 'Game'};
const ICONS: Record<Medium, string> = {movie: 'film', tv: 'tv', book: 'book', game: 'gamepad-2'};
const SCHEMAS: Record<Medium, Schema<LibrarySchemaRow>> = {movie: movieLibrarySchema(), tv: tvLibrarySchema(), book: bookLibrarySchema(), game: gameLibrarySchema()};

interface Fence {line: number; mark: string; count: number; language: string;}
function fenceAt(lines: string[], line: number): Fence | null {
    let active: Fence | null = null;
    for (let i = 0; i < line; i++) {
        const match = lines[i].replace(/^(?: {0,3}> ?)+/u, '').match(/^ {0,3}(`{3,}|~{3,})(.*)$/u);
        if (!match) continue;
        if (!active) active = {line: i, mark: match[1][0], count: match[1].length, language: match[2].trim()};
        else if (match[1][0] === active.mark && match[1].length >= active.count && !match[2].trim()) active = null;
    }
    return active;
}
function inlineCode(prefix: string): boolean {
    let delimiter = 0;
    for (const match of prefix.matchAll(/\\.|`+/gu)) {
        if (match[0][0] !== '`') continue;
        if (!delimiter) delimiter = match[0].length;
        else if (delimiter === match[0].length) delimiter = 0;
    }
    return delimiter > 0;
}
function insideLink(prefix: string): boolean {
    const stack: string[] = [];
    for (let i = 0; i < prefix.length; i++) {
        if (prefix[i] === '\\') {i++; continue;}
        if (prefix[i] === '[') stack.push('[');
        else if (prefix[i] === ']') {stack.pop(); if (prefix[i + 1] === '(') stack.push('(');}
        else if (prefix[i] === ')' && stack.at(-1) === '(') stack.pop();
        else if (prefix[i] === '<') stack.push('<');
        else if (prefix[i] === '>' && stack.at(-1) === '<') stack.pop();
    }
    return stack.length > 0;
}

function prosePrefix(lines: string[], cursor: EditorPosition, before: string): string {
    // Inline code/links can cross lines in one paragraph, but fenced code and
    // earlier paragraphs must not leave a stale inline delimiter behind.
    let active: {mark: string; count: number} | null = null;
    const prose: string[] = [];
    for (let i = 0; i < cursor.line; i++) {
        const line = lines[i].replace(/^(?: {0,3}> ?)+/u, '');
        const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/u);
        if (match && !active) {active = {mark: match[1][0], count: match[1].length}; prose.length = 0; continue;}
        if (active) {if (match && match[1][0] === active.mark && match[1].length >= active.count && !match[2].trim()) active = null; continue;}
        if (!line.trim()) prose.length = 0; else prose.push(line);
    }
    return [...prose, before].join('\n');
}

function linkCandidate(prefix: string) {
    const match = prefix.match(/@([\p{L}\p{N}][\p{L}\p{N}\s'’-]*)$/u);
    if (!match || [...match[1].trim()].length < 2) return null;
    const at = prefix.length - match[0].length, before = prefix.slice(0, at);
    if (at && /[\p{L}\p{N}_@/\\+%=-]/u.test(prefix[at - 1]) || /\\$/u.test(before)) return null;
    const word = before.match(/\S+$/u)?.[0] ?? '';
    if (/\w+:|www\.|[\p{L}\p{N}][.+-]$/iu.test(word)) return null;
    return {at, before, query: match[1].trim()};
}

function linkInContext(lines: string[], cursor: EditorPosition, candidate: ReturnType<typeof linkCandidate>): LibrarySuggestTrigger | null {
    if (!candidate) return null;
    const {at, before, query} = candidate;
    const line = lines[cursor.line];
    if (/^(?: {4}|\t)/u.test(line) || fenceAt(lines, cursor.line)) return null;
    const prose = prosePrefix(lines, cursor, before);
    if (inlineCode(prose) || insideLink(prose)) return null;
    return {kind: 'link', start: {line: cursor.line, ch: at}, end: cursor, query};
}

/** Pure trigger policy, independent of the native suggestion container. */
export function linkingTrigger(lines: string[], cursor: EditorPosition, composing = false): LibrarySuggestTrigger | null {
    if (composing) return null;
    const line = lines[cursor.line] ?? '', prefix = line.slice(0, cursor.ch);
    return linkInContext(lines, cursor, linkCandidate(prefix));
}

function fragmentStart(value: string): number {
    let start = 0, quoted = false;
    for (let i = 0; i < value.length; i++) {
        if (value[i] === '\\') {i++; continue;}
        if (value[i] === '"') quoted = !quoted;
        else if (/\s/u.test(value[i]) && !quoted) start = i + 1;
    }
    return start;
}
function decodeJsonFragment(raw: string): {text: string; offsets: number[]} | null {
    let text = ''; const offsets: number[] = [];
    for (let i = 0; i < raw.length; i++) {
        offsets.push(i);
        if (raw[i] === '"') return null; // Cursor is past the JSON string's end.
        if (raw[i] !== '\\') {text += raw[i]; continue;}
        const escape = raw.slice(i, i + 2);
        if (escape.length !== 2) return null;
        if (raw[i + 1] === 'u') {
            const unit = raw.slice(i, i + 6); if (!/^\\u[\da-f]{4}$/iu.test(unit)) return null;
            text += String.fromCharCode(parseInt(unit.slice(2), 16)); i += 5;
        } else {
            try {text += JSON.parse('"' + escape + '"') as string;} catch {return null;}
            i++;
        }
    }
    offsets.push(raw.length); return {text, offsets};
}

/** Only lens query strings inside a library fence receive token completions. */
export function lensTrigger(lines: string[], cursor: EditorPosition, composing = false): LibrarySuggestTrigger | null {
    if (composing) return null;
    const fence = fenceAt(lines, cursor.line);
    if (!fence || fence.language !== 'library') return null;
    let end = cursor.line + 1;
    while (end < lines.length && !new RegExp('^ {0,3}' + (fence.mark === '`' ? '`' : '~') + '{' + fence.count + ',}\\s*$','u').test(lines[end])) end++;
    const block = lines.slice(fence.line + 1, end).join('\n');
    if (!/\bview\s+media-(?:library-)?lens\b/u.test(block) && !/^\s*type:\s*lens\s*$/mu.test(block)) return null;
    const medium = block.match(/"medium"\s*:\s*"(movie|tv|book|game)"/u)?.[1] ?? block.match(/^\s*medium:\s*(movie|tv|book|game)\s*$/mu)?.[1];
    if (!medium) return null;
    const prefix = (lines[cursor.line] ?? '').slice(0, cursor.ch);
    const json = /"lens"\s*:\s*"/u.exec(prefix);
    const plain = /^\s*lens:\s*/u.exec(prefix);
    const contentAt = json ? json.index + json[0].length : plain ? plain[0].length : -1;
    if (contentAt < 0) return null;
    const raw = prefix.slice(contentAt), decoded = json ? decodeJsonFragment(raw) : {text: raw, offsets: Array.from({length: raw.length + 1}, (_, i) => i)};
    if (!decoded) return null;
    const start = fragmentStart(decoded.text), fragment = decoded.text.slice(start);
    if (!fragment || !/^-?(?:[\p{L}\p{N}_-]+(?::.*)?)$/u.test(fragment)) return null;
    return {kind: 'lens', medium: medium as Medium, json: Boolean(json), start: {line: cursor.line, ch: contentAt + decoded.offsets[start]}, end: cursor, query: fragment};
}

interface SearchRow {entry: IndexedSuggestionRow; title: string; words: string[]; credits: {credit: SearchCredit; words: string[]}[]; displayTitle: string; touched: number; key: string;}

// Initials can refine a name, but never create single-character postings.
function creditPrefix(word: string): string | undefined {
    return /^../u.exec(word)?.[0];
}
function prepareSearch(rows: IndexedSuggestionRow[]): SearchRow[] {
    return rows.map(entry => {
        const {row} = entry, title = fold(row.title);
        const credits = searchCredits(entry.medium, row).map(credit => ({credit, words: fold(credit.name).match(/[\p{L}\p{N}]+/gu) ?? []}));
        return {entry, title, displayTitle: row.title, words: title.match(/[\p{L}\p{N}]+/gu) ?? [], credits, touched: row.file.stat.mtime ?? 0, key: row.file.path};
    });
}
export function rankLibraryRows(rows: IndexedSuggestionRow[], query: string, limit = 8): IndexedSuggestionRow[] {
    return rankSearch(prepareSearch(rows), query, limit);
}
/** Exact, prefix, then word matches; metadata mtime, title and path break ties. */
function rankSearch(rows: SearchRow[], query: string, limit = 8): IndexedSuggestionRow[] {
    const needle = fold(query), terms = needle.match(/[\p{L}\p{N}]+/gu) ?? [];
    if (!needle || !terms.length) return [];
    const matches: {row: SearchRow; rank: number}[] = [], cap = Math.min(8, Math.max(0, limit));
    const compare = (a: typeof matches[number], b: typeof matches[number]) => a.rank - b.rank || b.row.touched - a.row.touched || a.row.displayTitle.localeCompare(b.row.displayTitle) || a.row.key.localeCompare(b.row.key);
    for (const row of rows) {
        const rank = row.title === needle ? 0 : row.title.startsWith(needle) ? 1 : terms.every(term => row.words.some(word => word.startsWith(term))) ? 2 : -1;
        if (rank < 0 || !cap) continue;
        const match = {row, rank}; let at = matches.findIndex(prior => compare(match, prior) < 0);
        if (at < 0) at = matches.length;
        if (at < cap) {matches.splice(at, 0, match); if (matches.length > cap) matches.pop();}
    }
    return matches.map(match => match.row.entry);
}
interface SearchIndex {
    exact: Map<string, SearchRow[]>;
    titlePrefixes: Map<string, SearchRow[]>;
    wordPrefixes: Map<string, SearchRow[]>;
    peoplePrefixes: Map<string, SearchRow[]>;
}
function prepareSearchIndex(rows: SearchRow[]): SearchIndex {
    const index: SearchIndex = {exact: new Map(), titlePrefixes: new Map(), wordPrefixes: new Map(), peoplePrefixes: new Map()};
    const add = (map: Map<string, SearchRow[]>, key: string, row: SearchRow) => {
        const list = map.get(key); if (list) list.push(row); else map.set(key, [row]);
    };
    // Postings are already in tie order, so each tier can stop at eight matches.
    const ordered = [...rows].sort((a, b) => b.touched - a.touched || a.displayTitle.localeCompare(b.displayTitle) || a.key.localeCompare(b.key));
    for (const row of ordered) {
        add(index.exact, row.title, row);
        for (const length of [1, 2]) if (row.title.length >= length) add(index.titlePrefixes, row.title.slice(0, length), row);
        for (const prefix of new Set(row.words.flatMap(word => word.length > 1 ? [word.slice(0, 1), word.slice(0, 2)] : [word]))) add(index.wordPrefixes, prefix, row);
        const prefixes = new Set(row.credits.flatMap(({words}) => words.map(creditPrefix)));
        for (const prefix of prefixes) if (prefix) add(index.peoplePrefixes, prefix, row);
    }
    return index;
}
function rankIndexedSearch(index: SearchIndex, query: string, limit = 8,
    eligible: (entry: IndexedSuggestionRow) => boolean = entry => !isTrackingPath(entry.row.file.path)): SearchMatch[] {
    const needle = fold(query), terms = needle.match(/[\p{L}\p{N}]+/gu) ?? [];
    if (!needle || !terms.length) return [];
    const matches: SearchMatch[] = [], seen = new Set<SearchRow>();
    const take = (rows: SearchRow[], accept: (row: SearchRow) => boolean) => {
        for (const row of rows) {
            if (matches.length >= limit) break;
            if (seen.has(row) || !eligible(row.entry) || !accept(row)) continue;
            matches.push(row.entry);
            seen.add(row);
        }
    };
    take(index.exact.get(needle) ?? [], () => true);
    if (matches.length < limit) take(index.titlePrefixes.get(needle.slice(0, 2)) ?? [], row => row.title.startsWith(needle));
    if (matches.length < limit) {
        const postings = terms.map(term => index.wordPrefixes.get(term.slice(0, 2)) ?? []);
        const shortest = postings.reduce((a, b) => a.length <= b.length ? a : b);
        take(shortest, row => terms.every(term => row.words.some(word => word.startsWith(term))));
    }
    if (matches.length >= limit) return matches;
    const prefixes = terms.map(creditPrefix).filter((prefix): prefix is string => !!prefix);
    if (!prefixes.length) return matches;
    const shortest = prefixes.map(prefix => index.peoplePrefixes.get(prefix) ?? []).reduce((a, b) => a.length <= b.length ? a : b);
    const wholeWord = terms.length === 1 && terms[0] === prefixes[0];
    // Postings are unique per row. Verify every term against the same displayed name.
    for (const row of shortest) {
        if (seen.has(row) || !eligible(row.entry)) continue;
        const hit = row.credits.find(({words}) => terms.every(term => words.some(word => wholeWord ? word === term : word.startsWith(term))));
        if (!hit) continue;
        matches.push({...row.entry, credit: {...hit.credit}});
        if (matches.length >= limit) break;
    }
    return matches;
}
function linkSuggestions(matches: SearchMatch[]): LinkSuggestion[] {
    const identity = ({row}: IndexedSuggestionRow) => JSON.stringify([fold(row.title), typeof row.year === 'string' || typeof row.year === 'number' ? String(row.year).trim() : '']);
    const counts = new Map<string, number>();
    for (const entry of matches) counts.set(identity(entry), (counts.get(identity(entry)) ?? 0) + 1);
    return matches.map(entry => ({kind: 'link', ...entry, ...(counts.get(identity(entry))! > 1 ? {parentFolder: entry.row.file.path.split('/').at(-2)} : {})}));
}
// Work only from the eligible, visible suggestions. Never consult the rest
// of the catalog to disambiguate a title or reveal an excluded edition.
function distinguish<T extends LibraryEditorSuggestion>(items: T[], visible = items.length): T[] {
    const groups = new Map<string, LinkSuggestion[]>();
    for (const item of items.slice(0, visible)) {
        if (item.kind !== 'link') continue;
        const key = item.medium + ':' + fold(item.row.title);
        const group = groups.get(key);
        if (group) group.push(item); else groups.set(key, [item]);
    }
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        const years = new Map<string, LinkSuggestion[]>();
        for (const item of group) {
            const year = item.row.year;
            const key = typeof year === 'number' || typeof year === 'string' ? String(year).trim() : '';
            const same = years.get(key);
            if (same) same.push(item); else years.set(key, [item]);
        }
        for (const same of years.values()) {
            if (years.size > 1) for (const item of same) item.showYear = true;
            if (same.length < 2) continue;
            const paths = same.map(({row}) => row.file.path.replace(/\.md$/u, '').split('/'));
            let labels = paths.map(parts => parts.at(-2) ?? '');
            // Same folder or repeated folder name. Prefer just the filename,
            // then use as few trailing path components as make the set unique.
            for (let depth = 1; new Set(labels).size !== same.length && paths.some(parts => parts.length >= depth); depth++) {
                labels = paths.map(parts => parts.slice(-depth).join('/'));
            }
            same.forEach((item, i) => { item.distinction = labels[i]; });
        }
    }
    return items;
}
export function libraryLink(row: MediaRow): string | null {
    const {path} = row.file;
    // File targets cannot contain subpaths. A literal hash in the displayed title is fine.
    if (isTrackingPath(path) || !path.endsWith('.md') || path.split('/').some(part => !part || part === '.' || part === '..' || part !== part.trim())
        || /[#^]|%[a-f\d]{2}/iu.test(path) || !row.title.trim()
        || [path, row.title].some(value => /[|\\\p{Cc}\p{Cs}\u2028\u2029]|\[\[|\]\]/u.test(value))) return null;
    return `[[${path}|${row.title}]]`;
}
export function lensSuggestions(medium: Medium, fragment: string, rows: MediaRow[]): Suggestion[] {
    return suggest(fragment, SCHEMAS[medium], lensFacets(medium, rows));
}
function lensFacets(medium: Medium, rows: MediaRow[]): Record<string, FacetValue[]> {
    const facets: Record<string, FacetValue[]> = {};
    for (const field of Object.values(SCHEMAS[medium].fields)) {
        if (!field.facet) continue;
        const counts = new Map<string, {value: string | boolean; count: number}>();
        for (const row of rows) {
            const value = field.get(row);
            for (const item of new Set(Array.isArray(value) ? value : [value])) {
                if (typeof item !== 'string' && typeof item !== 'boolean' || item === '') continue;
                const key = fold(item), prior = counts.get(key);
                if (prior) prior.count++; else counts.set(key, {value: item, count: 1});
            }
        }
        facets[field.key] = [...counts.values()].sort((a, b) => String(a.value).localeCompare(String(b.value)));
    }
    return facets;
}

export class LibraryEditorSuggest extends EditorSuggest<LibraryEditorSuggestion> {
    private rows: IndexedSuggestionRow[] | null = null;
    private searchIndex: SearchIndex | null = null;
    // Snapshot strings survive deletion and live TFile.path changes on rename.
    private cachedMediaPaths = new Set<string>();
    private indexedFiles = new Set<TFile>();
    private catalogRows = new WeakSet<MediaRow>();
    private folderPaths: Array<string | null | undefined> = [];
    private scopeRevision: number | undefined;
    private creditsRevision: number | undefined;
    private facets = new Map<Medium, Record<string, FacetValue[]>>();
    private readonly off: () => void;
    private disposed = false;
    private composing = false;
    private libraryTrigger: LibrarySuggestTrigger | null = null;
    private empty = false;
    private releaseControls?:()=>void;
    private emptyObserver: MutationObserver | null = null;
    private emptyTimer: number | undefined;
    private readonly document: Document;
    private readonly compositionStart = () => {this.composing = true; this.close();};
    private readonly compositionEnd = () => {this.composing = false;};

    constructor(app: App, private readonly index: SuggestionIndex, private readonly options: LibraryEditorSuggestOptions = {}) {
        super(app); this.limit = 8;
        this.document = app.workspace.containerEl.ownerDocument;
        this.off = index.on('changed', paths => {
            if (!paths.some(path => this.mediaChanged(path))) return;
            this.rows = null; this.searchIndex = null; this.facets.clear();
        });
        this.document.addEventListener('compositionstart', this.compositionStart, true);
        this.document.addEventListener('compositionend', this.compositionEnd, true);
        this.updateInstructions();
    }
    private mediaChanged(path: string): boolean {
        if (isTrackingPath(path)) return false;
        if (this.cachedMediaPaths.has(path) || MEDIA_FOLDERS.some(folder => within(path, folder) || within(folder, path))) return true;
        if (this.folderScopePaths().some(root => root && (within(path, root) || within(root, path)))) return true;
        if (this.index.scopedFolderPath || !this.options.previewRows || !PREVIEW_FOLDERS.some(folder => within(path, folder))) return false;
        // New previews need only the changed file's metadata. An editor, journal,
        // or benchmark in the same folder must not invalidate the media cache.
        const file = this.app.vault.getFileByPath(path);
        return file !== null && !isTrackingPath(file.path) && editorMedia(this.app, file) !== null;
    }
    private mobile(): boolean {return this.options.isMobile?.() ?? Platform.isMobile;}
    private updateInstructions(): void {
        this.setInstructions(this.mobile() || this.empty ? [] : [{command: '↑↓', purpose: 'move'}, {command: '↵', purpose: this.libraryTrigger?.kind === 'lens' ? 'insert' : 'link'}, {command: 'esc', purpose: 'close'}]);
    }
    onTrigger(cursor: EditorPosition, editor: Editor, _file: TFile | null): EditorSuggestTriggerInfo | null {
        this.libraryTrigger = null;
        if (this.disposed || this.composing || this.options.isComposing?.(editor)) return null;
        // CodeMirror composition state is feature-detected for detached editor windows.
        if (editorComposing(editor)) return null;
        const line = editor.getLine(cursor.line), prefix = line.slice(0, cursor.ch);
        const candidate = linkCandidate(prefix);
        if (!candidate && !/lens\s*[":]/u.test(prefix)) return null;
        const lines = Array.from({length: editor.lineCount()}, (_, i) => i === cursor.line ? line : editor.getLine(i));
        this.libraryTrigger = lensTrigger(lines, cursor) ?? linkInContext(lines, cursor, candidate);
        if (this.libraryTrigger) this.updateInstructions();
        return this.libraryTrigger;
    }
    private inLibrary({medium, row}: IndexedSuggestionRow): boolean {
        if (!this.indexedFiles.has(row.file) || isTrackingPath(row.file.path)) return false;
        if (this.folderPath(medium) !== undefined) return true;
        return row.file.path.startsWith('Library/');
    }
    private folderPath(medium: Medium): string | null | undefined {
        if (this.index.scopedFolderPath) return this.index.scopedFolderPath(medium);
        return medium === 'movie' ? this.index.scopedMovieFolderPath : undefined;
    }
    private folderScopePaths() {return MEDIA.map(medium => this.folderPath(medium));}
    private currentScopeRevision() {return this.index.mediaScopeRevision ?? this.index.movieScopeRevision;}
    private cachedRows(): IndexedSuggestionRow[] {
        const paths = this.folderScopePaths(), revision = this.currentScopeRevision();
        const sameScope = revision === this.scopeRevision && paths.every((path, index) => path === this.folderPaths[index]);
        if (this.rows && sameScope && this.creditsRevision === this.index.searchCreditsRevision) return this.rows;
        if (!sameScope) this.facets.clear();
        if (this.index.isReady === false) return [];
        const rows = MEDIA.flatMap((medium, i) => paths[i] === null ? [] : this.index.rows(medium).filter(row =>
            !isTrackingPath(row.file.path) && !Object.hasOwn(row.frontmatter, 'jack_preview_of')
            && (paths[i] === undefined || !this.index.isScopedMember || this.index.isScopedMember(medium, row.file))
        ).map(row => ({medium, row})));
        this.folderPaths = paths;
        this.scopeRevision = revision;
        this.creditsRevision = this.index.searchCreditsRevision;
        this.indexedFiles = new Set(rows.map(entry => entry.row.file));
        for (const {row} of rows) this.catalogRows.add(row);
        const byPath = new Map(rows.map(entry => [entry.row.file.path, entry]));
        const supplemental = this.index.scopedFolderPath ? [] : this.options.previewRows?.() ?? [];
        for (const entry of supplemental) {
            const path = entry.row.file.path;
            if (!isTrackingPath(path) && !byPath.has(path)) byPath.set(path, entry);
        }
        this.rows = [...byPath.values()];
        this.searchIndex = prepareSearchIndex(prepareSearch(this.rows));
        this.cachedMediaPaths.clear();
        for (const {row} of this.rows) {
            let path = row.file.path;
            while (path) {this.cachedMediaPaths.add(path); const slash = path.lastIndexOf('/'); if (slash < 0) break; path = path.slice(0, slash);}
        }
        return this.rows;
    }
    async idle(recents: readonly string[], activePath: string | null): Promise<ReturnType<typeof import('./search-idle').idleSuggestions>> {
        try {
            const chunk = await loadChunk<typeof import('./chunks/search-idle')>('search-idle');
            if (this.disposed) return {items: [], recentCount: 0};
            const result = chunk.idleSuggestions(this.cachedRows(), recents, activePath, entry => this.inLibrary(entry));
            if (!widgetEnabled(this.app,'library','search-results.year')) distinguish(result.items);
            return result;
        } catch {return {items: [], recentCount: 0};}
    }
    get movieFolderUnavailable(): boolean {return this.folderPath('movie') === null;}
    private creditMedia(query: string, scope?: Medium): Medium[] {
        const kind = KIND_FILTER.exec(query), kinds = kind?.[1].toLowerCase().split(',');
        return (['movie', 'tv'] as const).filter(medium => {
            if ((scope && scope !== medium) || (kinds && !kinds.includes(medium)) || this.folderPath(medium) === null) return false;
            // Lens text uses substring matching. Only plain search needs a two-character posting.
            if (kind) return !!parse(query.slice(kind[0].length), SCHEMAS[medium]).text;
            return /[\p{L}\p{N}]{2}/u.test(fold(query));
        });
    }
    searchPending(query: string, scope?: Medium): boolean {
        const kinds = KIND_FILTER.exec(query)?.[1].toLowerCase().split(',');
        return this.index.isReady === false || MEDIA.some(medium =>
            (!scope || scope === medium) && (!kinds || kinds.includes(medium)) && this.index.isMediaPending?.(medium))
            || this.creditMedia(query, scope).some(medium => this.index.isSearchCreditsPending?.(medium));
    }
    watchLibraryScope(changed: (movieChanged: boolean) => void, currentQuery?: () => string): () => void {
        let paths = this.folderScopePaths(), revision = this.currentScopeRevision(), movieRevision = this.index.movieScopeRevision;
        let creditsRevision = this.index.searchCreditsRevision;
        let pending = this.searchPending(''), watching = true;
        // Empty libraries have no changed paths to publish when the file walk finishes.
        if (this.index.isReady === false) void this.index.ready?.then(() => {
            if (watching && !this.disposed) changed(false);
        }, () => {});
        const stop = this.index.on('changed', batch => {
            const wasPending = pending;
            pending = this.searchPending('');
            // A job can both start and finish between events, including after the modal opened.
            const settled = creditsRevision !== this.index.searchCreditsRevision;
            creditsRevision = this.index.searchCreditsRevision;
            const searching = currentQuery && this.creditMedia(currentQuery()).length > 0;
            const refresh = (settled && (!currentQuery || searching))
                || ((wasPending || pending || searching) && batch.some(path => this.mediaChanged(path)));
            const nextRevision = this.currentScopeRevision(), nextPaths = this.folderScopePaths();
            if (!refresh && revision === nextRevision && paths.every((path, index) => path === nextPaths[index])) return;
            const movieChanged = movieRevision !== this.index.movieScopeRevision || paths[0] !== nextPaths[0];
            revision = nextRevision;
            movieRevision = this.index.movieScopeRevision;
            paths = nextPaths;
            changed(movieChanged);
        });
        return () => {watching = false; stop();};
    }
    canChooseSearchResult({medium, row}: LinkSuggestion): boolean {
        if (this.disposed || isTrackingPath(row.file.path)) return false;
        const path = this.folderPath(medium);
        if (path === undefined) return true;
        if (path === null) return false;
        if (this.index.isScopedMember) return this.index.isScopedMember(medium, row.file);
        if (medium === 'movie' && this.index.isScopedMovieMember) return this.index.isScopedMovieMember(row.file);
        return this.indexedFiles.has(row.file);
    }
    prime(): void {if(!this.disposed)this.cachedRows();}
    /** Free text ranks Library movies, TV, books and games. A leading kind list runs the lens for
     *  each named medium in order, e.g. `kind:tv,movie status:watching`. */
    searchAll(query: string, limit = 20, scope?: Medium, visible = limit): LinkSuggestion[] {
        const display = (hits: LinkSuggestion[]) => widgetEnabled(this.app,'library','search-results.year') ? hits : distinguish(hits, visible);
        if (this.disposed) return [];
        if (limit && this.index.isReady !== false && this.index.ensureSearchCredits) {
            for (const medium of this.creditMedia(query, scope)) this.index.ensureSearchCredits(medium);
        }
        const rows = this.cachedRows();
        const kind = KIND_FILTER.exec(query);
        if (kind) {
            const requestedKinds = kind[1].toLowerCase().split(',') as Medium[];
            const kinds = [...new Set(requestedKinds)];
            const rest = query.slice(kind[0].length);
            const results: LinkSuggestion[] = [];
            for (const medium of kinds) {
                if (limit >= 0 && results.length >= limit) break;
                if (scope && medium !== scope) continue;
                const own = rows.filter(entry => entry.medium === medium && this.inLibrary(entry));
                const definition = librarySchema(medium, this.app, indexMediaStatuses(medium,own.map(entry => entry.row)));
                const lens = parseTyped(rest, definition);
                const items = (lens.tokens.length || lens.text) ? run(own.map(entry => entry.row) as unknown as LibrarySchemaRow[], lens, definition).items as unknown as MediaRow[] : own.map(entry => entry.row);
                // Negative limits retain slice semantics both per kind and across the combined list.
                const remaining = limit < 0 ? limit : limit - results.length;
                for (const row of items.slice(0, remaining)) results.push({kind: 'link', medium, row});
            }
            return display(limit < 0 ? results.slice(0, limit) : results);
        }
        // Title search is scoped to Library notes. Only isolated, unscoped hosts can supply preview pages.
        const matches = this.searchIndex ? rankIndexedSearch(this.searchIndex, query, limit, entry =>
            (!scope || scope === entry.medium) && this.inLibrary(entry)) : [];
        return display(linkSuggestions(matches));
    }
    getSuggestions(context: EditorSuggestContext): LibraryEditorSuggestion[] {
        if (this.disposed) return [];
        const trigger = this.libraryTrigger;
        let result: LibraryEditorSuggestion[];
        if (trigger?.kind === 'lens' && trigger.medium) {
            let facets = this.facets.get(trigger.medium);
            if (!facets) {facets = lensFacets(trigger.medium, this.cachedRows().filter(entry => entry.medium === trigger.medium && !isTrackingPath(entry.row.file.path)).map(entry => entry.row)); this.facets.set(trigger.medium, facets);}
            const definition = librarySchema(trigger.medium, this.app, new Set(facets.status.map(entry => fold(entry.value))));
            const format = definition.fields.status.format;
            const shown = format ? {...facets, status: facets.status.map(entry => ({...entry, label: format(entry.value)}))} : facets;
            result = suggest(context.query, definition, shown).map(suggestion => ({kind: 'lens', suggestion, json: trigger.json ?? false}));
        } else {
            this.cachedRows();
            const matches = this.searchIndex ? rankIndexedSearch(this.searchIndex, context.query, 8, entry => libraryLink(entry.row) !== null) : [];
            result = linkSuggestions(matches);
            if (!widgetEnabled(this.app,'library','link-suggestions.year')) distinguish(result);
        }
        this.empty = !result.length; this.updateInstructions(); this.scheduleEmptyState(); return result;
    }
    /** Native EditorSuggest closes empty arrays. Keep its message container open,
     * without creating a selectable suggestion. Feature-detect this host seam. */
    showSuggestions(values:LibraryEditorSuggestion[]):void {
        this.empty = !values.length; this.updateInstructions();
        if(values.length){const show:unknown=Reflect.get(EditorSuggest.prototype,'showSuggestions');if(typeof show==='function')Reflect.apply(show,this,[values]);return;}
        const host=this as unknown as {suggestions?:{setSuggestions:(values:LibraryEditorSuggestion[])=>void;addMessage:(text:string)=>HTMLElement};updatePosition?:(force:boolean)=>void};
        if(!host.suggestions?.addMessage||!host.updatePosition){this.close();return;}
        host.suggestions.setSuggestions([]);const message=host.suggestions.addMessage('No library match');message.classList.add('library-editor-suggest-empty');message.setAttribute('role','status');host.updatePosition(true);
    }
    /** Preserve native empty-state semantics: there is no item to select. */
    private scheduleEmptyState(): void {
        const win = this.document.defaultView; if (!win) return;
        if (this.emptyTimer !== undefined) win.clearTimeout(this.emptyTimer);
        this.emptyTimer = win.setTimeout(() => {this.emptyTimer = undefined; this.watchEmptyState();}, 0);
    }
    private watchEmptyState(): void {
        if (this.disposed) return;
        // Host fields are deliberately feature-detected; only this popover is touched.
        const host = this as unknown as {containerEl?: HTMLElement; suggestEl?: HTMLElement; updatePosition?(force: boolean): void};
        const root = [host.suggestEl, host.containerEl].find(el => el?.matches('.suggestion-container:has(> .suggestion)'));
        this.releaseControls?.();
        const trigger = this.libraryTrigger;
        if (trigger?.kind === 'link' && root && !root.closest('[role=listbox],[role=option]')) {
            const instructions = this.mobile() || this.empty ? null : root.querySelector<HTMLElement>(':scope > .prompt-instructions:not([role=listbox],[role=option])');
            const footer = instructions ?? root.createDiv();
            const current = () => this.libraryTrigger === trigger && footer.parentElement === root;
            const release = mountCustomize(this.app, footer, 'link-suggestions', 'library', current, undefined, () => {
                if (current()) this.close();
            });
            footer.querySelector(':scope > .library-customize')?.addEventListener('mousedown', event => event.preventDefault());
            this.releaseControls = () => {release(); if (!instructions) footer.remove();};
            host.updatePosition?.(true);
        }
        const messages = host.containerEl ?? host.suggestEl;
        if (!messages) return;
        const update = () => {
            if (!this.empty) return;
            const el = messages.querySelector<HTMLElement>('.suggestion-empty');
            if (el && el.textContent !== 'No library match') {
                el.textContent = 'No library match'; el.classList.add('library-editor-suggest-empty'); el.setAttribute('role', 'status');
            }
        };
        this.emptyObserver?.disconnect();
        const Observer = messages.ownerDocument.defaultView?.MutationObserver;
        if (Observer) {this.emptyObserver = new Observer(update); this.emptyObserver.observe(messages, {childList: true, subtree: true});}
        update();
    }
    renderSuggestion(value: LibraryEditorSuggestion, el: HTMLElement, art: 'cover' | 'icon' | 'search' | 'picker' = 'cover'): void {
        if (value.kind === 'link' && isTrackingPath(value.row.file.path)) return;
        el.classList.add('library-editor-suggest-row');
        if (value.kind === 'lens') {
            el.classList.add('library-editor-suggest-lens');
            el.createSpan({cls: 'library-editor-suggest-token', text: value.suggestion.insert.trim()});
            if (/^\d+$/u.test(value.suggestion.detail)) el.createSpan({cls: 'library-editor-suggest-count', text: value.suggestion.detail});
            return;
        }
        const {row, medium} = value;
        const scope=art==='search'?'search-results':art==='cover'?'link-suggestions':'';
        const show=(id:string)=>!scope||widgetEnabled(this.app,'library',scope+'.'+id);
        const cover = el.createDiv({cls: 'library-editor-suggest-cover'}); cover.setAttribute('aria-hidden', 'true');
        const url = art !== 'icon' && show('art') && this.options.images?.display(row.frontmatter.Cover ?? row.frontmatter.poster_url, 'cover', row.file.path);
        if (url) {const image = cover.createEl('img', {attr: {src: url, alt: '', loading: 'lazy', width: '24', height: '36'}}); image.addEventListener('error', () => {image.remove(); setIcon(cover, ICONS[medium]);}, {once: true});}
        else setIcon(cover, ICONS[medium]);
        const body = el.createDiv({cls: 'library-editor-suggest-body'}), title = body.createDiv({cls: 'library-editor-suggest-title', text: row.title});
        if ((show('year') || value.showYear) && (typeof row.year === 'string' || typeof row.year === 'number')) {const year = String(row.year).trim(); if (year) title.createSpan({cls: 'library-editor-suggest-year', text: ` ${year}`});}
        const status = row.status ?? row.frontmatter.Status, word = typeof status === 'string' ? status.replace(/["*]/gu, '').split('·')[0].trim() : '';

        const meta = body.createDiv({cls: 'library-editor-suggest-meta', text: LABELS[medium]});
        if(show('status')){
            meta.append(' · ');
            meta.createSpan({cls: `library-editor-suggest-status is-${word ? statusTone(word) : 'muted'}`, text: statusText(word, eligibleStatusMedium(medium,row.frontmatter,row.file.path), this.app) || 'No status'});
        }
        if (art === 'search' || art === 'picker') {
            if (medium === 'movie') el.addClass('library-search-film');
            if (value.credit && show('creator')) {
                const {role, name} = value.credit;
                const label = medium === 'tv' && role === 'Director' ? 'Director ·' : CREDIT_LABEL[role];
                meta.append(` · ${label} ${name}`);
            } else if (medium === 'movie' && show('creator')) {
                const director = names(row.frontmatter.Director)[0];
                if (director && director !== '[object Object]') meta.append(' · ' + director);
            }
        }
        if (art==='cover') {
            const fm=row.frontmatter;
            const creator=show('creator')&&names(medium==='movie'?fm.Director:medium==='book'?fm.Author??fm.Authors:medium==='game'?fm.Developer:fm.Network)[0];
            if (creator && creator!=='[object Object]') meta.append(' · '+creator);
            const grade=show('grade')&&validGrade(fm.Rating);
            if (grade) meta.append(' · '+displayGrade(grade));
        }
        const detail = show('year') ? value.parentFolder : value.distinction;
        if (detail) meta.append(' · ' + detail);
    }
    selectSuggestion(value: LibraryEditorSuggestion, _evt: MouseEvent | KeyboardEvent): void {
        if (this.disposed || !this.context) return;
        if (value.kind === 'link' && (isTrackingPath(value.row.file.path)
            || (this.catalogRows.has(value.row) && !this.canChooseSearchResult(value)))) return;
        const insert = value.kind === 'link' ? libraryLink(value.row) : value.json ? JSON.stringify(value.suggestion.insert).slice(1, -1) : value.suggestion.insert;
        if (insert === null) {this.close(); return;}
        this.context.editor.replaceRange(insert, this.context.start, this.context.end); this.close();
    }
    override close(): void {
        this.libraryTrigger = null;
        this.releaseControls?.();
        this.releaseControls = undefined;
        this.emptyObserver?.disconnect();
        if (this.emptyTimer !== undefined) this.document.defaultView?.clearTimeout(this.emptyTimer);
        this.emptyTimer = undefined;
        super.close();
    }
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true; this.off(); this.rows = null; this.searchIndex = null; this.cachedMediaPaths.clear(); this.indexedFiles.clear(); this.facets.clear(); this.close();
        this.document.removeEventListener('compositionstart', this.compositionStart, true);
        this.document.removeEventListener('compositionend', this.compositionEnd, true);
    }
}
