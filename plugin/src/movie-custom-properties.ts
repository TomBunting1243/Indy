import {parseYaml, stringifyYaml} from 'obsidian';
import type {CST} from 'yaml';
import {DocumentIssue} from './document-defaults';
import {Parser, preserveMediaFrontmatter, splitMediaFrontmatter, type MediaYamlApi} from './media-frontmatter';
import {movieFieldKey, validateMovieCustomization, type MovieCustomization, type MovieField, type MovieValues} from './movie-customization';
import {calendarDate} from './watch-dates';

type Answer = MovieValues[string];

function invalid(field: MovieField): never {
    const help = {
        text: 'Enter one line of text.',
        number: 'Enter a number.',
        checkbox: 'Choose true or false.',
        date: 'Enter a calendar date in YYYY-MM-DD format.',
        list: 'Separate items with commas. Put double quotes around an item that contains a comma.',
    };
    throw new DocumentIssue(`Check “${field.key}”. ${help[field.type]}`);
}

// These are single-line controls. Never round-trip a line break through an input
// that would flatten it, or carry a Templater command into a new note.
function checkLine(field: MovieField, text: string): void {
    if (typeof text !== 'string' || /[\r\n\p{Cs}]/u.test(text) || text.includes('\0')) invalid(field);
    if (text.includes('<%')) throw new DocumentIssue(`Remove the template command from “${field.key}”.`);
}

/** Keep actual YAML types. In particular, never coerce a quoted "false" or "007". */
function checked(field: MovieField, value: unknown): Answer | undefined {
    if (typeof value === 'string') {
        checkLine(field, value);
        if (!value.trim()) return;
    }
    switch (field.type) {
        case 'text':
            if (typeof value === 'string') return value;
            break;
        case 'number':
            if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) return value;
            break;
        case 'checkbox':
            if (typeof value === 'boolean') return value;
            break;
        case 'date':
            if (typeof value === 'string' && !value.startsWith('0000-') && calendarDate(value) === value) return value;
            break;
        case 'list':
            if (Array.isArray(value)) {
                if (!value.length) return;
                const items: string[] = [];
                for (const item of value) {
                    if (typeof item !== 'string' || !item.trim()) invalid(field);
                    checkLine(field, item);
                    items.push(item);
                }
                return items;
            }
    }
    invalid(field);
}

/** A single CSV row. Quoting also preserves spaces in existing list entries. */
function parseList(field: MovieField, raw: string): string[] {
    const items: string[] = [];
    const item = /"((?:[^"]|"")*)"|([^",]+)/uy;
    let at = 0;
    while (at < raw.length) {
        while (/\s/u.test(raw.charAt(at))) at++;
        item.lastIndex = at;
        const match = item.exec(raw);
        if (!match) invalid(field);
        items.push(match[1] === undefined ? match[2].trim() : match[1].replace(/""/gu, '"'));
        at = item.lastIndex;
        while (/\s/u.test(raw.charAt(at))) at++;
        if (at === raw.length) break;
        if (raw[at] !== ',' || at + 1 === raw.length) invalid(field);
        at++;
    }
    return items;
}

export function parseMovieValue(field: MovieField, raw: string): Answer | undefined {
    checkLine(field, raw);
    const text = raw.trim();
    if (!text) return;
    if (field.type === 'checkbox') {
        if (text !== 'true' && text !== 'false') invalid(field);
        return text === 'true';
    }
    if (field.type === 'number') {
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text)) invalid(field);
        const number = Number(text);
        if (number === 0 && /[1-9]/u.test(text.split(/[eE]/u)[0])) invalid(field);
        return checked(field, number);
    }
    return checked(field, field.type === 'list' ? parseList(field, text) : text);
}

