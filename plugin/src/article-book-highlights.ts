import type {highlightNotesIn} from './highlights-model';
import type {Highlight} from './slotbox-note';

export type DeepReadonly<T> = T extends readonly (infer Item)[] ? readonly DeepReadonly<Item>[] : T extends object ? {readonly [Key in keyof T]: DeepReadonly<T[Key]>} : T;
export type SourceAnnotation = DeepReadonly<ReturnType<typeof highlightNotesIn>[number]>;
export interface HighlightAnnotations {
    readonly highlight: Readonly<Highlight>;
    readonly notes: readonly SourceAnnotation[];
}
export interface ArticleBookHighlights {
    /** The exact highlight notes, in source order; no note words are reconstructed. */
    readonly notes: readonly SourceAnnotation[];
    /** Every supplied highlight, including those without a personal note. */
    readonly all: readonly HighlightAnnotations[];
    /** Preserve entries the existing parser cannot attach to a supplied highlight. */
    readonly unmatchedNotes: readonly SourceAnnotation[];
}

/** Pure preparation from the existing render/parser outputs. No reads, scan, cache or mount. */
export function prepareArticleBookHighlights(highlights: readonly Highlight[], notes: readonly SourceAnnotation[]): ArticleBookHighlights {
    const byLine = new Map<number, HighlightAnnotations>();
    const all = highlights.map(highlight => {
        const row: {highlight: Readonly<Highlight>; notes: readonly SourceAnnotation[]} = {highlight, notes: []};
        byLine.set(highlight.lineStart, row);
        return row;
    });
    const attached = new Map<HighlightAnnotations, SourceAnnotation[]>();
    const unmatchedNotes: SourceAnnotation[] = [];
    for (const note of notes) {
        const original = note.highlight;
        const row = original ? byLine.get(original.lineStart) : undefined;
        // Equal quotes/Reader IDs can occur twice in one note. Source positions, plus
        // the original quote, keep Make a note attached to its own supplied highlight.
        if (!original || !row || row.highlight.lineEnd !== original.lineEnd || row.highlight.quote !== original.quote) {
            unmatchedNotes.push(note);
            continue;
        }
        let entries = attached.get(row);
        if (!entries) attached.set(row, entries = []);
        entries.push(note);
    }
    for (const row of all) row.notes = attached.get(row) ?? [];
    return {notes, all, unmatchedNotes};
}
