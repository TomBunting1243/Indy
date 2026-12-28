import {DocumentIssue} from './document-defaults';
import {inspectMarkdown, visibleInlineRuns} from './markdown-regions';
import type {MovieCustomization} from './movie-customization';
import type {TitleKind, TitleProfile} from './media-customization';
import {mediaFields, readField, type MediaField as Field, type FieldValue as Value} from './media-fields';

type Frontmatter = Record<string,unknown>;
type Fail = (message:string) => never;
const examples = {text:'Sam', number:'3', checkbox:'true', date:'2026-10-16', list:'Sam, Jo'};
function fields(type:TitleKind, config:MovieCustomization):readonly Field[] {
    const catalog = mediaFields(type);
    if (type !== 'movie' || !config.fields.length) return catalog;
    return [...catalog,...config.fields.map(field=>({
        id:'field.' + field.id, key:field.key, kind:field.type, example:examples[field.type], label:field.key,
        aliases:[], source:'My properties', details:field.show,
    }))];
}

function fieldList(type:TitleKind, config:MovieCustomization) {
    const labels: Record<string,string> = config.labels;
    return fields(type,config).map(({id,label,example})=>({
        id,label,example:id === 'status.label' && Object.hasOwn(labels,example) ? labels[example] : example,
    }));
}
export function movieTemplateFields(config:MovieCustomization) {return fieldList('movie',config);}
export function titleTemplateFields(profile:TitleProfile) {return fieldList(profile.kind,profile);}

