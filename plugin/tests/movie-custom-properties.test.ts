import {describe, expect, it, vi} from 'vitest';
import * as obsidian from 'obsidian';
import {DocumentIssue} from '../src/document-defaults';
import {preserveMediaFrontmatter, splitMediaFrontmatter} from '../src/media-frontmatter';
import {defaultMovieCustomization, type MovieCustomization, type MovieField, type MovieValues} from '../src/movie-customization';
import {applyMovieValues, movieFieldText, parseMovieValue, readMovieValues} from '../src/movie-custom-properties';

const name: MovieField = {id:'watched_with', key:'Watched with', type:'text', ask:true, show:true};
const seats: MovieField = {...name, id:'seats', key:'Seats', type:'number'};
const invited: MovieField = {...name, id:'invited', key:'Invited', type:'checkbox'};
const outing: MovieField = {...name, id:'outing', key:'Outing', type:'date'};
const guests: MovieField = {...name, id:'guests', key:'Other guests', type:'list'};
const config: MovieCustomization = {...defaultMovieCustomization(), fields:[name, seats, invited, outing, guests]};
const note = '---\nType: movie\nTitle: Friday night\nStatus: Queue\n---\n# My Friday\n\nI kept this.  \n';
const add = (line:string) => note.replace('Status: Queue', 'Status: Queue\n' + line);

describe('Movie answers', () => {
    it('distinguishes blanks from typed zero, false and text with leading zeroes', () => {
        for (const field of config.fields) expect(parseMovieValue(field, '  ')).toBeUndefined();
        expect(movieFieldText(undefined)).toBe('');
        expect(parseMovieValue(name, ' 007 ')).toBe('007');
        expect(parseMovieValue(seats, '0')).toBe(0);
        expect(parseMovieValue(seats, ' -.75 ')).toBe(-0.75);
        expect(parseMovieValue(seats, '3e-7')).toBe(3e-7);
        expect(parseMovieValue(invited, 'false')).toBe(false);
        expect(parseMovieValue(invited, 'true')).toBe(true);
        expect(parseMovieValue(outing, '2024-02-29')).toBe('2024-02-29');
        expect(movieFieldText(false)).toBe('false');
        expect(movieFieldText(0)).toBe('0');
    });

    it('round-trips existing names containing commas, quotes and spaces', () => {
        const items = ['Sam', 'Lee, Jo', '"Friday"', ' Alex ', '[[Doe, J|J]]'];
        expect(parseMovieValue(guests, 'Sam, "Lee, Jo"')).toEqual(items.slice(0,2));
        expect(parseMovieValue(guests, movieFieldText(items))).toEqual(items);
        expect(movieFieldText(['Sam', 'Jo'])).toBe('Sam, Jo');
    });

    it('rejects malformed text, lists, dates, numbers and booleans', () => {
        const cases: [MovieField, string[]][] = [
            [name, ['One\nStatus: Index', 'Two\r---', '<% tp.file.title %>']],
            [seats, ['1,234', 'five', 'Infinity', '0x10', '1e999', '-2e-999', '9007199254740993']],
            [invited, ['yes', '0']],
            [outing, ['2026-02-29', '2026-13-01', '0000-01-01', '2020-02', '2026-10-11T16:00:00Z']],
            [guests, [',', 'Jo,', 'Jo,,Sam', '"Jo', '"Jo"Sam', '""', 'Jo,<%tp%>']],
        ];
        for (const [field, inputs] of cases) {
            for (const raw of inputs) expect(() => parseMovieValue(field, raw)).toThrow(DocumentIssue);
        }
    });
});

