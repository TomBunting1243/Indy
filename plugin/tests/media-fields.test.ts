import {expect,it} from 'vitest';
import type {TitleKind,TitleProfile} from '../src/media-customization';
import {DocumentIssue} from '../src/document-defaults';
import {mediaFields,readMediaField} from '../src/media-fields';
import {defaultMovieCustomization} from '../src/movie-customization';
import {movieTemplateFields,renderMovieWriting,renderTitleWriting,titleTemplateFields} from '../src/movie-template';
import {serviceOwnedProperty} from '../src/service-owned-property';

const kinds:TitleKind[]=['movie','book','game','tv-show','tv-season','tv-episode'];
function profile(kind:TitleKind,template=''):TitleProfile {
    const movie=defaultMovieCustomization();
    return {...movie,kind,template,facts:[],labels:{...movie.labels,Reading:'In the middle',Watching:'On now'}};
}
const render=(kind:TitleKind,template:string,fm:Record<string,unknown>)=>renderTitleWriting(profile(kind,template),fm);

it.each(kinds)('%s exposes one typed, usable directory for insertion, writing and Details',kind=>{
    const fields=mediaFields(kind), list=titleTemplateFields(profile(kind));
    expect(list.map(f=>f.id)).toEqual(fields.map(f=>f.id));
    expect(new Set(fields.map(f=>f.id)).size).toBe(fields.length);
    for(const field of fields){
        const {id,key,aliases,example}=field;
        expect(id).toMatch(/^[a-z][a-z0-9_.]*$/u);
        expect([key,...aliases].some(serviceOwnedProperty)).toBe(false);
        expect([key,...aliases]).not.toContain('Type');
        expect(render(kind,'{{'+id+'}}',{})).toBe('');
        const value=field.kind==='checkbox'?example==='true':example;
        for(const spelling of [key,...aliases]){
            const fm={[spelling]:value};
            expect(readMediaField(kind,id,fm),kind+' '+spelling).toBeDefined();
            expect(render(kind,'{{'+id+'}}',fm),kind+' '+spelling).not.toBe('');
        }
    }
});

it('keeps all original Movie IDs and personal fields, including the legacy entry points',()=>{
    const movie=profile('movie','{{field.count}} {{runtime|duration}} {{status.label}}');
    movie.fields=[{id:'count',key:'Guests',type:'number',show:true,ask:true}];
    const ids='title year director genres runtime release_date rating status.label status.value favorite writer starring production_companies distributor release_date_type release_date_region tmdb_rating tmdb_id imdb_id production_budget_usd domestic_gross_usd international_gross_usd worldwide_gross_usd date_added date_modified date_completed queue_position theater movie_playlist quick_note viewing_notes';
    expect(movieTemplateFields(movie).slice(0,31).map(f=>f.id)).toEqual(ids.split(' '));
    expect(titleTemplateFields(movie)).toEqual(movieTemplateFields(movie));
    const fm={Guests:0,Runtime:'1h 42m',Status:'Completed'};
    expect(renderMovieWriting(movie,fm)).toBe('0 1h 42m Watched');
    expect(renderTitleWriting(movie,fm)).toBe(renderMovieWriting(movie,fm));
    expect(()=>renderTitleWriting({...movie,kind:'book'},fm)).toThrow(DocumentIssue);
});

it('keeps Book author order, punctuation, source precision, leading zeroes and current page zero',()=>{
    const fm={Authors:['[[People/West|West, Lee]]','Sam'],pageCount:'328','Current Page':0,'Publish Year':'2024',
        'Release Date':'2024-03',ISBN10:'0141439513',Status:'Reading',Publisher:['Bay','Hill'],Categories:['Drama']};
    expect(render('book','By {{author | join:" & "}}. {{current_page}}/{{pages}} {{year}} {{isbn_10}}',fm))
        .toBe('By West, Lee &#38; Sam. 0/328 2024 0141439513');
    expect(render('book','{{status.label}} ({{status.value}}) {{release_date|date:"MMM D, YYYY"}}',fm)).toBe('In the middle (Reading) 2024-03');
    expect(readMediaField('book','author',fm)).toEqual(['West, Lee','Sam']);
    expect(readMediaField('book','publisher',fm)).toEqual(['Bay','Hill']);
    expect(readMediaField('book','reviewed',{Reviewed:'yes'})).toBe('true');
    expect(readMediaField('book','reviewed',{Reviewed:0})).toBe('false');
    expect(readMediaField('book','readwise_book_id',{readwise_book_id:123})).toBe('123');
    expect(readMediaField('book','google_books_id',{google_books_id:'google:AbC'})).toBe('AbC');
    expect(readMediaField('book','genres',fm)).toEqual(['Drama']);
    expect(readMediaField('book','open_library_key',{'Open Library Key':'/works/OL109W'})).toBe('OL109W');
    expect(render('book','{{author|first}}', {Author:'West, Lee'})).toBe('West, Lee');
});

