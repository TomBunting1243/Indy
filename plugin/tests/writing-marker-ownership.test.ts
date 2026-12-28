import {expect, it} from 'vitest';
import {bindDocumentDefaults, DocumentIssue} from '../src/document-defaults';
import {reconcileMarkdownGrade} from '../src/markdown-grade';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {movieWritingSlot, movieWritingStamp} from '../src/movie-writing-marker';
import {titleMetadataPlan} from '../src/native-title-metadata';
import {createMockApp} from './obsidian-mock';

const stamp = movieWritingStamp + '0123456789abcdef -->';
const grade = '## Grade\n\n**A** <!-- library-grade:v1 -->';
const details = '## Details\n\n| Property | Value |\n| --- | --- |\n| Runtime (minutes) | 90 |';
const slot = (text: string) => '<!-- folio-slot:' + movieWritingSlot + ' -->\n\n' + text + '\n\n' + stamp
    + '\n\n<!-- /folio-slot:' + movieWritingSlot + ' -->';
const book = '---\nType: book\nRating: A\n---\n';
const movie = '---\nType: movie\nTitle: Harbor\ntmdb_id: 101\nMovie Schema Version: 1\nRuntime: 90\nPersonal: "Keep" # exact\n---\n';
const {app} = createMockApp();
bindDocumentDefaults(app,() => undefined,() => true,() => true);
const sync = (before: string) => titleMetadataPlan({...splitMediaFrontmatter(before), before, path:'Library/Movies/Harbor.md'},
    'movie',101,{id:101,title:'Harbor',runtime:120},'2026-12-26');

for (const nl of ['\n', '\r\n']) {
    const lines = (text: string) => text.replaceAll('\n',nl);
    for (const [caseName,writing] of [
        ['missing brackets',(text:string) => text + '\n\n' + stamp],
        ['missing stamp',(text:string) => slot(text).replace(stamp,'')],
        ['unknown version',(text:string) => text + '\n\n' + stamp.replace(':v1:',':v2:')],
    ] as const) {
        it('keeps a private Details table while refreshing Movie properties with ' + caseName + JSON.stringify(nl), () => {
            const body = lines(writing(details));
            const plan = sync(lines(movie) + body);
            const result = plan.documents[0].content;
            expect(splitMediaFrontmatter(result).body).toBe(body);
            expect(result).toContain('Personal: "Keep" # exact');
            expect(splitMediaFrontmatter(result).fm.Runtime).toBe(120);
            expect(plan.skipped).toContain('Runtime');
            expect(plan.synced).not.toContain('Runtime');
        });
        it('refuses to update or clear a copied Grade with ' + caseName + JSON.stringify(nl), () => {
            const before = lines(book + writing(grade));
            for (const rating of ['B','']) {
                expect(() => reconcileMarkdownGrade(app,before,before.replace('Rating: A','Rating: ' + rating),true)).toThrow(DocumentIssue);
            }
            expect(reconcileMarkdownGrade(app,before,before.replace('Type: book','Type: book # retained'))).toContain(lines(grade));
        });
    }

    it('keeps real Grade and Details edits outside personal writing and fenced examples ' + JSON.stringify(nl), () => {
        for (const tail of ['',slot('Personal changes.  '),'~~~md\n' + stamp + '\n~~~','~~~md\n' + slot(grade) + '\n~~~']) {
            const after = lines('\n\n## Notes\n\n' + tail);
            const before = lines(book + grade) + after;
            const rated = before.replace('Rating: A','Rating: B');
            expect(reconcileMarkdownGrade(app,before,rated,true)).toBe(rated.replace('**A**','**B**'));
            const plan = sync(lines(movie + details) + after);
            expect(splitMediaFrontmatter(plan.documents[0].content).body).toBe(lines(details.replace('90','120')) + after);
            expect(plan.synced).toContain('Runtime');
        }
    });
}
