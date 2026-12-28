// @vitest-environment node
import {describe, expect, it} from 'vitest';
import {renderTvShow} from '../src/tv-render';
import {tvSearchCredits} from '../src/tv-search-credits';

const cast = '## Credits\n### Cast\n**Lead**: Anna Smith';
const anna = {name: 'Anna Smith', role: 'Starring'};

describe('TV show search credits', () => {
    it('reads the saved show template, preserving distinct jobs but not characters, properties or destinations', () => {
        const text = renderTvShow({
            show: {id: 12, name: 'Fixture', poster: '', backdrop: '', overview: '**Lead**: Outside'},
            meta: {firstAired: '', lastAired: '', network: '', creators: ['Property Only'], genres: [],
                totalSeasons: 1, totalEpisodes: 2, airingStatus: ''},
            status: 'Queue', today: '2026-12-28', seasonSummaries: [],
            details: {credits: {
                cast: [{id: 1234, name: 'Anna Smith', character: 'Dr. Green / Narrator'},
                    {name: 'anna smith', character: 'Other'}, {name: '李明'}, {id: 42}],
                crew: [{job: 'Producer', name: 'Producer Name'}, {job: 'Director', name: 'Anna Smith', id: 1234},
                    {job: 'Writer', name: 'Jean-Luc O’Neil'}, {job: 'Screenplay', name: 'J. Smith', id: 456},
                    {job: 'Story', name: 'J. Smith'}, {job: 'Story', name: 'Zoë'},
                    {job: 'Teleplay', name: 'Kai Green'}, {job: 'Creator', name: 'A. Lee'}],
            }},
        });
        expect(tvSearchCredits('\uFEFF' + text.replaceAll('\n', '\r\n'))).toEqual([
            anna, {name: '李明', role: 'Starring'}, {name: 'Anna Smith', role: 'Director'},
            {name: 'Jean-Luc O’Neil', role: 'Writer'}, {name: 'J. Smith', role: 'Writer'},
            {name: 'Zoë', role: 'Writer'}, {name: 'Kai Green', role: 'Writer'}, {name: 'A. Lee', role: 'Created By'},
        ]);
    });

    it('uses only the wiki alias or final filename and stops at intervening headings', () => {
        expect(tvSearchCredits([
            '### Cast', '**Stray**: Earlier', '## Credits', '### Cast',
            '**Lead**: [[People/Private Target|Anna Smith]]  ', '#### Notes', '**Role**: Later',
            '### Production', '**Director:** [[People/Ada Brown]]', '## Supporting Material',
            '### Cast', '**Role**: Another',
        ].join('\n'))).toEqual([anna, {name: 'Ada Brown', role: 'Director'}]);
        expect(tvSearchCredits(cast + '\nExamples\n---\n**Part**: Another')).toEqual([anna]);
    });

    it('excludes frontmatter, protected examples and quoted or indented rows', () => {
        const fake = cast.replace('Anna Smith', 'Example');
        const text = ['---', fake, '---', '```md', fake, '```', '%%', fake, '%%',
            '<!--', fake, '-->', '<details>', '', fake, '', '</details>', '',
            '$$', fake, '$$', cast, '> **Lead**: Quoted', '    **Lead**: Indented',
            '~~~', '**Lead**: Fenced', '~~~'].join('\n');
        expect(tvSearchCredits(text)).toEqual([anna]);
        expect(tvSearchCredits('---\n' + fake)).toEqual([]);
    });

    it('ignores broken links, unsupported jobs, comments, placeholders and oversized rows', () => {
        const bad = ['Unknown', 'None', 'N/A', 'TBA', 'No cast data available.', 'https://example.org',
            '[Bad](https://example.org/person/1)', '[Bad](https://www.themoviedb.org/person/0)',
            '[Bad](https://www.themoviedb.org/person/1) commentary', '[[Wrong|Alias|Other]]',
            '[[Missing', '[[[Broken|Alias]]', 'Name <!-- note -->', 'Name (guest)', '`Inline`', 'A'.repeat(50000)];
        expect(tvSearchCredits([cast, ...bad.map(value => '**Role**: ' + value), '**Director:** Wrong', '**Role <!--**: Hidden', '-->',
            '### Production', '**Lead**: Wrong', '**Executive Producer:** Wrong', '**Director**: Wrong',
            'I loved this director.', '**Writer:** [[People/Unknown]]'].join('\n'))).toEqual([anna]);
    });

    it('rejects ambiguous sections or headings outside the template', () => {
        for (const text of [cast + '\n' + cast, cast + '\n### Cast', cast + '\n### Production\n### Production',
            cast.replace('## Credits', '## Credits notes'), cast.replace('### Cast', '#### Cast')]) {
            expect(tvSearchCredits(text)).toEqual([]);
        }
    });
});
