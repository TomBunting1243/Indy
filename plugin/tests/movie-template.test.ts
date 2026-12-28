import {expect, it, vi} from 'vitest';
import {DocumentIssue} from '../src/document-defaults';
import type {MovieCustomization, MovieFieldType} from '../src/movie-customization';
import {movieTemplateFields,renderMovieWriting} from '../src/movie-template';

const answers: [string,string,MovieFieldType][] = [
    ['watched_with','Watched with','text'],['count','Count','number'],['discuss','Discuss','checkbox'],
    ['shown','Shown','date'],['guests','Guests','list'],
];
const config: MovieCustomization = {
    version:1,template:'', after:'summary',
    labels:{Queue:'Up next', Backlog:'Backlog', Index:'Index', Completed:'Watched'},
    fields:answers.map(([id,key,type]) => ({id,key,type,ask:true,show:true})),
    widgets:{stills:true, playlist:true, runtime:'show', director:'default', genres:true, release:true},
};
const render = (template:string,fm:Record<string,unknown> = {}) => renderMovieWriting({...config,template},fm);

it('uses one field directory for the picker and compiler without arbitrary object traversal', () => {
    const fields = movieTemplateFields(config);
    expect(new Set(fields.map(f => f.id)).size).toBe(fields.length);
    for (const field of fields) expect(render('{{ '+field.id+' }}')).toBe('');
    expect(fields).toContainEqual({id:'status.label',label:'Status label',example:'Up next'});
    expect(render('{{ title }}',Object.create({Title:'inherited'}) as Record<string,unknown>)).toBe('');
});

it('writes the Friday night prompt and removes standalone conditional lines when unanswered', () => {
    const template = 'Who picked {{ title }}?\n{{#if field.watched_with}}\nWatched with {{ field.watched_with }}.\n{{/if}}\n{{ status.label }} ({{status.value}})';
    const fm = {Title:'The Lake',Status:'Queue'};
    expect(render(template,fm)).toBe('Who picked The Lake?\nUp next (Queue)');
    expect(render(template,{...fm,'Watched with':'Sam'})).toBe('Who picked The Lake?\nWatched with Sam.\nUp next (Queue)');
    expect(render('{{status.label}}',{Status:'Completed'})).toBe('Watched');
    expect(render('{{status.label}}',{Status:'Upcoming'})).toBe('Upcoming');
});

it('keeps false and zero, skips empty values, and balances nested branches', () => {
    const template = '{{#if field.count}}{{field.count | default:"n/a"}}{{#if field.discuss}} / {{field.discuss}}{{else}}?{{/if}}{{else}}none{{/if}}';
    expect(render(template,{Count:0,Discuss:false})).toBe('0 / false');
    expect(render(template,{Count:3})).toBe('3?');
    expect(render(template,{Discuss:true})).toBe('none');
    expect(render('{{ genres | first | default:"Unknown" }}',{Genres:[]})).toBe('Unknown');
    expect(render('{{#if year}} ({{ year }}){{/if}}',{Year:'2024'})).toBe(' (2024)');
});

it('formats names, lists and line endings without exposing note paths', () => {
    const fm = {Director:['[[Library/People/Jo|Jo]]','[[Sam]]'],Guests:['Alice','Bob']};
    expect(render('{{director | first}} / {{director|last}} / {{ director | join:" · " }}',fm)).toBe('Jo / Sam / Jo · Sam');
    expect(render('Guests\r\n{{ field.guests | bullets }}\r\n',fm)).toBe('Guests\r\n- Alice\r\n- Bob\r\n');
    expect(render('{{ director | join:" | " }}',fm)).toBe('Jo &#124; Sam');
});

