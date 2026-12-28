import {expect,it} from 'vitest';
import {bindDocumentDefaults,DocumentIssue} from '../src/document-defaults';
import {saveTemplate} from '../src/document-actions';
import type LibraryPlugin from '../src/main';
import {DEFAULT_SETTINGS} from '../src/settings';
import {createMockApp} from './obsidian-mock';
import {arrangeExisting,documentSlot} from '../src/document-layout';
import {stockTemplate,wrapWriting} from '../src/document-template';
import {bindMediaCustomization,defaultCustomizationDraft,defaultTitleProfile,storedMediaCustomization,type TitleKind} from '../src/media-customization';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {
    canInsertTitleWriting, compileTitleCustomization, hasTitleWritingMarkers,
    insertTitleWriting, prepareNewTvNote, readTitleWriting, updateTitleWriting,
} from '../src/movie-custom-document';
import {movieWritingSlot,movieWritingStamp} from '../src/movie-writing-marker';
import {readQuickNote,writeQuickNote} from '../src/quick-note-text';
import {reviewBody,setReview} from '../src/review-order';

const roles = {
    movie:'movie', book:'book', game:'video game',
    'tv-show':'tv\nSeries: true', 'tv-season':'tv-season\nShow: Example\nSeason: 1/2',
    'tv-episode':'tv-episode\nSeason: 1\nEpisode: 2\nCode: S01E02\nShow: Example',
};
const header = (kind:TitleKind) => '\uFEFF---\nType: '+roles[kind]+'\nTitle: Harbor # original\n---\n';
const quick = '> [!quick-note] Quick note\n> Zoe\n\n';
const summary = '> [!summary]\n> Keep this plot.\n\n';
const notes = '## Notes\n\nKeep my notes.  \n<!-- preserve -->\n';
const review = '## Review\n\nAn old review.\n\n';
const profile = (kind:TitleKind,after='summary',template='About {{ title }}.') =>
    ({...defaultTitleProfile(kind),after,template});

it.each(Object.keys(roles) as TitleKind[])('adds and refreshes only one explicit %s section, preserving the original bytes',kind=>{
    const config = profile(kind);
    for (const nl of ['\n','\r\n']) {
        const source = (header(kind)+quick+summary+review+notes).replaceAll('\n',nl)+'An ending.  ';
        expect(hasTitleWritingMarkers(source)).toBe(false);
        expect(canInsertTitleWriting(config,source)).toBe(true);
        expect(()=>updateTitleWriting(config,source)).toThrow(DocumentIssue);
        const first = insertTitleWriting(config,source);
        const start = first.indexOf('<!-- folio-slot:'+movieWritingSlot);
        expect(start).toBe(source.indexOf('## Review'));
        expect(first.slice(0,start)+first.slice(first.indexOf('## Review'))).toBe(source);
        expect(readTitleWriting(kind,first)).toBe('About Harbor.');
        expect(hasTitleWritingMarkers(first)).toBe(true);
        expect(canInsertTitleWriting(config,first)).toBe(false);
        expect(()=>insertTitleWriting(config,first)).toThrow(DocumentIssue);
        const edit = writeQuickNote(setReview(first,'New review.','Harbor.md'),'Jo');
        const next = profile(kind,'notes','Next {{ title }}.');
        const updated = updateTitleWriting(next,edit);
        expect(readTitleWriting(kind,updated)).toBe('Next Harbor.');
        expect(updated.indexOf('Next Harbor.')).toBeLessThan(updated.indexOf('## Review'));
        expect(reviewBody(updated)).toBe('New review.');
        expect(readQuickNote(updated).value).toBe('Jo');
        expect(updated.endsWith('An ending.  ')).toBe(true);
        expect(updateTitleWriting(config,updated)).toBe(edit);
        const mine = first.replace('About Harbor.','My own words.');
        expect(()=>updateTitleWriting(next,mine)).toThrow(DocumentIssue);
        expect(()=>insertTitleWriting(config,mine)).toThrow(DocumentIssue);
    }
});

it.each(['book','game','tv-show','tv-season','tv-episode'] as const)('compiles %s using real layout rows in normal and plain Markdown',kind=>{
    const config = profile(kind,'review');
    const extra = kind === 'game' ? '## Playthroughs\n\n' : '';
    const raw = header(kind)+quick+summary+review+extra+notes;
    const layout = stockTemplate(kind)+'\n'+wrapWriting('## Journal\n\n{{ title }} stays literal.');
    for (const plain of [true,false]) {
        expect(compileTitleCustomization(defaultTitleProfile(kind),raw,undefined,plain)).toBe(raw);
        const created = compileTitleCustomization(config,raw,layout,plain);
        expect(readTitleWriting(kind,created)).toBe('About Harbor.');
        expect(created).toContain('{{ title }} stays literal.');
        expect(created.indexOf('An old review.')).toBeLessThan(created.indexOf('About Harbor.'));
        expect(created.indexOf('About Harbor.')).toBeLessThan(created.indexOf('## Notes'));
        expect(created.includes('```library')).toBe(!plain);
        expect(splitMediaFrontmatter(created).fm).toEqual(splitMediaFrontmatter(raw).fm);
        const arranged = arrangeExisting(kind,stockTemplate(kind),created);
        expect(readTitleWriting(kind,arranged)).toBe('About Harbor.');
        expect(reviewBody(arranged)).toBe('An old review.');
    }
});

