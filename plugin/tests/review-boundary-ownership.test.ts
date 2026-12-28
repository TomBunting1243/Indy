import {describe,expect,it} from 'vitest';
import {stockTemplate} from '../src/document-template';
import {arrangeExisting} from '../src/document-layout';
import {readQuickNote,writeQuickNote} from '../src/quick-note-text';
import {appendReview,reviewBody,setReview} from '../src/review-order';
import {tvReviewBody} from '../src/tv-writer-core';
import {insertTitleWriting} from '../src/movie-custom-document';
import {defaultTitleProfile} from '../src/media-customization';
import {movieWritingSlot} from '../src/movie-writing-marker';

const header = '---\nType: movie\nTitle: Arrival\nReview Added: true\n---\n';
const path = 'Arrival.md';
const template = stockTemplate('movie');

describe.each(['\n','\r\n'])('Review boundaries with %j', nl => {
    const lines = (s: string) => s.replace(/\n/gu,nl);
    it.each(['> [!summary|custom] Summary','  > [!Summary|color:blue]+ Plot','> [!quick-note|custom]- Private'])(
        'preserves %s and the whole suffix on replacement, append and clear', title => {
        const suffix = lines(title + '\n> Keep.\n\nAdjacent prose.  \n\n## Notes\nMine.\n');
        const body = lines('## Review\n\nOld.\n\n') + suffix;
        const before = lines(header) + body;
        expect(reviewBody(before)).toBe('Old.');
        expect(setReview(before,'New.',path)).toBe(before.replace('Old.','New.'));
        expect(setReview(before,'',path)).toBe(lines(header+'## Review\n\n') + suffix);
        expect(appendReview(before,'New.')).toBe(before.replace('Old.',lines('Old.\n\nNew.')));
        const tv = lines('## Review\nOld.\n\n') + suffix;
        expect(tvReviewBody(tv,'New.')).toBe(tv.replace('Old.','New.'));
        expect(tvReviewBody(tv,'')).toContain(suffix);
        expect(()=>arrangeExisting('movie',template,before)).toThrow();
    });
    it.each(['| Header |\n| --- |\n| Keep |','| Left\n| :---\n| Keep','Right |\n---: |\nKeep |','A | B\n--- | ---\nKeep | Me'])(
        'refuses to replace or clear an unscoped table %s', table => {
        const body = lines('## Review\n\nOld.\n\n'+table+'\n\n## Notes\nMine.');
        for (const value of ['New.','']) {
            expect(()=>setReview(lines(header)+body,value,path)).toThrow('Review section needs review');
            expect(()=>tvReviewBody(body,value)).toThrow('Review section needs review');
        }
    });
    it('leaves literal examples editable inside a review', () => {
        const text = lines('```md\n> [!summary|custom] Sample\n| Header |\n| --- |\n```');
        const before = lines(header+'## Review\n\n') + text + lines('\n\n## Notes\nMine.');
        expect(reviewBody(before)).toBe(text);
        expect(setReview(before,'New.',path)).toBe(before.replace(text,'New.'));
    });
});

it('recognizes a custom Summary as a boundary for a legacy Quick note heading', () => {
    const before = header+'## Quick note\n\nMy note.\n\n> [!summary|custom] Plot\n> Keep.\n\n## Review\nOld.';
    expect(readQuickNote(before).value).toBe('My note.');
    expect(writeQuickNote(before,'New.')).toContain('> [!summary|custom] Plot\n> Keep.\n\n## Review\nOld.');
});

it.each(['summary','quick-note'])('preserves %s metadata and refuses a visibility change it cannot own', name => {
    const callout = '> [!'+name+'|user-theme] Custom\n> My words.';
    const before = header+callout+'\n\n## Review\nOld.\n';
    const hidden = template.replace('{{ block:'+name+' }}','{{ block:'+name+' hidden }}');
    expect(hidden).not.toBe(template);
    expect(arrangeExisting('movie',template,before)).toContain(callout);
    expect(()=>arrangeExisting('movie',hidden,before)).toThrow();
});

it.each(['\n','\r\n'])('refuses an orphaned Movie writing comment in Review but preserves fenced examples (%j)',nl=>{
    const lines = (s:string)=>s.replaceAll('\n',nl);
    const stamp = '<!-- library-movie-writing:v1:0123456789abcdef -->';
    for (const marker of [stamp,'  <!-- Library-Movie-Writing:v2:broken -->']) {
        const before = lines(header+'## Review\n\nOld.\n\nMy handwritten prompt.\n\n'+marker+'\n\n## Notes\nKeep.');
        expect(()=>setReview(before,'New.',path)).toThrow('Review section needs review');
        expect(()=>setReview(before,'',path)).toThrow('Review section needs review');
        expect(()=>appendReview(before,'New.')).toThrow('Review section needs review');
    }
    const example = lines('~~~md\n'+stamp+'\n~~~');
    const literal = lines(header+'## Review\n\n')+example+lines('\n\n## Notes\nKeep.');
    expect(setReview(literal,'New.',path)).toBe(literal.replace(example,'New.'));
});

it.each(['\n','\r\n'])('protects writing with a later heading beyond the apparent Review (%j)',nl=>{
    const lines = (s:string)=>s.replaceAll('\n',nl);
    const original = lines(header+'## Review\n\nOld.\n\n## Notes\nKeep.');
    const profile = {...defaultTitleProfile('movie'),after:'review',template:'Personal lead.\n\n## My section\n\nTail.'};
    const note = insertTitleWriting(profile,original);
    const edited = note.replace('Personal lead.','Handwritten lead.');
    const orphan = note.replace('<!-- folio-slot:'+movieWritingSlot+' -->','').replace('<!-- /folio-slot:'+movieWritingSlot+' -->','');
    const body = (text:string)=>text.slice(lines(header).length);
    expect(setReview(edited,'New.',path)).toBe(edited.replace('Old.','New.'));
    expect(tvReviewBody(body(edited),'New.')).toBe(body(edited).replace('Old.','New.'));
    for (const value of ['New.','']) {
        expect(()=>setReview(orphan,value,path)).toThrow('Review section needs review');
        expect(()=>tvReviewBody(body(orphan),value)).toThrow('Review section needs review');
    }
    expect(()=>appendReview(orphan,'New.')).toThrow('Review section needs review');
    const example = lines('\n\n## Examples\n\n~~~md\n<!-- library-movie-writing:v1:0123456789abcdef -->\n~~~\n\nUse `<!-- library-movie-writing:v1:example -->`.');
    expect(setReview(original+example,'New.',path)).toBe(original.replace('Old.','New.')+example);
});