it('keeps Game playthrough and completion separate and distinguishes played, available and owned',()=>{
    const fm={'In Progress Ended':'2026-03-14',Platforms:['PC','Switch'],'Owned Platforms':['Switch'],'Time Played':2.5,
        'Primary Platform':'Switch','Release Year':2020,'Original release':'2019-03',Metacritic:87,'First platform':['PC']};
    expect(render('game','Playing on {{primary_platform | default:"undecided"}} {{time_played}}h {{year}} {{metacritic_rating}}',fm))
        .toBe('Playing on Switch 2.5h 2020 87');
    expect(render('game','{{#if date_completed}}Finished{{/if}}{{platforms|first}} / {{owned_platforms|last}}',fm)).toBe('PC / Switch');
    expect(render('game','{{original_release|date:"YYYY"}} {{first_platform}}',fm)).toBe('2019-03 PC');
    expect(render('game','{{primary_platform|default:"undecided"}}',{})).toBe('undecided');
});

it('uses distinct show, season and episode properties without splitting scalar credit strings',()=>{
    const fm={Network:['One','Two'],'Created By':'West, Lee','Airing Status':'Ended',Status:'Watching',SeriesStarted:'2024-02-29'};
    expect(render('tv-show','{{network | join:", "}} {{created_by|first}} {{airing_status}} · {{status.label}} {{date_started}}',fm))
        .toBe('One, Two West, Lee Ended · On now 2024-02-29');
    expect(render('tv-season','{{show}} {{season}} {{status.value}} {{episodes}}',{Show:'[[Hidden/Sky]]',Season:'0/?',Status:'Finished',Episodes:0}))
        .toBe('Sky 0/? Finished 0');
    expect(render('tv-episode','{{season}}.{{episode_number}} {{date_aired|date:"MMM D"}} {{#if completed}}{{completed}}{{/if}}',
        {Season:0,Episode:'03',Aired:'2025-04-01',Completed:false})).toBe('0.03 Apr 1 false');
    expect(readMediaField('tv-show','status.label',fm,s=>'TV '+s)).toBe('TV Watching');
    expect(readMediaField('tv-season','show',{Show:'[[Private/Far Harbors|Harbors]]'})).toBe('Harbors');
    expect(readMediaField('tv-season','show',{Show:'Private/Name'})).toBeUndefined();
    expect(readMediaField('tv-season','status.label',{Status:'Dropped'})).toBe('Dropped');
});

