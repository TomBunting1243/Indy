import type {MetadataCache, TFile} from 'obsidian';
import type {Frontmatter, MediaRow} from './lens-index';
import type {SearchCredit} from './search-credits';
import {isScopedMovieNote} from './movie-note-eligibility';
import {tvImportSeriesIdentity} from './tv-import-scope';
import {movieSearchCredits} from './movie-search-credits';
import {tvSearchCredits} from './tv-search-credits';

const MAX_CREDIT_BYTES = 2 * 1024 * 1024;
interface CreditScan {
    current(): boolean;
    row(path: string): MediaRow | undefined;
    member(file: TFile): boolean;
    metadata: MetadataCache;
    frontmatter(file: TFile): Frontmatter;
    read(file: TFile): Promise<string | null>;
    results: Map<string, readonly SearchCredit[]>;
    now(): number;
    sliceMs: number;
    yieldSlice(): Promise<void>;
}

export async function scanCredits(medium: 'tv' | 'movie', batch: Set<string>, scan: CreditScan): Promise<void> {
    function candidate(path: string, {file, frontmatter}: MediaRow): boolean {
        if (file.path !== path || file.stat.size > MAX_CREDIT_BYTES || !scan.member(file)) return false;
        if (medium === 'movie' && (frontmatter.Type !== 'movie' || frontmatter['Movie Schema Version'] !== 1
            || !Array.isArray(frontmatter.Starring) || frontmatter.Starring.length !== 10)) return false;
        const headings = scan.metadata.getFileCache(file)?.headings;
        if (headings && !headings.some(h => h.level === 2 && h.heading === 'Credits')) return false;
        // The cache can already reflect a reclassification before its changed event.
        const live = scan.frontmatter(file);
        return medium === 'tv' ? !!tvImportSeriesIdentity(live, path) : isScopedMovieNote(live, path);
    }
    let start = scan.now();
    for (const path of batch) {
        if (!scan.current()) break;
        try {
            const row = scan.row(path);
            if (row && candidate(path, row)) {
                const text = await scan.read(row.file);
                if (text && text.length <= MAX_CREDIT_BYTES && scan.current() && scan.row(path) === row && candidate(path, row)) {
                    const result = medium === 'tv' ? tvSearchCredits(text) : movieSearchCredits(text, row.frontmatter);
                    if (result.length) scan.results.set(path, result);
                }
            }
        } catch {
            // An unreadable note remains searchable via metadata. Retry only on invalidation.
        }
        if (scan.now() - start >= scan.sliceMs && scan.current()) {
            await scan.yieldSlice();
            start = scan.now();
        }
    }
}
