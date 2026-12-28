import type {App, TFile} from 'obsidian';
import {expect, it} from 'vitest';
import {documentSlot} from '../src/document-layout';
import {movieWritingSlot, movieWritingStamp} from '../src/movie-writing-marker';
import {ProductionEdits} from '../src/production-edits';
import {saveQuickNote} from '../src/quick-note-modal';
import {readQuickNote, writeQuickNote} from '../src/quick-note-text';

const front = '\uFEFF---\nType: movie\nTickets: 0 # points\nStatus: Queue\n---\n';
const callout = '> [!quick-note] Quick note\n> Outside\n\n';
const heading = '## Quick note\n\nOutside\n\n';
// A handwritten change leaves the old ownership stamp in place.
const stamp = movieWritingStamp + '0123456789abcdef -->';
const writing = (text: string) => documentSlot(movieWritingSlot, text + '\n\n' + stamp) + '\n';
const examples = ['## Quick note\n\nMy own paragraph.  \n🍿', '> [!quick-note] Quick note\n> My own paragraph.  '];

it.each(examples)('never replaces writing when saving directly over a lone example %j', example => {
    const source = front + writing(example);
    expect(writeQuickNote(source, 'Saved')).toBe(front + callout.replace('Outside','Saved') + writing(example));
    expect(writeQuickNote(source, '')).toBe(source);
});

for (const nl of ['\n','\r\n']) for (const example of examples) {
    const lines = (source: string) => source.replace(/\n/gu, nl);
    const slot = writing(example);
    it.each(['', callout, heading])('keeps Movie writing out of Quick note with %j, ' + JSON.stringify([nl,example]), outer => {
        const source = lines(front + outer + slot);
        expect(readQuickNote(source).value).toBe(outer ? 'Outside' : '');
        const edited = writeQuickNote(source, 'Saved');
        expect(edited).toBe(lines(front + (outer || callout).replace('Outside','Saved') + slot));
        expect(readQuickNote(edited).value).toBe('Saved');
        expect(writeQuickNote(edited, 'Saved')).toBe(edited);
        const cleared = writeQuickNote(edited, '');
        expect(readQuickNote(cleared).value).toBe('');
        expect(cleared.endsWith(lines(slot))).toBe(true);
        expect(cleared.startsWith(lines(front))).toBe(true);
    });
}

it('refuses ambiguous Movie writing boundaries and conflicting real Quick notes', () => {
    const slot = writing(examples[0]);
    for (const body of [slot.replace('<!-- /folio-slot:', '<!-- missing:'), slot + slot, examples[0] + '\n' + stamp,
        callout + heading + writing('Personal.'), callout + callout + writing('Personal.')]) {
        expect(() => readQuickNote(front + body)).toThrow();
        expect(() => writeQuickNote(front + body, 'New')).toThrow();
    }
});

it('refuses stale Movie drafts and restores the exact edited writing with Undo', async () => {
    const before = front + callout + writing('Original.');
    const newer = before.replace('Original.', examples[1]);
    let current = newer, writes = 0;
    const file = {path:'Library/Movies/Pier.md', extension:'md'} as TFile;
    const app = {vault:{
        getFileByPath: () => file, read: async () => current,
        process: async (_file:TFile, change:(text:string)=>string) => {
            current = change(current);
            writes++;
            return current;
        },
    }} as unknown as App;
    const edits = new ProductionEdits(app, () => undefined);
    const save = (source:string) => saveQuickNote(app,file,'Pier',edits,'New',source);
    await expect(save(before)).rejects.toThrow();
    expect([current,writes]).toEqual([newer,0]);
    const undo = await save(newer) as () => Promise<void>;
    expect([current,writes]).toEqual([newer.replace('Outside','New'),1]);
    await undo();
    expect([current,writes]).toEqual([newer,2]);
});

const damaged = [stamp.replace('<!-- ', '<!--  '), stamp.replace('v1:', 'v2:'), '<!-- LIBRARY-MOVIE-WRITING -->'];
it.each(damaged)('refuses visible orphan or invalid ownership on read, save and clear for %s', marker => {
    for (const body of [
        '## Quick note\n\nMy personal writing.\n\n' + marker,
        callout + writing('Protected.').replace(stamp, marker),
        callout + writing('Protected.') + '\n' + marker,
        callout + writing('Protected.\n\n' + marker),
    ]) {
        const source = front + body;
        expect(() => writeQuickNote(source, 'New')).toThrow();
        expect(() => writeQuickNote(source, '')).toThrow();
        expect(() => readQuickNote(source)).toThrow();
    }
});

it.each([
    '~~~markdown\n' + stamp + '\n~~~',
    '```markdown\n' + writing(examples[0]) + '```',
    '    ' + stamp,
    'A literal `' + stamp + '` in prose.',
    '%%\n' + stamp + '\n%%',
])('ignores literal examples in a Book without changing their bytes %j', literal => {
    const source = front.replace('movie', 'book') + callout + '## Notes\n\n' + literal + '\n';
    expect(readQuickNote(source).value).toBe('Outside');
    expect(writeQuickNote(source, 'New')).toBe(source.replace('Outside', 'New'));
});

it('ignores a fenced marker beside a modified Movie slot and a later real Quick note', () => {
    const source = front + writing('🍿\n\n' + examples[0]) + '\n~~~md\n' + stamp + '\n~~~\n\n' + heading;
    expect(readQuickNote(source).value).toBe('Outside');
    expect(writeQuickNote(source, 'New')).toBe(source.replace('Outside', 'New'));
});
