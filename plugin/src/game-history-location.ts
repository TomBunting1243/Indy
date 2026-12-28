import {inspectMarkdown} from './markdown-regions';
import {maskMovieWriting} from './movie-writing-mask';
import {reviewHeadings} from './review-order';

export const START='<!-- folio-game-history: begin -->',END='<!-- folio-game-history: end -->';

// Both the first insertion and all later replacements must own a visible section.
export function historyLocation(source: string, allowSource = false) {
    const body = maskMovieWriting(source);
    // A later, unfinished example is harmless when the real section precedes it.
    // Check the final location too so appending inside that example can never pass.
    const sections = reviewHeadings(body, false, 2, false).filter(h => h.level === 2 && /^Playthroughs$/iu.test(h.title));
    const refuse = () => {throw new Error('The playthrough table needs review.');};
    if (sections.length > 1) refuse();
    const section = sections[0];
    const a = body.indexOf(START), b = body.indexOf(END);
    if (a < 0 && b < 0) return {section, visible: body};
    if (!section || a < section.after || b < a || b + END.length > section.end
        || body.indexOf(START, a + 1) >= 0 || body.indexOf(END, b + 1) >= 0) refuse();
    let found = 0;
    inspectMarkdown(body, (text, at, hidden) => {
        if (!hidden && ((at === a && text === START) || (at === b && text === END))) found++;
    });
    // Never splice across a writing slot, even when both table markers are outside it.
    if (found !== 2 || source.slice(a, b) !== body.slice(a, b)) refuse();
    // Reading old tables is lossless. Replacing one with seven columns would drop Source.
    if (!allowSource && /^\s*\|\s*Playthrough\s*\|/u.test(body.slice(a + START.length, b))) {
        throw new Error('This playthrough table has a Source column. Preserve it before converting the table.');
    }
    return {section, visible: body, old: {start: a, end: b + END.length}};
}

// Splice the original bytes, never the text used for discovery. The caller
// supplies a validated table, so the insertion offset also locates its end.
export function placeGameHistory(body: string, table: string, nl: string, {old, section}: ReturnType<typeof historyLocation>) {
    const at = old?.start ?? section?.after ?? body.length;
    const prefix = old ? '' : section ? nl : nl + nl + '## Playthroughs' + nl + nl;
    const result = body.slice(0, at) + prefix + table + (old ? '' : nl) + body.slice(old?.end ?? at);
    return {body: result, end: at + prefix.length + table.length};
}
