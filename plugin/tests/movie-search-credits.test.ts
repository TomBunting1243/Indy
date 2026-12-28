import {describe, expect, it} from 'vitest';
import {movieSearchCredits} from '../src/movie-search-credits';
import {renderMovie, splitMovie} from '../src/movie-writer';

const names = Array.from({length: 10}, (_, i) => 'Actor ' + i);
const fm = {Type: 'movie', 'Movie Schema Version': 1, Starring: names};
const list = names.map(name => '- ' + name + ' · Someone').join('\n') + '\n- Renée Lee';
const body = '## Credits\n\n### Cast\n\n' + list;
const expected = [{role: 'Starring', name: 'Renée Lee'}];

describe('movie search cast beyond Starring', () => {
    it('reads CRLF writer output, including a roleless eleventh performer, without indexing other text', () => {
        const cast = [...names, 'Renée Lee', '王明'].map((name, id) => ({id: id + 1, name, character: id === 10 ? '' : 'Hero'}));
        const text = renderMovie({title: 'Title', review: '- Review', credits: {cast, crew: [{id: 22, name: 'Other', job: 'Director'}]},
            production_companies: [{name: 'Company'}], supporting: '- Support'}, 'Queue', undefined, '2026-01-01').content.replaceAll('\n', '\r\n');
        expect(movieSearchCredits(text, splitMovie(text).fm)).toEqual([...expected, {role: 'Starring', name: '王明'}]);
    });

    it('keeps all extra performers when the writer numbers roles in the prefix and tail', () => {
        const cast = [...names, 'Renée Lee', 'Sam Park', '王明'].map((name, id) => ({
            id: id + 1, name, character: id === 7 ? 'Guard #2' : id === 11 ? 'Officer #1 (uncredited)' : 'Visitor',
        }));
        const text = renderMovie({title: 'Film', credits: {cast, crew: []}}, 'Queue', undefined, '2026-01-01').content;
        expect(movieSearchCredits(text, splitMovie(text).fm)).toEqual([
            ...expected, {role: 'Starring', name: 'Sam Park'}, {role: 'Starring', name: '王明'},
        ]);
    });

    it('checks displayed link names, ignores duplicate names and stops at the next section', () => {
        const Starring = ['[[People/Other|Actor 0]]', '[[People/Actor 1]]', ...names.slice(2)];
        expect(movieSearchCredits(body + '\n- Actor 1\n- RENÉE LEE · Villain\n\n## Review\n- Nobody', {...fm, Starring})).toEqual(expected);
    });

    it('requires a complete matching ordered schema prefix', () => {
        for (const patch of [{Type: 'tv'}, {'Movie Schema Version': '1'}, {Starring: names.slice(1)},
            {Starring: [...names, 'More']}, {Starring: [...names].reverse()}, {Starring: ['[[Actor 0|Other]]', ...names.slice(1)]}]) {
            expect(movieSearchCredits(body, {...fm, ...patch})).toEqual([]);
        }
    });

    it('rejects examples, ambiguous headings and interrupted lists', () => {
        for (const [open, close] of [['~~~', '~~~'], ['<!--', '-->'], ['%%', '%%'], ['<details>\n', '</details>'], ['$$', '$$'], ['---', '---']]) {
            expect(movieSearchCredits(open + '\n' + body + '\n' + close, fm)).toEqual([]);
        }
        for (const text of [body + '\n## Credits', body + '\n### Cast', body.replace('## Credits', '## Review'),
            body.replace('### Cast', '## Review\n### Cast'), body.replace('### Cast', 'Prose\n### Cast'),
            body.replace('- Actor 5', '\n- Actor 5'), body + '\n\n- Stranger']) {
            expect(movieSearchCredits(text, fm)).toEqual([]);
        }
    });

    it('drops even earlier extras on malformed or unsafe rows', () => {
        for (const line of ['Prose', '- I liked this movie.', '- <b>Name</b>', '- https://example.org', '- example.org', '- [Bad](url)',
            '- Name #1 · Guard', '- Name · #tag', '- Name · ', '- Name · Role · Another', '- Name · <script>', '  - Nested', '#### Aside']) {
            expect(movieSearchCredits(body + '\n' + line, fm)).toEqual([]);
        }
    });
});