it('preserves date precision and formats minutes and legacy durations', () => {
    const template = '{{release_date | date:"MMM D, YYYY"}} / {{field.shown | date:"DD/MM/YYYY"}}';
    expect(render(template,{'Release Date':'2024-02-29',Shown:'2024-01-02'})).toBe('Feb 29, 2024 / 02/01/2024');
    expect(render(template,{'Release Date':'2024'})).toBe('2024 / ');
    for (const Runtime of [102,'102','1h 42m']) expect(render('{{runtime | duration}}',{Runtime})).toBe('1h 42m');
    expect(render('{{runtime | duration}}',{Runtime:0})).toBe('0m');
    expect(render('{{rating}} / {{tmdb_rating}}',{rating:'A-',tmdb_rating:0})).toBe('A- / 0');
});

it('preserves code examples, escaped braces and comments byte for byte', () => {
    const literal = '\\{{ title }} `{{ nope }}` <!-- {{ year }} --> %% {{ title }} %%\n~~~md\n{{ unknown }}\n~~~\n    {{ title }}\n';
    expect(render(literal+'{{title}}',{Title:'Lake'})).toBe(literal+'Lake');
    expect(render('%%\n{{invalid}}\n%% {{title}}',{Title:'Lake'})).toBe('%%\n{{invalid}}\n%% Lake');
});

