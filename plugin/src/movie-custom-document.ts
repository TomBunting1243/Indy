import type {App} from 'obsidian';
import {defaultTitleProfile, moviePart, titleSettings, validateTitleProfile, type TitleKind, type TitleProfile} from './media-customization';
import {hasGameIdentity} from './game-note-eligibility';
import {tvNoteKind} from './tv-schema';
import {DocumentIssue} from './document-defaults';
import {checkPlainTitle, compileDocument, documentSlot, prepareNewTvNote as ordinaryTvNote, writingPosition} from './document-layout';
import {movieWritingSlot as key, movieWritingStamp as stamp} from './movie-writing-marker';
import {plainNewTitle} from './document-plain';
import {stockTemplate, validateWriting} from './document-template';
import {htmlContainers, reconcileMarkdownGrade} from './markdown-grade';
import {inspectMarkdown} from './markdown-regions';
import {splitMediaFrontmatter} from './media-frontmatter';
import {applyMovieValues, readMovieValues} from './movie-custom-properties';
import {validateMovieCustomization, type MovieCustomization, type MovieValues} from './movie-customization';
import {historyBoundary} from './movie-history-table';
import {titleYamlGuard} from './title-yaml-guard';
import {renderTitleWriting} from './movie-template';
import {readQuickNote} from './quick-note-text';
import {documentSlots, reviewHeadings, reviewSource} from './review-order';

const changed = () => new DocumentIssue('The template writing is missing or has changed. Keep your writing and update the properties separately.');

function title(kind: TitleKind, source: string, path = '') {
    try {
        const {fm,body} = splitMediaFrontmatter(source);
        const names = Object.keys(fm).filter(k => k.trim().toLowerCase() === 'type');
        if (names.length > 1 || names.some(name => name !== 'Type' && name !== 'type')) throw changed();
        const declared = names.length ? fm[names[0]] : '';
        if (typeof declared !== 'string') throw changed();
        const type = declared.trim().toLowerCase();
        const inferred = tvNoteKind(fm,path);
        if (kind === 'game' ? hasGameIdentity(fm,path.slice(0,path.lastIndexOf('/'))) && !inferred
            : kind.startsWith('tv-') ? (!type || type === 'tv' || type === kind) && inferred === kind
            : type === kind && !inferred) return {fm,body};
    } catch { /* YAML errors may include a private source line. */ }
    throw new DocumentIssue('Check the note type and properties before using this template.');
}

// FNV-1a over all UTF-8 bytes, including Markdown hard breaks and line endings.
// This detects accidental edits. It does not authorize writes or replace a preimage check.
function marked(text: string, nl: string) {
    let checksum = 0xcbf29ce484222325n;
    for (const byte of new TextEncoder().encode(text)) {
        checksum = BigInt.asUintN(64,(checksum ^ BigInt(byte)) * 0x100000001b3n);
    }
    return text + nl + nl + stamp + checksum.toString(16).padStart(16,'0') + ' -->';
}

// Resolve only selected properties. Synthetic values such as a Markdown
// Quick note do not need a YAML entry when the property is absent.
export function checkTitleKeys(source: string, fm: Record<string,unknown>) {
    let allowed: ReturnType<typeof titleYamlGuard> | undefined;
    return ({key,aliases = []}: {key: string; aliases?: readonly string[]}) => {
        for (const name of [key,...aliases]) {
            if (!Object.hasOwn(fm,name)) continue;
            allowed ??= titleYamlGuard(source);
            if (!allowed(name)) throw new DocumentIssue('Use a plain property or list without YAML anchors, aliases or tags for this field.');
        }
    };
}

