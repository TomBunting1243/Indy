import {expect, it} from 'vitest';
import {bindDocumentDefaults, DocumentIssue} from '../src/document-defaults';
import {reconcileMarkdownGrade} from '../src/markdown-grade';
import {MediaCreationWriter} from '../src/media-creation';
import {preserveMediaFrontmatter, splitMediaFrontmatter} from '../src/media-frontmatter';
import {readMovieWriting, updateMovieWriting} from '../src/movie-custom-document';
import {readMovieValues} from '../src/movie-custom-properties';
import {bindMovieCustomization, defaultMovieCustomization, type MovieCustomization} from '../src/movie-customization';
import {planMovieFolderLog} from '../src/movie-folder-log-plan';
import {parseHistory} from '../src/movie-rewatch';
import {movieWritingSlot, movieWritingStamp} from '../src/movie-writing-marker';
import {writeQuickNote} from '../src/quick-note-text';
import {documentSlots, reviewBody, setReview} from '../src/review-order';
import {gradedFields} from '../src/title-grade';
import {createMockApp} from './obsidian-mock';

const first = '2026-12-18', second = '2026-12-25';
const values = {companions:['Sam','Jo'], tickets:0, subtitled:false, booked:'2026-12-12', seat:'007'};
const config: MovieCustomization = {
    ...defaultMovieCustomization(),
    after:'review',
    labels:{Queue:'Friday picks', Backlog:'Backlog', Index:'Index', Completed:'Seen'},
    template:'## Friday night\n\n{{ status.label }} · {{ rating | default:"ungraded" }}\nWith {{ field.companions | join:", " }}. Picked by {{ quick_note }}.',
    fields:[
        {id:'companions', key:'Watched with', type:'list', ask:true, show:true},
        {id:'tickets', key:'Tickets', type:'number', ask:true, show:true},
        {id:'subtitled', key:'Subtitled', type:'checkbox', ask:true, show:true},
        {id:'booked', key:'Booked on', type:'date', ask:true, show:true},
        {id:'seat', key:'Seat code', type:'text', ask:true, show:true},
    ],
};

function writingSection(source: string) {
    const {body} = splitMediaFrontmatter(source);
    const slots = documentSlots(body).filter(slot => slot.name === movieWritingSlot);
    expect(slots).toHaveLength(1);
    expect(body.split(movieWritingStamp)).toHaveLength(2);
    return body.slice(slots[0].start,slots[0].end);
}

it.each([true,false])('preserves a customized Movie through two viewings, a title grade, reviews and explicit refresh (plain=%s)',async plain=>{
    const {app,writes} = createMockApp();
    bindMovieCustomization(app,()=>config);
    bindDocumentDefaults(app,()=>undefined,()=>plain,()=>true);
    // Use Add's production preparation without opening the commit gate. All later
    // steps use the same pure postimage transforms as the corresponding writers.
    const writer = new MediaCreationWriter(app,'movie','production');
    const {path,content} = await writer.prepare({
        medium:'movie', metadata:{title:'The Night Crossing',overview:'The ferry heads home.',notes:'My notes.'},
        status:'Queue', queuePosition:3, today:first, details:{quickNote:'Sam'}, movieValues:values,
    });
    writer.dispose();
    expect(readMovieWriting(content)).toBe('## Friday night\n\nFriday picks · ungraded\nWith Sam, Jo. Picked by Sam.');
    const initial = writingSection(content);
    const manual = 'My notes.  \n[[Harbour|The view]] reminded me of home.\n\n<!-- keep this aside -->';
    const annotated = content.replace('My notes.',manual).replace('Tickets: 0','Tickets: 0 # paid with points');

    const watch = (before:string,date:string,rating:string,viewingNotes:string) => {
        const log = planMovieFolderLog(before,path,date);
        return reconcileMarkdownGrade(app,before,log.render({date,rating,viewingNotes}),!log.separateEvent);
    };
    const watched = watch(annotated,first,'B+','Opening night.');
    const reviewed = setReview(watched,'I liked the score.',path);
    const rewatched = watch(reviewed,second,'C','Second time.');
    const {fm,body} = splitMediaFrontmatter(rewatched);
    const grade = gradedFields(fm,{Rating:'B+',rating:undefined,kind:'movie'},'A','B+');
    const graded = reconcileMarkdownGrade(app,rewatched,preserveMediaFrontmatter(rewatched,grade,body),true);
    const revision = 'The score holds up.  \nSo does the ending.';
    const edited = writeQuickNote(setReview(graded,revision,path),'Jo');
    for (const source of [watched,reviewed,rewatched,graded,edited]) {
        expect(writingSection(source)).toBe(initial);
        expect(source).toContain(manual);
        expect(source).toContain('Tickets: 0 # paid with points');
        expect(readMovieValues(config,splitMediaFrontmatter(source).fm)).toEqual(values);
    }

    const refreshed = updateMovieWriting(config,edited);
    expect(readMovieWriting(refreshed)).toBe('## Friday night\n\nSeen · A\nWith Sam, Jo. Picked by Jo.');
    expect(refreshed).toBe(edited.replace(initial,writingSection(refreshed)));
    expect(updateMovieWriting(config,refreshed)).toBe(refreshed);
    expect(reviewBody(refreshed)).toBe(revision);
    expect(splitMediaFrontmatter(refreshed).fm).toMatchObject({Status:'Completed',Rating:'A',Rewatches:[second,first]});
    expect(parseHistory(refreshed)?.rows).toMatchObject([
        {date:second,rating:'C',notes:'Second time.'}, {date:first,rating:'B+',notes:'Opening night.'},
    ]);
    expect(refreshed.includes('**A** <!-- library-grade:v1 -->')).toBe(plain);
    const handwritten = refreshed.replace('Picked by Jo.','Picked by Jo. My own words.');
    const nextReview = setReview(handwritten,'The final cut.',path);
    expect(writingSection(nextReview)).toBe(writingSection(handwritten));
    expect(()=>updateMovieWriting(config,nextReview)).toThrow(DocumentIssue);
    expect(writes).toEqual([]);
});