it('keeps imported data inert, inline and unexpanded in a table', () => {
    const value = '[[click]] | #tag\n{{ year }} `x` <b> **a**';
    const result = render('| {{title}} |',{Title:value,Year:2026});
    expect(result.split('|')).toHaveLength(3);
    expect(result).not.toMatch(/\[\[|\{\{|2026|\n|`|<|\*|#tag/u);
});

it.each([
    '{{constructor}}','{{field.__proto__}}','{{ app.apiKey }}','{{display_cover}}','{{#if title}}{{else}}{{bad}}{{/if}}',
    '{{#if year}}{{title | first}}{{/if}}','{{title | duration}}','{{release_date | date:"DDDD"}}','{{runtime | date:"YYYY"}}',
    '{{year | default:1}}','{{director | join}}','x {{director | bullets}}','{{genres | bullets | first}}','{{title','}}',
    '{{else}}','{{/if}}','{{#if title}}','{{#if year}}{{else}}{{else}}{{/if}}','{{#if year}}'.repeat(17),
    '{{title}}'.repeat(513),'x'.repeat(65537),'{{ title | default:"'+'x'.repeat(129)+'" }}',
    '[[{{title}}]]','[open]({{title}})','https://example.org/{{ title }}','![[local]]','![](https://example.org/image)',
    '{{#if year}}<% code %>{{/if}}','<script>','[run](obsidian://run)','```dataviewjs\nrun\n```','<!-- folio-slot -->',
    'obs{{#if title}}idian{{/if}}://run',
])('refuses invalid or executable source %#: checked before saving', source => {
    expect(() => render(source,{Title:'Example'})).toThrow(DocumentIssue);
});

it('never includes a value in a diagnostic and points to the offending tag', () => {
    expect(() => render('Hello\nA {{ secret }}')).toThrow(/Line 2, column 3\. Unknown Movie field/u);
    expect(() => render('{{title}}',{Title:'one',title:'two'})).toThrow(/disagree/u);
    expect(() => render('{{title}}',{Title:'X'.repeat(16385)})).toThrow(DocumentIssue);
    expect(() => render('{{title}}'.repeat(5),{Title:'X'.repeat(16384)})).toThrow(DocumentIssue);
    expect(() => render('{{field.shown}}',{Shown:'2025-02-29'})).toThrow(DocumentIssue);
    expect(() => render('{{field.count}}',{Count:'7'})).toThrow(DocumentIssue);
    expect(() => render('{{field.guests}}',{Guests:'Sam'})).toThrow(DocumentIssue);
});

it('reads scoped or legacy playlist properties and refuses conflicts', () => {
    const template = '{{movie_playlist}}';
    const list = ['[[Library/Movies/Playlists/Friday|Friday]]'];
    expect(render(template,{Playlists:list})).toBe('Friday');
    expect(render(template,{'Movie Playlist':list})).toBe('Friday');
    expect(() => render(template,{Playlists:list,'Movie Playlist':['Saturday']})).toThrow(DocumentIssue);
});

it('rejects commands supplied through metadata and destinations assembled across control boundaries', () => {
    expect(() => render('{{title}}',{Title:'<% command %>'})).toThrow(DocumentIssue);
    expect(() => render('[open](\n{{title}})',{Title:'untrusted'})).toThrow(DocumentIssue);
    expect(() => render('[{{#if title}}[{{title}}]]{{/if}}',{Title:'untrusted'})).toThrow(DocumentIssue);
});

it.each([
    '![cover][c]\n\n[c]: https://example.invalid/cover.png',
    '[read][c]\n\n[c]:\n  {{title}}',
    '![cover\nimage](https://example.invalid/image)',
    '[open](x\\){{title}})',
    '[open](obsidian&#58;//run)',
    '[open](obsidian&#x3a;//run)',
    '[open](obsidian&colon;//run)',
    '[open](obsi&#100;ian://run)',
    '[open](obsidi%61n://run)',
    '[open]{{year}}({{title}})',
    '![cover]',
    '![cover][]',
    '[c]: https://example.invalid/',
    '[first\nlabel]: file',
    '{{#if year}}![hidden][c]{{/if}}',
    '!{{#if title}}[cover][c]{{/if}}',
    '[c]{{#if title}}: file{{/if}}',
    '[open](\n  obsidian&#58;//run\n)',
])('rejects reference syntax, images and encoded or dynamic link targets %#', template => {
    expect(() => render(template,{Title:'untrusted'})).toThrow(DocumentIssue);
});

it('preserves ordinary links, wiki links and literal link examples outside active Markdown', () => {
    const literal = '`![cover][c]` and `[link](obsidian&#58;//run)`\n~~~md\n[c]: {{ title }}\n![alt](url)\n~~~\n';
    const safe = '[[Local note]] and [More](https://example.org/guide) with {{ title }}';
    expect(render(literal+safe,{Title:'Sam'})).toBe(literal+safe.replace('{{ title }}','Sam'));
});

it.each([
    '> ```md\n> {{title}}\n> ```',
    '> > ~~~\n> > {{title}}\n> > ~~~',
    'An `example\n{{title}}` here',
    'An ``example\n{{title}}\nends here``',
])('refuses ambiguous multiline Markdown examples without expanding fields %#', template => {
    expect(() => render(template,{Title:'untrusted'})).toThrow(DocumentIssue);
});

it('continues to render quoted prose, callouts and ordinary inline code', () => {
    const prompt = '> [!question] Pick\n> `{{ title }}` or {{ title }}?';
    expect(render(prompt,{Title:'Friday'})).toBe('> [!question] Pick\n> `{{ title }}` or Friday?');
});

it('keeps the colon after a wikilink in ordinary prose', () => {
    expect(render('This is [[Film]]: {{title}}',{Title:'Friday'})).toBe('This is [[Film]]: Friday');
    expect(render('[[Film|Movie]]: {{ title }}',{Title:'Friday'})).toBe('[[Film|Movie]]: Friday');
});

it.each(['[caption\\]]: file','[[Film]]: text\n[c]: file','[x]:\n  {{title}}'])('keeps rejecting reference definitions %#',template => {
    expect(() => render(template,{Title:'Friday'})).toThrow(DocumentIssue);
});

it('checks inactive fields and formats without constructing discarded list output', () => {
    const join = vi.spyOn(Array.prototype,'join');
    let discarded;
    try {
        const template = '{{#if year}}'+'{{genres | join:"discarded"}}'.repeat(510)+'{{/if}}';
        expect(render(template,{Genres:Array(256).fill('Film')})).toBe('');
        discarded = join.mock.calls.some(([separator]) => separator === 'discarded');
    } finally { join.mockRestore(); }
    expect(discarded).toBe(false);
    expect(() => render('{{#if year}}{{title | first}}{{/if}}')).toThrow(/column 13\. Choose a list/u);
    expect(() => render('{{#if year}}{{title}}{{/if}}',{Title:'<% script'})).toThrow(/column 13\. Remove the command/u);
});

it('counts UTF-8 bytes at the exact source and expanded limits and preserves inert fields', () => {
    const full = 'é'.repeat(32768);
    expect(render(full)).toBe(full);
    expect(() => render(full+'x')).toThrow(/Keep the Movie template at 64 KB/u);
    const fm = {Title:'é'.repeat(16384)};
    expect(render('{{title}}{{title}}',fm)).toBe(full);
    expect(() => render('{{title}}{{title}}x',fm)).toThrow(/Shorten the expanded Movie writing/u);
    const inert = '~~~md\n'+'{{bad}}\n'.repeat(8100)+'~~~\n';
    expect(render(inert+'{{year}}',{Year:2026})).toBe(inert+'2026');
});

it('keeps link checks scoped to each field even after long or overlapping prefixes', () => {
    const prefix = 'www.'.repeat(256)+' ';
    expect(render(prefix+'{{title}}'.repeat(100),{Title:'A'})).toBe(prefix+'A'.repeat(100));
    for (const start of ['www.site','https://a','[[[',']] (','[a] (']) {
        expect(() => render('{{title}} '+start+'{{year}}')).toThrow(/outside link destinations/u);
    }
    expect(render('[[x]] {{title}} [y](url) {{year}}',{Title:'A',Year:1})).toBe('[[x]] A [y](url) 1');
});

it.each([
    'https://example.org/{{#if year}}{{field.watched_with}}{{/if}}',
    'www.example.org/{{#if year}}{{field.watched_with}}{{/if}}',
    'https://example.org/{{#if title}}safe {{else}}{{field.watched_with}}{{/if}}',
    'ht{{#if year}}tps{{/if}}://example.org/{{field.watched_with}}',
    'W{{#if title}}discard {{else}}W{{/if}}W.example.org/{{field.watched_with}}',
])('keeps personal answers out of bare URLs assembled across conditions %#', template => {
    expect(() => render(template,{Year:2026,'Watched with':'Sam'})).toThrow(/outside link destinations/u);
});

it('allows prose separated from a static URL by visible whitespace', () => {
    const template = 'https://example.org/{{#if year}} with {{field.watched_with}}{{/if}}\nwww.example.org/\n{{field.watched_with}}';
    expect(render(template,{Year:2026,'Watched with':'Sam'})).toBe('https://example.org/ with Sam\nwww.example.org/\nSam');
});

it.each([
    ['https:{{title}}{{field.watched_with}}','//example.org/'],
    ['{{title}}{{field.watched_with}}','www.example.org/'],
    ['{{title}}{{field.watched_with}}','https://example.org/'],
    ['https:{{year | default: "//example.org/"}}{{field.watched_with}}','Movie'],
    ['{{title}}{{#if year}}none {{else}}{{field.watched_with}}{{/if}}','See WWW.example.org/'],
    ['w{{title}}.example.org/{{field.watched_with}}','ww'],
    ['{{title}}example.org/{{field.watched_with}}','www.'],
    ['{{title}}/static','www.example.org'],
    ['{{title}}{{year | default:"/"}}{{field.watched_with}}','www.example.org'],
])('refuses a bare destination assembled across resolved field boundaries %#', (template,Title) => {
    expect(() => render(template,{Title,'Watched with':'Sam'})).toThrow(/outside link destinations/u);
});

it('allows whole addresses in one answer, static links, and visibly separated answers', () => {
    const fm = {Title:'www.example.org/','Watched with':'Sam'};
    expect(render('{{title}}.',{Title:'https://example.org/'})).toBe('https&#58;//example.org/.');
    expect(render('See ({{title}}). {{field.watched_with}}',fm)).toBe('See (www.example.org/). Sam');
    expect(render('{{title}} {{field.watched_with}}',fm)).toBe('www.example.org/ Sam');
    expect(render('{{title}}{{year | default:" "}}{{field.watched_with}}',fm)).toBe('www.example.org/ Sam');
    expect(render('[{{field.watched_with}}](https://example.org/)',fm)).toBe('[Sam](https://example.org/)');
    expect(render('{{title}}{{field.watched_with}}',{...fm,Title:'Thanks,'})).toBe('Thanks,Sam');
    expect(render('{{title}}{{field.watched_with}}',{...fm,Title:'www.example.org/ went with'})).toBe('www.example.org/ went withSam');
});

it.each<[string,string[]]>([
    [' www.example.org/', ['Drama','Sam']],
    ['', ['www.example.org/','Sam']],
    ['', ['https://example.org/','Sam']],
    ['://example.org/', ['https','Sam']],
    ['ww.', ['w','example.org/Sam']],
    ['|', ['www.example.org/','Sam']],
    ['', ['www.example.org/](','Sam']],
])('keeps joined list items out of assembled addresses %#', (separator,Guests) => {
    expect(() => render('{{field.guests | join:"'+separator+'"}}',{Guests})).toThrow(/outside link destinations/u);
});

it.each(['www.example.org/','https://example.com/'])('keeps a complete URL answer inside its Markdown label %s', Title => {
    const fm = {Title,'Watched with':'Sam'};
    const answer = Title.replace('://','&#58;//');
    expect(render('[{{title}}](https://example.org/)',fm)).toBe('['+answer+'](https://example.org/)');
});

it.each(['www.example.org/','https://example.com/'])('keeps a complete URL inside its table cell %s', Title => {
    const fm = {Title,'Watched with':'Sam'};
    const answer = Title.replace('://','&#58;//');
    expect(render('|Address|\n|---|\n|{{title}}|',fm)).toBe('|Address|\n|---|\n|'+answer+'|');
    const header = '|Address|Guest|\n|:---|---:|\n';
    expect(render(header+'|{{title}}|{{field.watched_with}}|',fm)).toBe(header+'|'+answer+'|Sam|');
    const body = '\r\n---|---\r\n{{title}}|{{field.watched_with}}';
    expect(render('{{title}}|Guest'+body,fm)).toBe(answer+'|Guest\r\n---|---\r\n'+answer+'|Sam');
});

it('preserves whole URL list items, bullet lines and native separator escaping', () => {
    const fm = {Guests:['www.example.org/','https://example.com/','Sam']};
    expect(render('{{field.guests}}',fm)).toBe('www.example.org/, https&#58;//example.com/, Sam');
    expect(render('{{field.guests | bullets}}\r\n',fm)).toBe('- www.example.org/\r\n- https&#58;//example.com/\r\n- Sam\r\n');
    expect(render('{{field.guests | join:" | "}}',fm)).toBe('www.example.org/ &#124; https&#58;//example.com/ &#124; Sam');
});

it.each([
    'https://example.org/|{{#if year}}{{field.watched_with}}{{/if}}',
    '{{title}}|{{field.watched_with}}',
    '|{{title}}|{{field.watched_with}}|',
    'Address|Guest\n---|---\n\n{{title}}|{{field.watched_with}}',
    'Address|Guest\n---|oops\n{{title}}|{{field.watched_with}}',
    'Address|Guest|Extra\n---|---\n{{title}}|{{field.watched_with}}',
    'Address|Guest\n---|---\n{{title}}\\|{{field.watched_with}}|Other',
    'Address\\|Guest\n---|---\n{{title}}|{{field.watched_with}}',
])('does not treat prose or escaped pipes as URL boundaries %#', template => {
    expect(() => render(template,{Title:'www.example.org/',Year:2026,'Watched with':'Sam'})).toThrow(/outside link destinations/u);
});