describe('personal Movie YAML', () => {
    it('writes only supplied fields as native properties and leaves blanks out', () => {
        expect(applyMovieValues(note, config, {})).toBe(note);
        expect(applyMovieValues(note, config, {watched_with:'   ', guests:[]})).toBe(note);
        expect(applyMovieValues(note, config, {watched_with:'Sam'})).toBe(add('Watched with: Sam'));
        const answers:MovieValues = {
            watched_with:'007', seats:0, invited:false, outing:'2024-02-29',
            guests:['false', '007', 'Sam #1', 'Lee, Jo', '[[Jo]]', 'x: y'],
        };
        const created = applyMovieValues(note, config, answers);
        const {fm, body} = splitMediaFrontmatter(created);
        expect(fm).toEqual({
            Type:'movie', Title:'Friday night', Status:'Queue', 'Watched with':'007',
            Seats:0, Invited:false, Outing:'2024-02-29', 'Other guests':answers.guests,
        });
        expect(body).toBe(splitMediaFrontmatter(note).body);
        expect(readMovieValues(config, fm)).toEqual(answers);
        expect(applyMovieValues(created, config, answers)).toBe(created);
    });

    it('preserves BOM, CRLF, comments, unchanged pairs, block scalars and all prose byte for byte', () => {
        const original = '\uFEFF' + add([
            '# keep this note', 'Watched with: Sam # this stays', 'Seats: 0', 'Invited: false',
            'Other guests: ["Lee, Jo", "Sam"] # mine', 'Unknown: {a: 1, b: "foo # bar"}', 'Poem: |',
            '  # a line of the poem', '  ---', '  Last line', '# tail',
        ].join('\n')).replace(/\n/gu, '\r\n');
        const edited = applyMovieValues(original, config, {watched_with:'Jo'});
        expect(edited).toBe(original.replace('Watched with: Sam', 'Watched with: Jo'));
        expect(applyMovieValues(edited, config, {watched_with:'Jo'})).toBe(edited);
        expect(applyMovieValues(edited, config, {watched_with:'Sam'})).toBe(original);
    });

    it('omits blanks when reading and keeps comments when filling a blank or empty list', () => {
        const source = add('Watched with: # empty\nInvited: null\nSeats: ""\nOther guests: []');
        expect(readMovieValues(config, splitMediaFrontmatter(source).fm)).toEqual({});
        expect(applyMovieValues(source, config, {watched_with:'Sam'})).toBe(source.replace('with: #', 'with: Sam #'));
        expect(applyMovieValues(source, config, {guests:['Jo']})).toBe(source.replace('[]', '[Jo]'));
    });

    it('preserves single and double quotes, including quoted keys, through an edit', () => {
        const guest = {...config, fields:[{...name, id:'guest', key:'Guest'}]};
        const original = add("'Guest': 'Jo' # keep");
        expect(applyMovieValues(original, guest, {guest:'Sam'})).toBe(original.replace("'Jo'", "'Sam'"));
        const lines = [
            "'Watched with': 'Jo' # keep", '"Outing": "2024-01-01"', '"Seats": 2', "'Invited': true",
            '"Other guests": [Sam]', '# after', 'Unrelated: "Jo"',
        ];
        const crlf = (rows:string[]) => '\uFEFF' + add(rows.join('\n')).replace(/\n/gu, '\r\n');
        const values = {watched_with:"O’Neill's #1", outing:'2026-12-26', seats:0, invited:false, guests:['Alex']};
        const edited = applyMovieValues(crlf(lines), config, values);
        expect(edited).toBe(crlf([
            "'Watched with': 'O’Neill''s #1' # keep", '"Outing": "2026-12-26"', '"Seats": 0', "'Invited': false",
            '"Other guests": [Alex]', '# after', 'Unrelated: "Jo"',
        ]));
        expect(readMovieValues(config, splitMediaFrontmatter(edited).fm)).toEqual(values);
        expect(applyMovieValues(edited, config, values)).toBe(edited);
    });

    it('escapes double-quoted text and drops quotes only when a blank takes a native non-string value', () => {
        const source = add('Watched with: "Jo" # keep\n"Seats": ""\nInvited: \'\'');
        const values = {watched_with:'Jo "JJ" \\ Sam', seats:0, invited:false};
        const edited = applyMovieValues(source, config, values);
        expect(edited).toBe(add(`Watched with: ${JSON.stringify(values.watched_with)} # keep\n"Seats": 0\nInvited: false`));
        expect(readMovieValues(config, splitMediaFrontmatter(edited).fm)).toEqual(values);
    });

    it.each([
        ['anchor', 'Watched with: &guest Anne', 'Anne'],
        ['tag', 'Watched with: !!str Anne', 'Anne'],
        ['alias', 'Guest: &guest Anne\nWatched with: *guest # auto', 'Anne'],
        ['literal', 'Watched with: |-\n  Anne', 'Anne'],
        ['literal with final line break', 'Watched with: |\n  Anne', 'Anne\n'],
        ['literal with two lines', 'Watched with: |-\n  Anne\n  Lee', 'Anne\nLee'],
        ['folded', 'Watched with: >-\n  Anne\n  Lee', 'Anne Lee'],
        ['indented', 'Watched with:\n  Anne', 'Anne'],
        ['plain continuation', 'Watched with: Anne\n  Lee', 'Anne Lee'],
        ['quoted continuation', 'Watched with: "Anne\n  Lee"', 'Anne Lee'],
        ['single-quoted continuation', "Watched with: 'Anne\n  Lee'", 'Anne Lee'],
        ['escaped line break', 'Watched with: "An\\\n  ne"', 'Anne'],
    ])('refuses a changed %s without touching the same or unrelated value', (_kind, yaml, original) => {
        const source = '\uFEFF' + add(yaml + '\nSeats: 1').replace(/\n/gu, '\r\n');
        expect(applyMovieValues(source, config, {watched_with:original})).toBe(source);
        expect(applyMovieValues(source, config, {seats:2})).toBe(source.replace('Seats: 1', 'Seats: 2'));
        const update = () => applyMovieValues(source, config, {seats:2, watched_with:'Sam'});
        expect(update).toThrow(DocumentIssue);
        expect(update).toThrow('Edit this property in the note');
        expect(update).not.toThrow(/Anne|guest|Watched with/u);
    });

    it('refuses a tagged or anchored blank, including one about to become a typed property', () => {
        for (const [line, patch] of [
            ['Watched with: !!str # keep', {watched_with:'Sam'}],
            ['Watched with: &guest', {watched_with:'Sam'}],
            ['Watched with: &guest ""', {watched_with:'Sam'}],
            ['Seats: !!null null', {seats:2}],
            ['Invited: !!str ""', {invited:false}],
            ['Other guests: &names', {guests:['Sam']}],
            ['Guest: &guest null\nWatched with: *guest', {watched_with:'Sam'}],
        ] as [string, MovieValues][]) {
            expect(() => applyMovieValues(add(line), config, patch)).toThrow('Edit this property in the note');
            expect(applyMovieValues(add(line), config, {outing:'2026-12-26'})).toBe(add(line + '\nOuting: 2026-12-26'));
        }
    });

    it('refuses a targeted decorated key before the generic mapping error', () => {
        for (const key of ['&label Watched with', '!!str Watched with', '? Watched with\n']) {
            expect(() => applyMovieValues(add(key + ': Anne'), config, {watched_with:'Sam'})).toThrow('Edit this property in the note');
        }
    });

    it('changes only ordinary scalar tokens, keeping key spelling, spaces, quotes and comments', () => {
        const original = '\uFEFF' + add([
            '"Watched \\u0077ith"  :   "&guest # literal"    # keep',
            'Seats  :   1   # typed', "'Invited' :  true   ", 'Outing :    # optional',
        ].join('\n')).replace(/\n/gu, '\r\n');
        const values = {watched_with:'!!str Anne', seats:0, invited:false, outing:'2026-12-26'};
        const edited = applyMovieValues(original, config, values);
        expect(edited).toBe(original.replace('&guest # literal', '!!str Anne').replace('1   # typed','0   # typed')
            .replace('true   ', 'false   ').replace('    # optional', '    2026-12-26 # optional'));
        expect(readMovieValues(config, splitMediaFrontmatter(edited).fm)).toEqual(values);
    });

    it('keeps per-item quotes in a matching quoted flow or block sequence', () => {
        for (const list of [`"Other guests": ["Jo", 'Lee'] # keep`, `Other guests: # keep\n  - "Jo"\n  - 'Lee'`]) {
            const source = add(list);
            const values = {guests:['Sam, Jo', "O'Casey"]};
            const edited = applyMovieValues(source, config, values);
            expect(edited).toBe(source.replace('"Jo"', '"Sam, Jo"').replace("'Lee'", "'O''Casey'"));
            expect(readMovieValues(config, splitMediaFrontmatter(edited).fm)).toEqual(values);
        }
    });

    it('retains mixed flow style, typed strings, and the original tokens of moved or surviving names', () => {
        const guest = {...config, fields:[{...guests, key:'Guest'}]};
        const source = add('Guest: ["Jo", Sam] # keep');
        expect(applyMovieValues(source, guest, {guests:['Jo', 'Alex']})).toBe(source.replace('Sam', 'Alex'));
        expect(applyMovieValues(source, guest, {guests:['Lee', 'Sam']})).toBe(source.replace('"Jo"', '"Lee"'));
        expect(applyMovieValues(source, guest, {guests:['Sam']})).toBe(source.replace('"Jo", ', ''));
        expect(applyMovieValues(source, guest, {guests:['Sam', 'Jo']})).toBe(source.replace('"Jo", Sam', 'Sam, "Jo"'));
        const values = {guests:['Jo', 'Sam', '007', 'false', 'A, B', 'Lee #1', 'x: y']};
        const edited = applyMovieValues(source, guest, values);
        expect(edited).toBe(add('Guest: ["Jo", Sam, "007", "false", "A, B", "Lee #1", "x: y"] # keep'));
        expect(readMovieValues(guest, splitMediaFrontmatter(edited).fm)).toEqual(values);
        expect(applyMovieValues(edited, guest, {guests:['Jo','Sam']})).toBe(source);
    });

    it('preserves quote and list syntax when inserting and removing names in CRLF notes', () => {
        const crlf = (text:string) => '\uFEFF' + add(text + '\n# footer').replace(/\n/gu, '\r\n');
        const cases = [
            [`Other guests: ['Jo', 'Sam'] # keep`, `Other guests: ['Jo', 'Pat', 'Sam'] # keep`],
            [`"Other guests": # keep\n    - "Jo"\n    - "Sam"`, `"Other guests": # keep\n    - "Jo"\n    - "Pat"\n    - "Sam"`],
            [`Other guests:\n  - "Jo"\n  - Sam`, `Other guests:\n  - "Jo"\n  - Pat\n  - Sam`],
        ];
        for (const [before, after] of cases) {
            const edited = applyMovieValues(crlf(before), config, {guests:['Jo', 'Pat', 'Sam']});
            expect(edited).toBe(crlf(after));
            expect(applyMovieValues(edited, config, {guests:['Jo', 'Sam']})).toBe(crlf(before));
        }
    });

    it('preserves mixed line endings on same-height Movie pairs in either direction', () => {
        for (const [nl, other] of [['\r\n','\n'], ['\n','\r\n']]) {
            const source = '\uFEFF---' + nl + 'Title: Film' + nl + 'Seats: 1  # keep' + other +
                'Other guests:   # friends' + other + '  - Jo' + nl + "  - 'Ren'" + other +
                '  - Lee' + other + '# after' + nl + nl + '---' + other + 'Ren and Jo';
            const edited = applyMovieValues(source, config, {seats:2, guests:['Jo','李明','Lee']});
            expect(edited).toBe(source.replace('Seats: 1', 'Seats: 2').replace("'Ren'", "'李明'"));
            expect(applyMovieValues(edited, config, {seats:1, guests:['Jo','Ren','Lee']})).toBe(source);
            const {fm, body} = splitMediaFrontmatter(source);
            expect(preserveMediaFrontmatter(source, {...fm, Seats:2}, body))
                .toBe(source.replace('Seats: 1  # keep' + other, 'Seats: 2 # keep' + nl));
        }
    });

    it('uses note line endings when the number of list rows changes or a property is new', () => {
        const original = '---\r\nOther guests:\n  - Jo\n  - Ren\n# after\n---\r\n';
        expect(applyMovieValues(original, config, {guests:['Jo','Ren','Lee'], seats:2}))
            .toBe('---\r\nOther guests:\r\n  - Jo\r\n  - Ren\r\n  - Lee\r\n# after\nSeats: 2\r\n---\r\n');
    });

    it('keeps list padding and inline comments when replacing only a name', () => {
        for (const line of [
            'Other guests: [Jo, Sam]    # keep', 'Other guests: [Jo, Sam]   ',
            'Other guests:   # keep\n  - Jo\n  - Sam   ',
        ]) {
            const original = '\uFEFF' + add(line + '\n# footer').replace(/\n/gu, '\r\n');
            const edited = applyMovieValues(original, config, {guests:['Jo', 'Zoë']});
            expect(edited).toBe(original.replace('Sam', 'Zoë'));
            expect(applyMovieValues(edited, config, {guests:['Jo', 'Sam']})).toBe(original);
        }
    });

    it('retains comment padding when a blank becomes a block list', () => {
        for (const blank of ['', ' null', ' ""']) {
            const source = add('Other guests:' + blank + '    # keep');
            expect(applyMovieValues(source, config, {guests:['Jo']})).toBe(add('Other guests:    # keep\n  - Jo'));
        }
    });

    it('parses a full 32-field input once and independently reads back the edited YAML', () => {
        const fields = Array.from({length:32}, (_, i) => ({
            ...config.fields[i % 5], key:'Équipe ' + i, id:'f' + i,
        }));
        const settings = {...config, fields};
        const rows = fields.map(({key}, i) => key + ': ' + ["'神戸 🎥'", '0', 'false', '2024-02-29', "[Jo, 'Leé']"][i % 5] + ' # keep');
        const original = add(rows.join('\n'));
        const parse = vi.spyOn(obsidian, 'parseYaml');
        const edited = applyMovieValues(original, settings, {f0:'李 🎬'});
        expect(edited).toBe(original.replace("'神戸 🎥'", "'李 🎬'"));
        const headers = parse.mock.calls.map(([text]) => text).filter(text => text.includes('Équipe 31: 0'));
        expect(headers).toEqual([original.slice(4, original.indexOf('\n---')), edited.slice(4, edited.indexOf('\n---') + 1)]);
    });

    it('refuses to move list item comments, tags, anchors or aliases while leaving untouched lists intact', () => {
        for (const list of [
            'Other guests:\n  - "Jo" # friend\n  - Sam # family',
            'Other guests: # hint\n  - Jo # local\n# end',
            'Other guests:\n  # first\n  - Jo\n  - Sam',
            'Other guests:\n  - Jo\n  # second\n  - Sam',
            'Other guests: ["Jo", # first\n  Sam]',
            'Other guests: &names [Jo, Sam]',
            'Other guests: [Jo, &name Sam]',
            'Other guests: [Jo, !!str Sam]',
            'Known: &name Sam\nOther guests: [Jo, *name]',
            'Known: &names [Jo, Sam]\nOther guests: *names',
            'Other guests:\n  - >-\n    Jo\n  - Sam',
        ]) {
            const source = add('Seats: 3\n' + list);
            expect(() => applyMovieValues(source, config, {guests:['Alex'], seats:2})).toThrow(DocumentIssue);
            expect(applyMovieValues(source, config, {seats:2})).toBe(source.replace('Seats: 3', 'Seats: 2'));
        }
    });

    it('refuses alternate spelling even when only one alias exists and the value is blank', () => {
        for (const key of ['watched_with', 'Watched With', 'watched-with', 'Ｗatched with']) {
            expect(() => readMovieValues(config, {[key]:null})).toThrow(DocumentIssue);
            expect(() => applyMovieValues(add(`Watched with: Sam\n${key}: Sam`), config, {seats:1})).toThrow(DocumentIssue);
        }
    });

    it('refuses type changes, partial updates and clearing existing answers', () => {
        for (const yaml of ['Invited: "false"', 'Seats: "0"', 'Watched with: false', 'Other guests: Sam',
            'Other guests: [Sam, 17]', 'Outing: 2025-02-29']) {
            expect(() => applyMovieValues(add(yaml), config, {watched_with:'Jo'})).toThrow(DocumentIssue);
        }
        const present = add('Watched with: Sam\nOther guests: [Sam]\nInvited: false');
        const invalid: MovieValues[] = [{seats:NaN}, {seats:Infinity}, {invited:'false'}, {guests:['']},
            {guests:[]}, {watched_with:' '}, {invited:''}, {unknown:'x'}, {watched_with:'Jo', seats:'0'},
            {watched_with:'<%tp%>'}, {['__proto__']:'x'}, {['constructor']:'x'}];
        for (const patch of invalid) expect(() => applyMovieValues(present, config, patch)).toThrow(DocumentIssue);
    });

    it('refuses protected names, duplicate definitions and unsafe identifiers', () => {
        const cases: MovieField[][] = [
            [name, {...name, id:'another'}], [name, {...name, key:'Second'}],
            ...['Status', 'Title', 'Type', '__proto__', 'constructor', 'prototype'].map(key => [{...name, key}]),
            ...['constructor', '__proto__', 'prototype'].map(id => [{...name, id}]),
        ];
        for (const fields of cases) {
            expect(() => readMovieValues({...config, fields}, {'Watched with':'Sam'})).toThrow(DocumentIssue);
            expect(() => applyMovieValues(note, {...config, fields}, {watched_with:'Jo'})).toThrow(DocumentIssue);
        }
    });

    it('refuses ambiguous YAML or an anchor dependency without echoing parser details', () => {
        for (const source of [
            'No frontmatter', '---\n{Type: movie, Title: "Friday"}\n---\nBody',
            add('Watched with: Sam\nWatched with: Jo'), add('Watched with: &person Sam\nUnrelated: *person'),
            add("'Watched with': &person 'Jo'\nUnrelated: *person"),
            add('Unknown: [private note text'),
        ]) {
            const edit = () => applyMovieValues(source, config, {watched_with:'Alex'});
            expect(edit).toThrow(DocumentIssue);
            expect(edit).not.toThrow(/private note text/u);
        }
    });
});