function render(config: TitleProfile, source: string, fm: Record<string,unknown>, nl: string, snapshotLinks?: readonly string[]) {
    const {kind} = config;
    if (kind === 'movie') readMovieValues(moviePart(config),fm);
    // A Quick note edit retires its legacy property. Read the Markdown only when
    // the grammar actually references this field, never for a literal example.
    const text = renderTitleWriting(config,{
        ...fm, ...(snapshotLinks ? {Playlists:snapshotLinks} : {}),
        get 'Quick Note'() {
            if (fm['Quick Note'] != null && typeof fm['Quick Note'] !== 'string') {
                throw new DocumentIssue('Check the Quick note property before updating this writing.');
            }
            try {return readQuickNote(source).value;}
            catch {throw new DocumentIssue('Check the Quick note text and property. Library could not determine which text to use.');}
        },
    }, checkTitleKeys(source,fm)).replace(/\r?\n/gu,nl);
    if (!text.trim()) return '';
    // Validate the materialized Markdown as a literal row, independently of the saved
    // layout. Neither the rest of the note nor any of its literal rows is evaluated.
    if (/[\p{Cs}\u2028\u2029]|<!--\s*library-(?:movie-writing|grade)\b/iu.test(text)) {
        throw new DocumentIssue('Remove the special Library marker or invalid character from the template.');
    }
    // Count the actual writing after newline conversion. JSON escaping and the
    // layout's own headers belong to the separate Arrange template budget.
    if (nl === '\r\n' && new TextEncoder().encode(text).length > 65536) {
        throw new DocumentIssue('Shorten the expanded writing to 64 KB.');
    }
    validateWriting(kind,text,false);
    const headings = reviewHeadings(text,false);
    if (headings.some(h => h.title.toLowerCase() === 'grade')) {
        throw new DocumentIssue('Choose a different heading. Library already uses Grade.');
    }
    // These headings and callouts are also recognized by legacy loggers,
    // including ones that search outside the ordinary H2 section inventory.
    if (kind === 'game' && /^(?:> \[![^\]]+\] Playthrough \d+|#### Playthrough \d+\b)/imu.test(text)
        || kind === 'book' && (/^ {0,3}#{2,3}[ \t]+rereads\b/imu.test(text)
            || headings.some(h => /^rereads$/iu.test(h.title)))
        || kind.startsWith('tv-') && /^ {0,3}###[ \t]+(?:episode|season) \d+\b/imu.test(text)) {
        throw new DocumentIssue('Choose different writing. Library uses this section for the title’s history or guide.');
    }
    if (kind !== 'movie' && kind !== 'book') return text;
    // Legacy watch tables can also be identified by an H3 or their column names.
    try {
        if (historyBoundary(text).start === undefined) return text;
    } catch { /* An ambiguous table cannot safely coexist with the watch logger. */ }
    throw new DocumentIssue('Choose a different heading or table. Library uses this one for history.');
}

/** Locate exactly one intact snapshot in visible, top-level Markdown. */
function snapshot(body: string) {
    try {
        const folded = body.toLowerCase();
        if (folded.split(key).length !== 3 || folded.split('library-movie-writing').length !== 2) throw changed();
        const slot = documentSlots(body).find(s => s.name === key);
        if (!slot) throw changed();
        // Only a preceding opening tag could enclose the slot. Avoid parsing
        // unrelated HTML later in a long note when there is no such tag.
        if (/<[a-z]/iu.test(body.slice(0,slot.start)) && htmlContainers(body).protectedAt.has(slot.start)) throw changed();
        const {fence,closing} = inspectMarkdown(body,() => {},{standaloneDollar:true,standaloneDetailsClose:true});
        if (fence || closing) throw changed();
        const nl = body[slot.from - 2] === '\r' ? '\r\n' : '\n';
        const at = body.indexOf(stamp,slot.from);
        if (at < slot.from || at >= slot.to) throw changed();
        const text = body.slice(slot.from + nl.length,at - 2 * nl.length);
        const exact = documentSlot(key,marked(text,nl)).replace(/\r?\n/gu,nl);
        if (!text.trim() || /\p{Cs}/u.test(text) || !body.startsWith(exact,slot.start)) throw changed();
        return {start:slot.start,end:slot.start + exact.length,text,nl};
    } catch { throw changed(); }
}

/** User-readable Markdown without the ownership comments. */
export function readTitleWriting(kind: TitleKind, source: string, path?: string): string {
    return snapshot(title(kind,source,path).body).text;
}

function legacy(config: MovieCustomization): TitleProfile {
    validateMovieCustomization(config);
    return {...defaultTitleProfile('movie'),...config};
}

export const readMovieWriting = (source: string) => readTitleWriting('movie',source);

export function compileMovieCustomization(config: MovieCustomization, source: string, layout: string | undefined,
    plain: boolean, values: MovieValues = {}, snapshotLinks?: readonly string[]): string {
    return compileTitleCustomization(legacy(config),source,layout,plain,values,undefined,snapshotLinks);
}