const months = 'January February March April May June July August September October November December'.split(' ');
const dateTokens = /YYYY|MMMM|MMM|MM|M|DD|D/gu;
function dateText(value:string, format:string) {
    if (value.length < 10) return value;
    const [year,month,day] = value.split('-'), name = months[Number(month)-1];
    const pieces:Record<string,string> = {YYYY:year,MMMM:name,MMM:name.slice(0,3),MM:month,M:String(Number(month)),DD:day,D:String(Number(day))};
    return format.replace(dateTokens, token => pieces[token]);
}
// Keep substitutions inline. Entities also prevent Obsidian from interpreting
// injected wiki links, tags, tables, comments, Templater commands or HTML.
function inline(text:string) {
    return text.replace(/[\r\n\t\u2028\u2029]+/gu,' ')
        .replace(/[&<>\x60{}[\]\\|*_#~$%^=]|^[+-](?=\s|$|--)|^\d{1,9}[.)](?=\s)|:(?=\/\/)/gu,
            part => part.slice(0,-1) + '&#' + part.charCodeAt(part.length-1) + ';');
}
type Span = {start:number; end:number};

// Only mask unescaped pipes in a table identified by its header and
// matching delimiter row. Keep UTF-16 offsets aligned with the insertions.
function separateTableCells(output:string) {
    const scan = output.split('');
    let header:number[] = [], columns = 0, table = false;
    inspectMarkdown(output,(line,offset,protectedLine) => {
        const pipes:number[] = [];
        if (!protectedLine && !/^ {0,3}(?:>|#{1,6}\s)/u.test(line)) {
            for (const match of line.matchAll(/\\.|\|/gu))
                if (match[0] === '|') pipes.push(match.index);
        }
        const width = pipes.length + 1
            - Number(pipes[0] === line.length - line.trimStart().length)
            - Number(pipes.at(-1) === line.trimEnd().length - 1);
        // A one-column table needs both outer pipes to distinguish it from prose.
        const cells = width === 1 && pipes.length < 2 ? 0 : width;
        if (!cells || cells !== columns) table = false;
        else if (!table && line.trim().replace(/^\||\|$/gu,'').split('|').every(cell => /^:?-+:?$/u.test(cell.trim()))) {
            table = true;
            for (const at of header) scan[at] = ' ';
        }
        columns = cells;
        header = pipes.map(at => offset + at);
        if (table) for (const at of header) scan[at] = ' ';
    });
    return scan.join('');
}

function checkBareAddresses(output:string, insertions:Span[], fail:Fail, markdown:boolean) {
    // Only native Markdown can close a link label or table cell. Such
    // characters in joined values will be escaped by inline().
    const addresses = markdown
        ? /(?:https?(?::|&#58;)\/\/|www\.)(?:(?!\]\()\S)*/giu
        : /(?:https?:\/\/|www\.)\S*/giu;
    // A field can supply the URL prefix itself. Walk the rendered addresses
    // and ordered field spans once. A whole address in one answer may be
    // followed by static prose punctuation, but not by another answer.
    // inline() escapes a colon before // as &#58;.
    let nextField = 0;
    const scan = markdown && output.includes('|') && /http|www\./iu.test(output) ? separateTableCells(output) : output;
    for (const address of scan.matchAll(addresses)) {
        const start = address.index, end = start + address[0].length;
        while (nextField < insertions.length && insertions[nextField].end <= start) nextField++;
        const field = insertions[nextField];
        if (!field) break;
        if (field.start >= end) continue;
        if (field.start > start) fail('Use fields outside link destinations.');
        if (field.end >= end) continue;
        const following = insertions[nextField+1];
        if ((following && following.start < end) || !/^[.,!?;:)'”’"\]*_~]+$/u.test(output.slice(field.end,end)))
            fail('Use fields outside link destinations.');
    }
}

// Keep the original single escaping pass over the joined value. Check item
// boundaries before escaping, while offsets still match the raw answers.
function joinItems(items:string[], separator:string, fail:Fail) {
    const joined = items.join(separator);
    let offset = 0;
    const spans = items.map(item => {
        const start = offset, end = start + item.length;
        offset = end + separator.length;
        return {start,end};
    });
    checkBareAddresses(joined,spans,fail,false);
    return joined;
}

function expression(body:string, lookup:(id:string)=>Field, read:(field:Field)=>Value, standalone:boolean, active:boolean, fail:Fail) {
    const name = /^[\w.]+/u.exec(body)?.[0] ?? '';
    const field = lookup(name);
    let kind = field.kind, value = read(field), bullets = false;
    const filter = /\s*\|\s*([a-z]+)\s*(?::\s*("(?:[^"\\]|\\["\\])*"))?\s*/uy;
    for (let at = name.length; at < body.length;) {
        filter.lastIndex = at;
        const match = filter.exec(body);
        if (!match || bullets) return fail('Use a supported format and double-quoted arguments. Put bullets last.');
        at = filter.lastIndex;
        const [,op,quoted] = match, arg = quoted === undefined ? undefined : quoted.slice(1,-1).replace(/\\(["\\])/gu,'$1');
        if ((op === 'join' || op === 'date' || op === 'default') !== (arg !== undefined))
            fail('Use a double-quoted argument only with join, date or default.');
        if (arg !== undefined && arg.length > 128) fail('Shorten the format argument to 128 characters.');
        switch (op) {
            case 'first': case 'last': case 'join': case 'bullets': {
                if (kind !== 'list') fail('Choose a list field for this format.');
                const items = value as string[] | undefined;
                if (op === 'bullets') {
                    if (!standalone) fail('Put a bulleted field on a line of its own.');
                    bullets = true;
                } else if (active && items) value = op === 'join' ? joinItems(items,arg!,fail) : items.at(op === 'first' ? 0 : -1);
                break;
            }
            case 'default':
                value ??= arg;
                break;
            case 'duration':
                if (kind !== 'minutes') fail('Use duration with Runtime.');
                if (active && value !== undefined) {
                    const n = Number(value);
                    value = (n >= 60 ? Math.floor(n/60) + 'h ' : '') + n%60 + 'm';
                }
                break;
            case 'date':
                if (kind !== 'date' || !arg || /[^ ,./-]/u.test(arg.replace(dateTokens,''))
                    || !/[YMD]/u.test(arg) || /M{5}|D{3}|Y{5}/u.test(arg)) return fail('Use a date field and a format such as "MMM D, YYYY".');
                if (active && value !== undefined) value = dateText(String(value),arg);
                break;
            default: fail('Choose first, last, join, bullets, default, date or duration.');
        }
        kind = 'text';
    }
    // Hidden branches still validate every field, argument and filter.
    if (!active) return '';
    if (bullets && Array.isArray(value)) return value.map(item => '- ' + inline(item)).join('\n');
    return inline(Array.isArray(value) ? value.join(', ') : value ?? '');
}

// Check both the original (including inactive branches) and the assembled
// result. A conditional can bring two otherwise harmless fragments together.
const unsafe = /<%|<\s*\/?[a-z]|obsidian(?:%3a|:)|(?:javascript|vbscript|\bdata)\s*:|\[!note-toolbar|`[ \t]*(?:\$?=|(?:input|view|button)\[)|<!--\s*\/?(?:folio-|jack-)|(?:^|[>\s])(?:`{3,}|~{3,})[ \t]*(?!text\b|plaintext\b|md\b|markdown\b)[a-z0-9_-]/imu;
const unsafeText = 'Use ordinary Markdown without scripts, embeds, HTML or plugin commands.';
const maximum = 65536;

// A reference definition can bind to unrelated text elsewhere in the note.
// Accept only simple, fixed inline destinations. Reject escapes and encoded
// characters instead of trying to decode the different Markdown/URI layers.
function checkLinks(text:string, fail:Fail) {
    if (!/!\[|\][:(]|obsidian&/iu.test(text)) return;
    let fence = '';
    inspectMarkdown(text,(line,_at,protectedLine) => {
        const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
        if (fence) {
            if (mark && mark[1].startsWith(fence) && !mark[2].trim()) fence = '';
            return;
        }
        if (!protectedLine && mark && (mark[1][0] === '~' || !mark[2].includes('`'))) {
            fence = mark[1];
            return;
        }
        for (const run of visibleInlineRuns(line)) {
            if (/obsidian&(?:#0*58|#x0*3a|colon);/iu.test(run)) fail(unsafeText);
            // Only a complete wikilink can take this punctuation. An escaped
            // closing bracket in a reference label can also end in "]]:".
            if (run.includes('![') || run.replace(/\[\[[^[\]\\]+\]\]:/gu,' ').includes(']:'))
                fail('Use ordinary text instead of images and reference definitions in Movie writing.');
            for (const match of run.matchAll(/\]\(/gu)) {
                const at = match.index+2;
                const end = run.indexOf(')',at);
                if (end < 0) fail('Keep each link destination on one line.');
                const destination = run.slice(at,end);
                if (/[^\p{L}\p{N}._~/#?=+@:-]/u.test(destination)
                    || (destination.includes(':') && !/^(?:https?:\/\/|mailto:)/iu.test(destination)))
                    fail('Use a fixed, plain link destination without fields, commands or encoded characters.');
            }
        }
    });
}

export function renderMovieWriting(config:MovieCustomization, fm:Frontmatter):string {
    return render('movie',config,fm);
}
export function renderTitleWriting(profile:TitleProfile, fm:Frontmatter, check?:(field:Field)=>void):string {
    return render(profile.kind,profile,fm,check);
}

function render(type:TitleKind, config:MovieCustomization, fm:Frontmatter, check?:(field:Field)=>void):string {
    const explain = (message:string) => type === 'movie' ? message : message.replace('Movie','title');
    const source = config.template;
    if (source.length > maximum || new TextEncoder().encode(source).length > maximum)
        throw new DocumentIssue(explain('Keep the Movie template at 64 KB or less.'));
    if (!source.trim()) return '';
    let row = 0, column = 0;
    const fail:Fail = message => {throw new DocumentIssue(`Line ${row}, column ${column+1}. ${explain(message)}`);};
    checkLinks(source, message => {throw new DocumentIssue(explain(message));});
    const byId = new Map(fields(type,config).map(field => [field.id,field]));
    const lookup = (id:string) => byId.get(id) ?? fail('Unknown Movie field. Choose a field from Insert field.');
    const cache = new Map<Field,Value>();
    const labels: Record<string,string> = config.labels;
    const statusLabel = (status:string) => Object.hasOwn(labels,status) ? labels[status] : status;
    const read = (field:Field) => {
        if (!cache.has(field)) {
            check?.(field);
            cache.set(field,readField(field,fm,fail,statusLabel));
        }
        return cache.get(field);
    };

    const stack: {parent:boolean; present:boolean; alternate:boolean}[] = [];
    let active = true, output = '', shape = '', count = 0, comment = '';
    const insertions: Span[] = [];
    const append = (piece:string, substitution = false) => {
        if (!active) return;
        if (output.length + piece.length > maximum) fail('Shorten the expanded Movie writing to 64 KB.');
        if (substitution && piece) insertions.push({start:output.length, end:output.length + piece.length});
        output += piece;
        shape += substitution && piece ? '\0' : piece;
    };
    const state = inspectMarkdown(source, (line, offset, protectedLine) => {
        row++;
        column = 0;
        const nl = source.startsWith('\r\n',offset + line.length) ? '\r\n'
            : source[offset + line.length] === '\n' ? '\n' : '';
        if (unsafe.test(line) || /\r|\0/u.test(line)) fail(unsafeText);
        if (protectedLine && !comment || /^ {0,3}(?:`{3,}|~{3,})/u.test(line)) {
            append(line + nl);
            return;
        }
        if (/^(?:[ \t]*>)+[ \t]*(?:`{3,}|~{3,})/u.test(line))
            fail('Move the fenced code example outside the blockquote.');
        const token = /\\\\|\\\{\{|\\`|\{\{|\}\}|`+|<!--|%%|\$\$/gu;
        if (!comment && !token.test(line)) {
            append(line + nl);
            return;
        }
        token.lastIndex = 0;
        // Index matching backtick runs once. Never expand a field inside a
        // possible continuation of a code span on another physical line.
        const ends = new Map<number,number>(), next = new Map<number,number>();
        for (const run of [...line.matchAll(/`+/gu)].reverse()) {
            const width = run[0].length, end = next.get(width);
            if (end !== undefined) ends.set(run.index,end);
            next.set(width,run.index + width);
        }
        let start = 0, checked = 0, inWiki = false, inLink = false, inUrl = false;
        const referenceEnd = /^\s*\[[^\]]+\]:/u.exec(line)?.[0].length ?? Infinity;
        while (token.lastIndex < line.length) {
            if (comment) {
                const end = line.indexOf(comment,token.lastIndex);
                if (end < 0) break;
                token.lastIndex = end + comment.length;
                comment = '';
                continue;
            }
            const match = token.exec(line);
            if (!match) break;
            column = match.index;
            const op = match[0];
            if (op.startsWith('`')) {
                token.lastIndex = ends.get(column) ?? fail('Close inline code on the same line or use a fenced example.');
                continue;
            }
            if (op === '<!--' || op === '%%' || op === '$$') {
                comment = op === '<!--' ? '-->' : op;
                continue;
            }
            if (op === '\\{{') {
                const end = line.indexOf('}}',token.lastIndex);
                if (end >= 0) token.lastIndex = end+2;
                continue;
            }
            if (op === '}}') fail('Remove extra closing braces or put the example in code.');
            if (op !== '{{') continue;
            if (++count > 512) fail('Use at most 512 Movie template tags.');
            const end = line.indexOf('}}',token.lastIndex);
            if (end < 0 || end-token.lastIndex > 512) fail('Close this field with }} on the same line, within 512 characters.');
            const body = line.slice(token.lastIndex,end).trim();
            token.lastIndex = end+2;
            const standalone = !start && !line.slice(0,column).trim() && !line.slice(end+2).trim();
            const conditional = /^#if\s+([\w.]+)$/u.exec(body);
            const control = conditional || body === 'else' || body === '/if';
            if (!standalone || !control) append(line.slice(start,column));
            start = end+2;
            if (conditional) {
                if (stack.length >= 16) fail('Nest at most 16 conditions.');
                const present = read(lookup(conditional[1])) !== undefined;
                stack.push({parent:active,present,alternate:false});
                active = active && present;
            } else if (body === 'else') {
                const frame = stack.at(-1);
                if (!frame || frame.alternate) return fail('Use one else inside an open if.');
                frame.alternate = true;
                active = frame.parent && !frame.present;
            } else if (body === '/if') {
                active = stack.pop()?.parent ?? fail('Open a condition with {{#if title}} first.');
            } else {
                // Each chunk starts at the previous opening braces, so a
                // delimiter cannot span chunks. Include earlier tag text just
                // as a full prefix check would. Look ahead for overlapping ]](.
                const chunk = line.slice(checked,column);
                checked = column;
                for (const mark of chunk.matchAll(/\[\[|\](?=\]|\s*\()|\)|https?:\/\/|www\.|\s+/giu)) {
                    const part = mark[0];
                    if (part === '[[') inWiki = true;
                    else if (part === ']') {
                        if (chunk[mark.index+1] === ']') inWiki = false;
                        else inLink = true;
                    } else if (part === ')') inLink = false;
                    else inUrl = !/^\s/u.test(part);
                }
                if (inWiki || inLink || column >= referenceEnd || inUrl)
                    fail('Insert this field as ordinary text outside link destinations.');
                const rendered = expression(body,lookup,read,standalone,active,fail);
                append(nl === '\r\n' ? rendered.replaceAll('\n',nl) : rendered,true);
            }
            if (standalone && control) return;
        }
        append(line.slice(start)+nl);
    });
    if (stack.length) fail('Close the condition with {{/if}}.');
    if (state.fence || state.closing || comment) fail('Close the Markdown example or comment.');
    if (unsafe.test(output) || output.includes('\0')) fail(unsafeText);
    checkLinks(shape,fail);
    checkLinks(output,fail);
    checkBareAddresses(output,insertions,fail,true);
    // Recheck destinations after control lines disappear, including split and
    // multiline links. Substitutions are opaque, not a second input language.
    let wiki = false, depth = 0;
    for (const mark of shape.matchAll(/\[\[|\]\]|\]\s*\(|[()\0]/gu)) {
        const part = mark[0];
        if (part === '[[') wiki = true;
        else if (part === ']]') wiki = false;
        else if (part.startsWith(']') || (part === '(' && depth)) depth++;
        else if (part === ')' && depth) depth--;
        else if (part === '\0' && (wiki || depth)) fail('Use fields outside link destinations.');
    }
    if (new TextEncoder().encode(output).length > maximum) fail('Shorten the expanded Movie writing to 64 KB.');
    return output.trim() ? output : '';
}