export function movieFieldText(value: Answer | undefined): string {
    if (!Array.isArray(value)) return value === undefined ? '' : String(value);
    return value.map(item => /[",]/u.test(item) || item !== item.trim() ? `"${item.replace(/"/gu, '""')}"` : item).join(', ');
}

const propertyIssue = () => new DocumentIssue('Edit this property in the note to keep its formatting.');

function existingValues(config: MovieCustomization, fm: Record<string, unknown>, patch?: MovieValues): MovieValues {
    validateMovieCustomization(config);
    if (!fm || typeof fm !== 'object' || Array.isArray(fm)) throw new DocumentIssue('Check the note’s properties first.');
    const fields = new Map(config.fields.map(field => [movieFieldKey(field.key), field]));
    const values: MovieValues = {};
    for (const key of Object.keys(fm)) {
        const field = fields.get(movieFieldKey(key));
        if (!field) continue;
        if (field.key !== key) throw new DocumentIssue(`The note uses a different spelling of “${field.key}”. Check its properties first.`);
        if (fm[key] == null) continue;
        // A single-line input cannot represent a literal newline. A sparse
        // patch may still leave that property byte-for-byte alone.
        if (field.type === 'text' && typeof fm[key] === 'string' && /[\r\n]/u.test(fm[key])) {
            if (patch && (!Object.hasOwn(patch, field.id) || patch[field.id] === fm[key])) continue;
            throw propertyIssue();
        }
        const answer = checked(field, fm[key]);
        if (answer !== undefined) values[field.id] = answer;
    }
    return values;
}

export function readMovieValues(config: MovieCustomization, fm: Record<string, unknown>): MovieValues {
    return existingValues(config, fm);
}

function quoteOf(token?: CST.Token): string {
    return token?.type === 'single-quoted-scalar' ? "'" : token?.type === 'double-quoted-scalar' ? '"' : '';
}

function quoted(text: string, quote: string): string {
    return quote === "'" && !/\p{Cc}/u.test(text) ? "'" + text.replace(/'/gu, "''") + "'" : JSON.stringify(text);
}

interface PairStyle {key:string; separator:string; value?:CST.Token}
const listIssue = () => new DocumentIssue('Edit this list in the note to keep its comments and formatting.');

// The shared writer restores exactly one space before an inline comment.
function trailingSpace(end?: CST.SourceToken[], index = 0): string {
    if (end?.[index]?.type !== 'space') return '';
    const spaces = end[index].source;
    if (end[index + 1]?.type !== 'comment') return spaces;
    if (!spaces.endsWith(' ')) throw propertyIssue();
    return spaces.slice(0, -1);
}

/** Keep the original separator syntax and the exact tokens of surviving names.
 * Item comments, anchors and other structured YAML cannot safely follow a form edit. */
function movieList(header: string, style: PairStyle, before: string[], after: string[]): string {
    const {key, separator, value} = style;
    const flow = value?.type === 'flow-collection' && value.start.type === 'flow-seq-start';
    if (!flow && value?.type !== 'block-seq') throw listIssue();
    if (!(flow ? /^[ \t]*:[ \t]+$/u : /^[ \t]*:[ \t]*(?:#[^\r\n]*)?\r?\n *$/u).test(separator)) throw listIssue();
    const tokens: CST.FlowScalar[] = [];
    const gaps: string[] = [];
    let offset = value.offset + (flow ? 1 : 0);
    for (const {value:item} of value.items) {
        if (!item || (item.type !== 'scalar' && item.type !== 'single-quoted-scalar' && item.type !== 'double-quoted-scalar')
            || /[\r\n]/u.test(item.source) || item.end?.some(part => part.type !== 'space' && part.type !== 'newline')) throw listIssue();
        const gap = header.slice(offset, item.offset);
        const allowed = flow
            ? (tokens.length ? /^[ \t]*,[ \t]*$/u : /^[ \t]*$/u)
            : (tokens.length ? /^[ \t]*\r?\n *-[ \t]+$/u : /^-[ \t]+$/u);
        if (!allowed.test(gap)) throw listIssue();
        gaps.push(gap);
        tokens.push(item);
        offset = item.offset + item.source.length;
    }
    if (before.length !== tokens.length) throw listIssue();
    const closing = flow ? header.slice(offset, value.end[0]?.offset + 1) : '';
    if (flow && !/^[ \t]*\]$/u.test(closing)) throw listIssue();

    // Reverse queues make duplicate names retain their original occurrence order.
    const saved = new Map<string, string[]>();
    for (let i = before.length - 1; i >= 0; i--) {
        const sources = saved.get(before[i]) ?? [];
        sources.push(tokens[i].source);
        saved.set(before[i], sources);
    }
    const extra = gaps[1] ?? (flow ? ', ' : '\n' + ' '.repeat(value.indent) + gaps[0]);
    const items = after.map((text, i) => {
        const gap = gaps[i] ?? (i === 0 ? '' : extra);
        const raw = saved.get(text)?.pop();
        if (raw !== undefined) return gap + raw;
        const quote = quoteOf(tokens[i] ?? tokens.at(-1));
        const plain = !quote && text === text.trim() && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ’'._-]*$/u.test(text) && parseYaml(text) === text;
        return gap + (plain ? text : quoted(text, quote));
    });
    // The shared writer puts back the inline comment on the property itself.
    const prefix = flow ? separator + '[' : separator.replace(/[ \t]#[^\r\n]*/u, '');
    const tail = flow ? trailingSpace(value.end, 1) : trailingSpace(tokens.at(-1)?.end);
    return key + prefix + items.join('') + closing + tail + '\n';
}

/** The source, not its decoded value, tells us whether this is a single
 * ordinary scalar. Never detach an alias or flatten an author's YAML. */
function movieScalar(style: PairStyle, key: string, answer: Answer): string {
    const {value, separator} = style;
    const gap = /^[ \t]*:[ \t]*/u.exec(separator)?.[0];
    if (!gap || value && (gap !== separator || (value.type !== 'scalar' && value.type !== 'single-quoted-scalar'
        && value.type !== 'double-quoted-scalar') || /[\r\n]/u.test(value.source))) throw propertyIssue();

    const tail = trailingSpace(value?.end);
    const quote = quoteOf(value);
    let text: string;
    if (quote && typeof answer === 'string') text = quoted(answer, quote);
    else {
        // Native numbers, booleans and lists stay typed even after a quoted blank.
        const yaml = stringifyYaml({[key]:answer});
        const payload = yaml.slice(yaml.indexOf(':') + 1);
        if (Array.isArray(answer)) {
            // For a bare blank the spaces before its comment belong to the separator.
            if (!value && separator[gap.length] === '#') {
                if (!gap.endsWith(' ')) throw propertyIssue();
                return style.key + gap.slice(0, -1) + payload;
            }
            return style.key + gap.trimEnd() + tail + payload;
        }
        text = payload.trim();
    }
    return style.key + gap + (gap.endsWith(':') ? ' ' : '') + text + tail + '\n';
}

/** Only inspect the syntax of existing pairs selected for a change. The
 * shared writer verifies that the entire resulting map still matches. */
function movieQuotes(source: string, body: string, fm: Record<string, unknown>, changed: Set<string>): MediaYamlApi['stringifyYaml'] {
    const styles = new Map<string, PairStyle>();
    const header = source.slice(source.indexOf('\n') + 1, source.length - body.length);
    for (const doc of new Parser().parse(header)) {
        if (doc.type !== 'document' || doc.value?.type !== 'block-map') continue;
        for (const {start, key, sep, value} of doc.value.items) {
            if (!key || (key.type !== 'scalar' && key.type !== 'single-quoted-scalar' && key.type !== 'double-quoted-scalar')) continue;
            const name: unknown = key.type === 'scalar' ? key.source : parseYaml(key.source);
            if (typeof name !== 'string' || !changed.has(name)) continue;
            if (styles.has(name) || /[\r\n]/u.test(key.source) ||
                [...start, ...sep].some(part => part.type === 'anchor' || part.type === 'tag' || part.type === 'explicit-key-ind')) {
                throw propertyIssue();
            }
            styles.set(name, {key:key.source, separator:sep.map(part => part.source).join(''), value});
        }
        break;
    }
    if (styles.size !== changed.size) throw propertyIssue();
    return pair => {
        // preserveMediaFrontmatter serializes one validated Movie field at a time.
        const [key, value] = Object.entries(pair as Record<string, Answer>)[0];
        const style = styles.get(key);
        const before = fm[key];
        if (Array.isArray(value) && Array.isArray(before)) {
            if (!style) throw listIssue();
            return movieList(header, style, before as string[], value);
        }
        if (!style) return stringifyYaml(pair);
        return movieScalar(style, key, value);
    };
}

/** Only supplied IDs are editable. Missing answers never remove an existing pair. */
export function applyMovieValues(source: string, config: MovieCustomization, values: MovieValues): string {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new DocumentIssue('Check the movie property values first.');
    try {
        // Reuse only this call's exact input header. The shared writer still
        // inspects concrete syntax, checks each key and parses the result.
        let header: string | undefined;
        const {fm, body} = splitMediaFrontmatter(source, {stringifyYaml, parseYaml(text: string): unknown {
            header = text;
            return parseYaml(text);
        }});
        const before = existingValues(config, fm, values);
        const fields = new Map(config.fields.map(field => [field.id, field]));
        const next = {...fm};
        const changed = new Set<string>();
        for (const [id, value] of Object.entries(values)) {
            const field = fields.get(id);
            if (!field) throw new DocumentIssue('A movie property has changed. Check the property names and try again.');
            if (typeof value === 'string' && value === fm[field.key]) continue;
            const answer = checked(field, value);
            if (answer !== undefined) {
                next[field.key] = answer;
                if (Object.hasOwn(fm, field.key) && JSON.stringify(fm[field.key]) !== JSON.stringify(answer)) changed.add(field.key);
            } else if (Object.hasOwn(before, id)) throw new DocumentIssue(`Keep a value for “${field.key}” or edit it in the note.`);
        }
        return preserveMediaFrontmatter(source, next, body, {
            preservePairLineEndings: true,
            parseYaml(text: string): unknown {
                if (text !== header) return parseYaml(text);
                header = undefined;
                return fm;
            },
            stringifyYaml: changed.size ? movieQuotes(source, body, fm, changed) : stringifyYaml,
        });
    } catch (error) {
        if (error instanceof DocumentIssue) throw error;
        // Parser messages can include source lines. Do not expose them in a notice.
        throw new DocumentIssue('Check the note’s properties for duplicate names or invalid YAML before updating.');
    }
}