/** Only for freshly generated titles and their offline examples. */
export function compileTitleCustomization(profile: TitleProfile, source: string, layout: string | undefined,
    plain: boolean, values: MovieValues = {}, path?: string, snapshotLinks?: readonly string[]): string {
    validateTitleProfile(profile);
    const {kind} = profile;
    if (kind !== 'movie' && Object.keys(values).length) throw changed();
    const patched = kind === 'movie' ? applyMovieValues(source,moviePart(profile),values) : source;
    const {fm} = title(kind,patched,path);
    const nl = patched.includes('\r\n') ? '\r\n' : '\n';
    const text = render(profile,patched,fm,nl,snapshotLinks);
    const extra = profile.template.trim() ? {after:profile.after,text:text ? marked(text,nl) : ''} : undefined;
    const result = layout !== undefined || text
        ? compileDocument(kind,layout ?? stockTemplate(kind),patched,undefined,plain,extra).content
        : plain ? plainNewTitle(patched) : patched;
    if (plain) checkPlainTitle(result);
    if (text && readTitleWriting(kind,result,path) !== text) throw changed();
    return result;
}

/** Called from TV creation only. Leave the stock and detached writer paths untouched. */
export function prepareNewTvNote(app: App, path: string, source: string) {
    const kind = tvNoteKind(splitMediaFrontmatter(source).fm,path);
    // A provider title can itself contain an episode code. Add has no grant
    // to create an Episode, even when a profile for existing episodes is set.
    if (kind === 'tv-episode') throw new DocumentIssue('Check the TV title and season names before adding this show.');
    if (!kind) return ordinaryTvNote(app,path,source);
    const {config,layout,plain} = titleSettings(app,kind);
    if (!config.template.trim()) return ordinaryTvNote(app,path,source);
    const result = compileTitleCustomization(config,source,layout?.body,plain,{},path);
    return plain ? reconcileMarkdownGrade(app,result,result,true) : result;
}

// Do not infer absence from a failed checksum. Even a partial or hidden
// receipt may belong to a section the author has edited.
function occupied(body: string) {
    return /library-movie-writing/iu.test(body) || body.toLowerCase().includes(key.slice(8));
}

export function hasTitleWritingMarkers(source: string): boolean {
    return occupied(splitMediaFrontmatter(source).body);
}

function insertion(profile: TitleProfile, source: string, path?: string) {
    const {fm,body} = title(profile.kind,source,path);
    if (occupied(body)) throw changed();
    try {
        const at = writingPosition(profile.kind,body,profile.after);
        const nl = /\r?\n/u.exec(source)?.[0] ?? '\n';
        const head = source.slice(0,source.length - body.length + at), tail = body.slice(at);
        const before = !at && head.endsWith('\n') || /(?:\r?\n){2}$/u.test(head) ? '' : head.endsWith('\n') ? nl : nl + nl;
        const after = !tail ? nl : /^(?:\r?\n){2}/u.test(tail) ? '' : /^\r?\n/u.test(tail) ? nl : nl + nl;
        return {fm,body,head:head+before,tail:after+tail,nl};
    } catch (error) {
        if (error instanceof DocumentIssue) throw error;
        throw new DocumentIssue('Check the section headings and Markdown before adding writing.');
    }
}

export function canInsertTitleWriting(profile: TitleProfile, source: string, path?: string): boolean {
    try {
        if (!profile.template.trim()) return false;
        insertion(profile,source,path);
        return true;
    } catch {return false;}
}

/** Explicit Add only. Never rebuild the existing layout or normalize the body. */
export function insertTitleWriting(profile: TitleProfile, source: string, path?: string): string {
    validateTitleProfile(profile);
    const {fm,body,head,tail,nl} = insertion(profile,source,path);
    const text = render(profile,source,fm,nl);
    if (!text) throw new DocumentIssue('The template produces no writing. Check your fields before adding it.');
    const result = head + documentSlot(key,marked(text,nl)).replace(/\r?\n/gu,nl) + tail;
    try {
        if (readTitleWriting(profile.kind,result,path) !== text ||
            reviewSource(body).value !== reviewSource(splitMediaFrontmatter(result).body).value ||
            readQuickNote(source).value !== readQuickNote(result).value) throw changed();
    } catch {throw changed();}
    return result;
}

/** Explicit Refresh only. Replace one proven snapshot in place. */
export function updateTitleWriting(profile: TitleProfile, source: string, path?: string): string {
    validateTitleProfile(profile);
    const {fm,body} = title(profile.kind,source,path);
    const {start,end,nl} = snapshot(body);
    const text = render(profile,source,fm,nl);
    if (!text) throw new DocumentIssue('The new template produces no writing. Your existing writing has been kept.');
    const replacement = documentSlot(key,marked(text,nl)).replace(/\r?\n/gu,nl);
    const offset = source.length - body.length;
    const result = source.slice(0,offset + start) + replacement + source.slice(offset + end);
    if (readTitleWriting(profile.kind,result,path) !== text) throw changed();
    return result;
}

export const updateMovieWriting = (config: MovieCustomization, source: string) => updateTitleWriting(legacy(config),source);