it.each(kinds)('%s reads only requested own properties and refuses unsupported or executable content',kind=>{
    let reads=0;
    const fm={Title:'<tag> | #movie {{rating}}',get 'Quick Note'(){reads++;return 'Later';}};
    expect(render(kind,'{{title}}',fm)).not.toMatch(/<|\||#movie|\{\{/u);
    expect(reads).toBe(0);
    expect(render(kind,'{{quick_note}} {{quick_note}}',fm)).toBe('Later Later');
    expect(reads).toBe(1);
    expect(readMediaField(kind,'title',Object.create({Title:'inherited'}) as Record<string,unknown>)).toBeUndefined();
    for(const id of ['constructor','display_cover','api_key','plex_in_library','arr_state','episode_3','field.secret','title.value']){
        expect(readMediaField(kind,id,{[id]:'secret'})).toBeUndefined();
        expect(()=>render(kind,'{{'+id+'}}',{})).toThrow(DocumentIssue);
    }
    expect(()=>render(kind,'{{#if title}}{{title | first}}{{/if}}',{})).toThrow(DocumentIssue);
    expect(()=>render(kind,'https://example.org/{{#if title}}{{title}}{{/if}}',fm)).toThrow(DocumentIssue);
    expect(()=>render(kind,'é'.repeat(32769),{})).toThrow(DocumentIssue);
});

it.each<[TitleKind,string,Record<string,unknown>]>([
    ['book','author',{Author:'',Authors:['Sam']}],['book','pages',{Pages:1,pageCount:2}],
    ['game','release_date',{'Release Date':'2026-02-29'}],['book','release_date',{'Release Date':'2026-13'}],
    ['game','developer',{Developer:[{name:'Sam'}]}],['book','open_library_key',{'Open Library Key':'/private/note.md'}],
    ['tv-episode','episode_number',{Episode:'unknown'}],['tv-show','network',{Network:'[[Hidden/broken'}],
    ['tv-season','show',{Show:'/private/Shows/Name.md'}],['tv-season','season',{Season:'two'}],['movie','director',{Director:'<% command'}],
])('%s refuses invalid %s in writing and hides it in display', (kind,id,fm)=>{
    expect(readMediaField(kind,id,fm)).toBeUndefined();
    expect(()=>render(kind,'\n{{'+id+'}}',fm)).toThrow(/Line 2, column 1/u);
});

it('keeps the four original Movie controls authoritative for Details only',()=>{
    const ids=['director','runtime','genres','release_date'];
    expect(mediaFields('movie').filter(field=>ids.includes(field.id)&&!field.details)).toHaveLength(4);
    expect(mediaFields('book').find(field=>field.id==='genres')?.details).toBe(true);
    expect(render('movie','{{director}} {{runtime}}',{Director:'Jo',Runtime:102})).toBe('Jo 102');
});

it.each(kinds)('%s names errors in the correct context without exposing values',kind=>{
    const subject=kind==='movie'?'Movie':'title';
    expect(()=>render(kind,'{{invalid}}',{})).toThrow('Line 1, column 1. Unknown '+subject+' field.');
    expect(()=>render(kind,'{{title}}',{Title:{private:true}})).toThrow('Check the type and size of this '+subject+' property.');
    expect(()=>render(kind,'![cover](url)',{})).toThrow('reference definitions in '+subject+' writing.');
    expect(()=>render(kind,'x'.repeat(65537),{})).toThrow('Keep the '+subject+' template at 64 KB or less.');
});

it('uses the generated Book Format and the display label of each Game copy',()=>{
    expect(mediaFields('book').find(field=>field.id==='format')).toMatchObject({key:'Format',details:true,kind:'text'});
    expect(render('book','{{format}}',{Format:'Hardcover'})).toBe('Hardcover');
    expect(readMediaField('book','format',{Format:[]})).toBeUndefined();
    expect(readMediaField('book','format',{Format:'Private/Edition.md'})).toBeUndefined();
    expect(readMediaField('game','my_copy',{'My Copy':'[[Copies/Game|My cartridge]]'})).toEqual(['My cartridge']);
    expect(render('game','{{my_copy | join:" / "}}',{'My copy':['Disc','[[Hidden/Cartridge]]']})).toBe('Disc / Cartridge');
    expect(()=>render('game','{{my_copy}}',{'My Copy':'','My copy':'Disc'})).toThrow(/disagree/u);
    expect(readMediaField('game','my_copy',{'My Copy':'Hidden/Game'})).toBeUndefined();
});

it('keeps TV guide facts local to the current note and distinct from other dates',()=>{
    expect(render('tv-show','{{first_aired}} {{release_date}}',{'First Aired':'2023','Release Date':'2024-05'})).toBe('2023 2024-05');
    expect(render('tv-season','{{date_started}}',{'Date Started':'2024-03-27'})).toBe('2024-03-27');
    expect(readMediaField('tv-season','date_started',{SeriesStarted:'2024-03-27'})).toBeUndefined();
    for(const kind of ['tv-show','tv-season','tv-episode'] as const){
        expect(render(kind,'{{summary}}',{Summary:'A storm arrives.'})).toBe('A storm arrives.');
        expect(mediaFields(kind).find(field=>field.id==='summary')?.details).toBe(false);
    }
    for(const value of [78,'78 minutes','78min','1h 18m']){
        expect(render('tv-episode','{{runtime|duration}}',{Runtime:value})).toBe('1h 18m');
    }
    expect(readMediaField('tv-episode','runtime',{Runtime:'78 minutes later'})).toBeUndefined();
    expect(readMediaField('movie','runtime',{Runtime:'78 minutes'})).toBeUndefined();
});

it.each<[TitleKind,string,string,unknown,string|string[]]>([
    ['book','subtitle','Subtitle','[[Private/Diary|Alias]]','Alias'],
    ['book','subtitle','subtitle','A [[Private/Diary.md#section|short]] story','A short story'],
    ['book','author','Authors',['[[Private/West, Lee.md#note]]','[Jo](<Private/Diary.md>)'],['West, Lee','Jo']],
    ['movie','title','title','[[Private/Friday.md#cast]]','Friday'],
    ['game','developer','Developer','[Studio](https://example.org/Private/Team)', ['Studio']],
    ['tv-show','airing_status','Airing Status','[[Private/State|Ended]]','Ended'],
    ['tv-episode','summary','Summary','Read [this](Private/Diary.md) first','Read this first']
])('%s %s exposes only visible names for %s in Details and writing',(kind,id,key,value,expected)=>{
    const fm = {[key]:value};
    expect(readMediaField(kind,id,fm)).toEqual(expected);
    expect(render(kind,'{{'+id+'}}',fm)).toBe(Array.isArray(expected)?expected.join(', '):expected);
});

it.each([
    'Private/Diary', 'Private/Diary.md', 'Alias from Hidden/Diary', '/Users/Name/Diary', 'C:\\Notes\\Diary',
    'file:///Users/Name/Diary', '../Folder/Diary', 'Library/Books/Diary', 'Folder/Subfolder/Diary',
    '[[Private/Diary|Hidden/Other]]', '[[Private/Diary|unclosed', '[Book](Private/Diary', '[[Private/Diary#part| ]]'
])('keeps unsafe catalog values out of both outputs %#',value=>{
    for(const [id,key] of [['subtitle','subtitle'],['author','Authors']]){
        const fm={[key]:id==='author'?['Jo',value]:value};
        expect(readMediaField('book',id,fm)).toBeUndefined();
        expect(()=>render('book','{{'+id+'}}',fm)).toThrow(DocumentIssue);
        expect(render('book','{{pages}}',{...fm,Pages:120})).toBe('120');
    }
});

it.each(['Face/Off','50/50','V/H/S','Fate/stay night','A / B / C','AC/DC','[Deluxe Edition]','A Study in Scarlet'])(
    'retains ordinary catalog names and title slashes %#',value=>{
        expect(readMediaField('movie','title',{Title:value})).toBe(value);
        expect(readMediaField('book','author',{Author:value})).toEqual([value]);
    });

it('accepts exactly one string in the legacy TV season Show list without exposing its target',()=>{
    const fm={Type:'tv',Season:'0/2',Show:['[[Library/TV/Show/Show.md|Show]]']};
    expect(readMediaField('tv-season','show',fm)).toBe('Show');
    expect(render('tv-season','Watching {{ show }}',fm)).toBe('Watching Show');
    expect(fm.Show).toEqual(['[[Library/TV/Show/Show.md|Show]]']);
    for(const Show of [[],[null],[3],[{}],[['[[Series]]']],['[[Series]]','[[Other]]'],['[[Series]] [[Other]]'],['Hidden/Series']]){
        expect(readMediaField('tv-season','show',{Show})).toBeUndefined();
        expect(()=>render('tv-season','{{show}}',{Show})).toThrow(DocumentIssue);
    }
    expect(()=>render('book','{{subtitle}}',{Subtitle:['text']})).toThrow(DocumentIssue);
});

it('keeps stored completion keys and token IDs separate from their labels',()=>{
    expect(mediaFields('book')).toEqual(expect.arrayContaining([
        expect.objectContaining({key:'Date Completed',id:'date_completed',label:'Date finished'}),
        expect.objectContaining({key:'TimesCompleted',id:'times_completed',label:'Times finished'})
    ]));
    expect(mediaFields('tv-episode')).toContainEqual(expect.objectContaining({key:'Completed',id:'completed',label:'Finished'}));
});
