import {MarkdownView, type TFile} from 'obsidian';
import type LibraryPlugin from './main';
import {documentSelection} from './document-actions';
import {ArrangementBatch, PendingArrangementUndo, previewArrangement, type ArrangementPreview} from './document-apply';
import {DocumentIssue} from './document-defaults';
import {preserveMediaFrontmatter, splitMediaFrontmatter} from './media-frontmatter';
import type {MovieValues} from './movie-customization';
import {moviePart, titleSettings, type TitleKind, type TitleProfile} from './media-customization';
import {applyMovieValues, movieFieldText, parseMovieValue, readMovieValues} from './movie-custom-properties';
import {
    canInsertTitleWriting, checkTitleKeys, hasTitleWritingMarkers, insertTitleWriting, readTitleWriting, updateTitleWriting,
} from './movie-custom-document';

export interface MovieUpdatePreview extends ArrangementPreview {
    properties: Array<{key: string; before: string; after: string}>;
    writing?: {before: string; after: string};
}

const stale = () => new DocumentIssue('The note, its settings or the open tab changed. Reopen the editor.');

// Compare the entered strings first. An untouched quoted list or text field must
// keep its exact YAML, even when parsing a new value would trim whitespace.
function prepare(profile: TitleProfile, path: string, source: string, changes: ReadonlyMap<string, string>, action: boolean | 'insert') {
    const config = profile.kind === 'movie' ? moviePart(profile) : undefined;
    const {fm, body} = splitMediaFrontmatter(source);
    const current: MovieValues = config ? readMovieValues(config, fm) : {};
    const patch: MovieValues = {};
    const properties: MovieUpdatePreview['properties'] = [];
    for (const [id, text] of changes) {
        const field = config?.fields.find(item => item.id === id);
        if (!field) throw stale();
        const before = movieFieldText(current[id]);
        if (text === before) continue;
        const value = parseMovieValue(field, text);
        if (value === undefined) {
            if (before) throw new DocumentIssue(`Keep a value for “${field.key}” or clear it in the note.`);
            continue;
        }
        const after = movieFieldText(value);
        if (after !== before) {
            patch[id] = value;
            properties.push({key: field.key, before, after});
        }
    }
    // Even a writing-only refresh needs a uniquely readable YAML mapping.
    // The concrete syntax check also catches duplicates a host parser may fold.
    const edited = config ? applyMovieValues(source, config, patch) : preserveMediaFrontmatter(source, fm, body);
    if ((!properties.length && edited !== source) || splitMediaFrontmatter(edited).body !== body) throw stale();
    // Never fall back to insertion when a refresh cannot verify the snapshot.
    const after = action === 'insert' ? insertTitleWriting(profile, edited, path)
        : action ? updateTitleWriting(profile, edited, path) : edited;
    const next = splitMediaFrontmatter(after);
    // In a YAML-only note the final delimiter may have no line ending yet.
    const separator = action === 'insert' && !body && !edited.endsWith('\n') ? (/\r?\n/u.exec(edited)?.[0] ?? '') : '';
    if (after.slice(0, after.length - next.body.length) !== edited.slice(0, edited.length - body.length) + separator) throw stale();
    const written: MovieValues = config ? readMovieValues(config, next.fm) : {};
    for (const field of config?.fields ?? []) {
        const expected = patch[field.id] ?? current[field.id];
        if (JSON.stringify(written[field.id]) !== JSON.stringify(expected)) throw stale();
    }
    if (after === source) throw new DocumentIssue('Nothing has changed. Check your template or properties.');
    const writing = after === edited ? undefined : {
        before: action === 'insert' ? '' : readTitleWriting(profile.kind, edited, path),
        after: readTitleWriting(profile.kind, after, path),
    };
    return {properties, writing, after};
}

function writingChoice(profile: TitleProfile, source: string, path: string) {
    if (!profile.template.trim()) return;
    if (!hasTitleWritingMarkers(source)) {
        return canInsertTitleWriting(profile, source, path) ? 'insert' : 'blocked';
    }
    try {
        readTitleWriting(profile.kind, source, path);
        return 'refresh';
    } catch {return 'edited';}
}