it('accepts a single lead callout, real heading, empty opening and closed slotted review',()=>{
    for (const lead of [quick,'## Quick note\n\nMy thought.\n\n',summary,'## Summary\n\nMy plot.\n\n','Summary\n---\n\nA plot.\n\n','']) {
        const result = insertTitleWriting(profile('book'),header('book')+lead+review);
        expect(result.startsWith(header('book')+lead+'<!-- folio-slot:')).toBe(true);
    }
    const existing = documentSlot('review',review.trim());
    const result = insertTitleWriting(profile('book','review'),header('book')+existing+'\n\n'+notes);
    expect(result).toContain(existing+'\n\n<!-- folio-slot:'+movieWritingSlot);
    const empty = header('book').trimEnd();
    expect(insertTitleWriting(profile('book'),empty).startsWith(empty+'\n')).toBe(true);
});

it('refuses an ambiguous or hidden position, unclosed Markdown and partial ownership evidence',()=>{
    const config = profile('book');
    for (const body of [
        'Untitled personal prose.\n\n'+notes, summary+summary, summary+'## Summary\n\nOther.',
        '## Summary\n\nPlot.\n\n## Summary\n\nOther.', '<div>\n\n## Summary\n\nText.\n\n</div>',
        quick+'~~~md\n'+summary,quick+'%%\n'+review,review+movieWritingStamp+'broken -->',
        notes+'<!-- library-movie-writing :v2:broken -->',notes+'~~~md\n'+movieWritingSlot+'\n~~~\n',
        notes+'<!-- /folio-slot:review -->',notes+'<!-- folio-slot:'+movieWritingSlot+' -->',
    ]) {
        const source = header('book')+body;
        expect(canInsertTitleWriting(config,source),body).toBe(false);
        expect(()=>insertTitleWriting(config,source)).toThrow(DocumentIssue);
    }
    expect(()=>insertTitleWriting(profile('book','notes'),header('book')+review)).toThrow(DocumentIssue);
    expect(()=>insertTitleWriting(config,header('game')+notes)).toThrow(DocumentIssue);
});

it.each([
    ['game','## Playthroughs'],['game','> [!warning|no-icon] Playthrough 1'],
    ['book','### Rereads'],['book','Rereads\n---'],['book','| Date | Grade | Notes |\n| --- | --- | --- |'],
    ['tv-season','### Episode 2: Harbor'],['tv-show','### Season 2'],['tv-episode','## Grade'],
] as const)('rejects %s writing that impersonates a managed section (%#)',(kind,text)=>{
    const config = profile(kind,'summary',text);
    const source = header(kind)+quick+summary+review;
    expect(()=>insertTitleWriting(config,source)).toThrow(DocumentIssue);
    expect(()=>compileTitleCustomization(config,source,undefined,true)).toThrow(DocumentIssue);
});

it.each(['tv-show','tv-season'] as const)('uses the active %s template without a layout, preserving guide rows and detached defaults',kind=>{
    const {app} = createMockApp();
    const draft = defaultCustomizationDraft();
    const season = kind==='tv-season';
    const anchor = season ? 'episodes' : 'seasons';
    const guide = season ? '## Episodes\n\n### Episode 1: On shore' : '## Seasons\n\n### Season 1';
    const source = header(kind)+quick+summary+guide+'\n\n> [!success] **Keep me**\n\n## Supporting Material\n';
    const path = season ? 'Harbor (Season 1).md' : 'Harbor.md';
    expect(prepareNewTvNote(app,path,source)).toBe(source);
    Object.assign(draft.profiles[kind],{template:'With {{ quick_note }}',after:anchor});
    const settings = {...DEFAULT_SETTINGS,mediaCustomization:storedMediaCustomization(draft)};
    const unbind = bindMediaCustomization(app,()=>settings);
    const detach = bindDocumentDefaults(app,()=>undefined,()=>true,()=>false);
    try {
        const compiled = prepareNewTvNote(app,path,source);
        expect(readTitleWriting(kind,compiled,path)).toBe('With Zoe');
        expect(compiled).toContain(guide+'\n\n> [!success] **Keep me**');
        expect(compiled.indexOf('With Zoe')).toBeGreaterThan(compiled.indexOf('Keep me'));
        expect(compiled.indexOf('With Zoe')).toBeLessThan(compiled.indexOf('## Supporting Material'));
        expect(compiled).not.toContain('```library');
    } finally {unbind();detach();}
    expect(prepareNewTvNote(app,path,source)).toBe(source);
});

it.each(['book','game','tv-show','tv-season','tv-episode'] as const)('rejects removal of an active %s placement before an Arrange save',async kind=>{
    const draft = defaultCustomizationDraft();
    Object.assign(draft.profiles[kind],{template:'A prompt.',after:'credits'});
    const plugin = {settings:{...DEFAULT_SETTINGS,mediaCustomization:storedMediaCustomization(draft)}} as LibraryPlugin;
    await expect(saveTemplate(plugin,kind,stockTemplate(kind).replace('{{ block:credits }}',''),undefined))
        .rejects.toThrow(/position/u);
});
