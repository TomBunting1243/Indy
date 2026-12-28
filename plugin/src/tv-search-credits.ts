import {inspectMarkdown} from './markdown-regions';
import type {SearchCredit} from './search-credits';

const jobs = new Map<string, SearchCredit['role']>([
    ['Director', 'Director'], ['Writer', 'Writer'], ['Screenplay', 'Writer'],
    ['Story', 'Writer'], ['Teleplay', 'Writer'], ['Creator', 'Created By'],
]);

// One saved person per row. Never fall back to indexing a malformed link or its destination.
function personName(value: string) {
    const tmdb = /^\[([^[\]]+)\]\(https:\/\/www\.themoviedb\.org\/person\/[1-9]\d*\)$/u.exec(value);
    const wiki = /^\[\[([^[\]|:]+)(?:\|([^[\]|]+))?\]\]$/u.exec(value);
    const name = (tmdb?.[1] ?? wiki?.[2] ?? wiki?.[1].split('/').pop() ?? value).trim();
    if (!/\p{L}/u.test(name) || /[^\p{L}\p{M}\p{N} .,'’ʼ·・\-‐‑]/u.test(name)
        || /^(?:unknown|none|tba|tbd|null|not available|no (?:cast|production) data available\.?)$/iu.test(name)
        || /(?:^|\s)www\.|\.(?:com|org|net|io)$/iu.test(name)) return;
    return name;
}

/** Caller scopes reads to show notes. Only the two generated credit subsections own rows. */
export function tvSearchCredits(text: string): SearchCredit[] {
    if (!text.includes('## Credits')) return [];
    const header = /^\uFEFF?---[ \t]*\r?\n/u.exec(text);
    if (header) {
        const end = /^---[ \t]*\r?$/gmu;
        end.lastIndex = header[0].length;
        if (!end.exec(text)) return [];
        text = text.slice(end.lastIndex);
    }

    const credits = new Map<string, SearchCredit>();
    const seen = new Set<string>();
    let inside = false, section = '', ambiguous = false;
    inspectMarkdown(text, (line, _at, hidden) => {
        if (hidden || ambiguous) return;
        const heading = /^ {0,3}(#{1,6})(?:[ \t]|$)/u.exec(line);
        if (heading || /^ {0,3}(?:=+|-+)[ \t]*$/u.test(line)) {
            section = '';
            const title = line.trimEnd();
            if (!heading || heading[1].length <= 2) inside = title === '## Credits';
            else if (inside && (title === '### Cast' || title === '### Production')) section = title;
            else return;
            if (inside) {
                ambiguous = seen.has(title);
                seen.add(title);
            }
            return;
        }
        if (!section || line.length > 1024) return;
        const cast = section === '### Cast';
        const row = (cast ? /^\*\*([^*]+)\*\*: (.+)$/u : /^\*\*([^*]+):\*\* (.+)$/u).exec(line.trimEnd());
        if (!row || !row[1].trim() || /[<>\x60]|%%|\$\$/u.test(row[1])) return;
        const role = cast ? 'Starring' : jobs.get(row[1]);
        if (!role) return;
        const name = personName(row[2].trim());
        if (!name) return;
        const key = role + ':' + name.toLowerCase();
        if (!credits.has(key)) credits.set(key, {name, role});
    }, {standaloneDollar: true, standaloneDetailsClose: true});
    return ambiguous ? [] : [...credits.values()];
}
