import {inspectMarkdown} from './markdown-regions';
import type {SearchCredit} from './search-credits';

function displayedName(value: unknown) {
    if (typeof value !== 'string') return;
    const link = /^\[\[([^|[\]:]+)(?:\|([^|[\]]+))?\]\]$/u.exec(value);
    return link ? link[2] ?? link[1].split('/').pop() : value;
}

// The writer puts a plain list directly under Credits → Cast. Require the
// complete property prefix before trusting any additional names in that list.
export function movieSearchCredits(text: string, frontmatter: Record<string, unknown>): SearchCredit[] {
    const starring: unknown = frontmatter.Starring;
    if (frontmatter.Type !== 'movie' || frontmatter['Movie Schema Version'] !== 1
        || !Array.isArray(starring) || starring.length !== 10 || !text.includes('## Credits')) return [];
    const header = /^\uFEFF?---[ \t]*\r?\n/u.exec(text);
    if (header) {
        const end = /^---[ \t]*\r?$/gmu;
        end.lastIndex = header[0].length;
        if (!end.exec(text)) return [];
        text = text.slice(end.lastIndex);
    }

    const extras: SearchCredit[] = [];
    const seen = new Set<string>();
    let credits = false, cast = false, finished = false, gap = false, invalid = false, count = 0;
    inspectMarkdown(text, (line, _at, hidden) => {
        if (invalid) return;
        if (hidden) {
            if (credits && !finished) invalid = true;
            return;
        }
        if (/^\s*##\s+Credits(?:\s+#+)?\s*$/iu.test(line)) {
            invalid = credits || line !== '## Credits';
            credits = true;
            return;
        }
        if (/^\s*###\s+Cast\b/iu.test(line)) {
            invalid = !credits || cast || line !== '### Cast';
            cast = true;
            return;
        }
        if (!credits || finished) return;
        if (!line.trim()) {
            gap = count > 0;
            return;
        }
        if (!cast) { invalid = true; return; }
        if (/^(?:#{1,2} .+|### (?:Crew|Companies))$/u.test(line)) { finished = true; return; }
        if (gap || !line.startsWith('- ') || /[[\]*_`<>|\\~^$\t]|#(?!\d+\b)|%%|==|:\/\//u.test(line)) {
            invalid = true;
            return;
        }
        const [name, character, extra] = line.slice(2).split(' · ');
        if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,'’ʼ・‐‑-]*$/u.test(name) || !/\p{L}/u.test(name)
            || (/\p{L}{2}\.$/u.test(name) && !/\b(?:Jr|Sr)\.$/iu.test(name))
            || name !== name.trim() || /(?:^| )www\.|\.[a-z]{2,}(?: |$)|^(?:unknown|none|null|tba|tbd)$/iu.test(name)
            || extra !== undefined || (character !== undefined && (!character || character !== character.trim() || character.includes('·')))
            || (count < 10 && displayedName(starring[count]) !== name)) {
            invalid = true;
            return;
        }
        const key = name.toLowerCase();
        if (count >= 10 && !seen.has(key)) extras.push({role: 'Starring', name});
        seen.add(key);
        count++;
    }, {standaloneDollar: true, standaloneDetailsClose: true});
    return invalid ? [] : extras;
}