export type MovieUpdate = Awaited<ReturnType<typeof captureMovieUpdate>>;

/** Capture at open, then plan against the very same bytes and title scope.
 * The shared arranger owns the exact UTF-8 preimage, Vault.process comparison,
 * verified readback and one-use receipt. Only that receipt outlives the sheet. */
export async function captureMovieUpdate(plugin: LibraryPlugin, file: TFile, live: () => boolean, kind: TitleKind = 'movie') {
    const {app} = plugin, {workspace, metadataCache} = app, {path} = file;
    const view = workspace.getActiveViewOfType(MarkdownView);
    const scope = documentSelection(plugin, kind);
    if (!scope?.active() || !live() || !view || view.file !== file || workspace.getActiveFile() !== file) {
        throw new DocumentIssue('Open a title in its Library folder first.');
    }
    const mode = view.getMode();
    const settings = titleSettings(app, kind);
    const config = structuredClone(settings.config);
    if (config.kind !== kind) throw stale();
    const signature = JSON.stringify(config);
    const batch = new ArrangementBatch();
    let version = 0, saved = false;
    const active = (image?: Record<string, unknown>, phase?: 'readback') => {
        try {
            if (plugin.app !== app || file.path !== path || !scope.active()) return false;
            if (!saved && (!live() || workspace.getActiveFile() !== file || workspace.getActiveViewOfType(MarkdownView) !== view
                || view.file !== file || view.getMode() !== mode || titleSettings(app, kind).signature !== settings.signature)) return false;
            // Cached metadata can omit one parent link. Recheck the exact image
            // against current link resolution before each Save and Undo offer.
            if (image && !scope.accepts(file, image)) return false;
            // Obsidian can invalidate its cache between acknowledgment and binary
            // verification. Only then can the approved image bridge a missing cache.
            const cached = metadataCache.getFileCache(file)?.frontmatter;
            if (cached != null) return scope.accepts(file, cached);
            if (phase === 'readback' && image) return true;
            if (!saved) return false;
        } catch { return false; }
        throw new PendingArrangementUndo();
    };
    const original = await previewArrangement(app, file, source => source, () => active(), batch);
    const {fm} = splitMediaFrontmatter(original.before);
    if (!scope.accepts(file, fm)) throw new DocumentIssue('Check the note type and folder before editing.');
    // The personal-property form reads every configured answer, including
    // when the user plans to leave the writing unchanged.
    if (kind === 'movie') config.fields.forEach(checkTitleKeys(original.before,fm));
    const values: MovieValues = kind === 'movie' ? readMovieValues(moviePart(config), fm) : {};
    const choice = writingChoice(config, original.before, path);
    return {
        path, config, values, choice,
        async preview(changes: ReadonlyMap<string, string>, action: boolean | 'insert'): Promise<MovieUpdatePreview> {
            if (!active(fm) || saved || JSON.stringify(config) !== signature) throw stale();
            const current = ++version;
            if (action && choice !== (action === 'insert' ? 'insert' : 'refresh')) {
                throw new DocumentIssue('Check the template writing and its placement in the note.');
            }
            const edit = prepare(config, path, original.before, changes, action);
            const approved = splitMediaFrontmatter(edit.after).fm;
            if (!scope.accepts(file, approved)) throw stale();
            const plan = await previewArrangement(app, file, before => {
                if (before !== original.before) throw stale();
                return edit.after;
            }, phase => {
                const expected = saved ? approved : fm;
                const written = saved ? fm : approved;
                return version === current && active(phase === 'readback' ? written : expected, phase);
            }, batch);
            return {
                ...plan, properties: edit.properties, writing: edit.writing,
                async apply() {
                    if (saved || version !== current || !active(fm)) throw stale();
                    const undo = await plan.apply({retryLaggingUndo: true});
                    saved = true;
                    return undo;
                },
            };
        },
    };
}
