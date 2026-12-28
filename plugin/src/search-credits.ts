import {names} from './dashboard-media-core';
import type {LibrarySchemaRow, Medium} from './media-lens-schemas';

export type SearchCredit = {
    name: string;
    role: 'Director' | 'Writer' | 'Starring' | 'Created By' | 'Author' | 'Developer';
};

/** Local search only. Keep each role distinct even when the same person has several credits. */
export function searchCredits(medium: Medium, row: LibrarySchemaRow): SearchCredit[] {
    const fm = row.frontmatter ?? {};
    const credits: SearchCredit[] = [];
    const seen = new Set<string>();
    function add(role: SearchCredit['role'], name: string) {
        if (!name || /^(?:n\/a|unknown)$/iu.test(name)) return;
        const key = role + ':' + name.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        credits.push({role, name});
    }
    function stored(role: SearchCredit['role'], value: unknown) {
        // Preserve commas in list entries and wiki aliases. Only scalar lists split on commas.
        const strings = Array.isArray(value) ? value.filter(entry => typeof entry === 'string') : value;
        if (typeof strings !== 'string' && !Array.isArray(strings)) return;
        for (const name of names(strings)) add(role, name);
    }
    switch (medium) {
        case 'movie':
            stored('Director', fm.Director ?? row.director);
            stored('Writer', fm.Writer);
            stored('Starring', fm.Starring);
            for (const {role, name} of row.bodyCredits ?? []) {
                if (role === 'Starring') add(role, name);
            }
            break;
        case 'tv':
            stored('Created By', fm['Created By']);
            stored('Director', fm.Director);
            stored('Writer', fm.Writer);
            stored('Starring', fm.Starring);
            for (const {role, name} of row.bodyCredits ?? []) {
                if (role === 'Created By' || role === 'Director' || role === 'Writer' || role === 'Starring') add(role, name);
            }
            break;
        case 'book':
            stored('Author', fm.Author ?? fm.Authors);
            break;
        case 'game':
            // A scalar studio can include a comma, just as in the developer filter.
            stored('Developer', typeof fm.Developer === 'string' ? [fm.Developer] : fm.Developer);
            break;
    }
    return credits;
}
