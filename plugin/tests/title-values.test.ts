import {expect,it} from 'vitest';
import {createMockApp} from './obsidian-mock';
import {DEFAULT_SETTINGS} from '../src/settings';
import {tableFacts} from '../src/title-table-facts';
import {noteLines} from '../src/page-rhythm';
import {bindMediaCustomization,defaultTitleProfile,type TitleProfile} from '../src/media-customization';
import {titleFields} from '../src/title-catalog';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {titleValue} from '../src/title-values';
import {selectedTitleFacts} from '../src/title-widget-facts';
import {titleNoteBody} from '../src/title-note-body-model';
import {generatedMovieFacts,movieDetailsKey} from '../src/movie-widget-details';

type Fields=Record<string,unknown>;
const book=():TitleProfile=>({...defaultTitleProfile('book'),reads:[
    {id:'club',propertyName:'Book club',type:'text'},
    {id:'is_lent',propertyName:'Lent',type:'checkbox'},
    {id:'votes',propertyName:'Votes',type:'number'},
    {id:'length',propertyName:'Sheets',type:'number',target:'pages'},
    {id:'place',propertyName:'Bookmark',type:'number',target:'current_page'},
],facts:['remaining_pages','property.club','property.is_lent','property.votes']});
const movie=():TitleProfile=>({...defaultTitleProfile('movie'),reads:[
    {id:'minutes',propertyName:'minutes',type:'number',target:'runtime'},
    {id:'filmmakers',propertyName:'Filmmakers',type:'list',target:'director'},
    {id:'categories',propertyName:'Kinds',type:'list',target:'genres'},
]});
function value(p:TitleProfile,id:string,fm:Fields) {
    return titleValue(p,titleFields(p).find(f=>f.id===id)!,fm);
}
const yaml=(raw:string)=>splitMediaFrontmatter('---\n'+raw+'\n---\n').fm;

it('uses the approved spelling, preserves exact text, false and zero and never follows unrelated keys',()=>{
    const p=book(), fm={Sheets:328,Bookmark:96,'Book club':'007',Lent:false,Votes:0,get Secret(){throw Error('private');}};
    expect(value(p,'remaining_pages',fm)).toEqual({value:'232',via:'Sheets − Bookmark'});
    expect(selectedTitleFacts(p,fm).map(row=>row.value)).toEqual(['232','007','false','0']);
    expect(value(p,'remaining_pages',{Pages:328,'Current Page':328}).value).toBe('0');
    expect(value(p,'property.club',{'Book Club':'not approved'}).absence).toBe('missing');
    expect(value(p,'property.club',{'Book club':''}).absence).toBe('blank');
    expect(value(p,'property.club',Object.create({'Book club':'inherited'}) as Fields).absence).toBe('missing');
});
it.each([{Sheets:328,Pages:null},{Sheets:330,Pages:328},{Sheets:'328'},{Sheets:327.5},{Sheets:0},{Sheets:95}])(
    'omits invalid page data while preserving unrelated properties',fm=>{
        const p=book(), fields={...fm,Bookmark:96,Lent:false};
        expect(selectedTitleFacts(p,fields).map(row=>row.value)).toEqual(['false']);
    });
it.each(['Private/path.md','[[hidden|name]]','wrong\nline','a'.repeat(16385),['b',3],{other:'private'}].map(raw=>[raw] as [unknown]))(
    'refuses unsafe approved values and never discloses their contents',raw=>{
        const p=book(), reason=value(p,'property.club',{'Book club':raw}).reason;
        expect(reason).toBeTruthy();
        expect(reason).not.toMatch(/hidden|private|wrong/iu);
    });
it('checks both inputs and the concrete source syntax before resolving a calculation',()=>{
    const p=book(), fields=yaml('Bookmark: 96\nSheets: !!int 328\nLent: false');
    expect(selectedTitleFacts(p,fields).map(row=>row.value)).toEqual(['false']);
});
it('keeps Movie widget precedence, agreeing aliases and single generated rows',()=>{
    const p=movie(), fm={minutes:102,Filmmakers:['Alex Lee'],Kinds:['Comedy']};
    const rows=(fields:Fields)=>generatedMovieFacts({...p,selected:p},fields,[]).map(r=>r.value);
    expect(rows(fm)).toEqual(['Comedy']);
    p.widgets.runtime=p.widgets.director='show';
    expect(rows({...fm,Runtime:102})).toEqual(['102 min','Alex Lee','Comedy']);
    expect(rows({...fm,Runtime:0})).toEqual(['Alex Lee','Comedy']);
    expect(rows({...fm,Filmmakers:'Alex Lee'})).toEqual(['102 min','Comedy']);
    expect(rows(yaml('minutes: !!int 102\nFilmmakers: [Alex Lee]'))).toEqual(['Alex Lee']);
    const config={...p,selected:p};
    expect(movieDetailsKey(config,yaml('minutes: !!int 102'))).not.toContain('102');
    expect(generatedMovieFacts({...p,selected:p},fm,[{label:'Runtime',value:'102 min'}]).filter(r=>r.label==='Runtime')).toHaveLength(1);
    p.widgets.runtime=p.widgets.director='hide';
    p.widgets.genres=false;
    expect(rows(fm)).toEqual([]);
});
it('reconciles approved mappings before stock Movie rows can win a label collision',()=>{
    const p=movie();
    p.reads!.push({id:'premiere',propertyName:'Premiere',type:'date',target:'release_date'});
    const config={...p,selected:p};
    const fm={Year:2024,Premiere:'2024-03-05',Genres:['Drama'],Kinds:['Comedy']};
    const rows=titleNoteBody('movie','',fm,'',true,config).facts;
    expect(rows.map(row=>[row.label,row.value])).toEqual([['Release date','5 Mar 2024']]);
    const agreed=titleNoteBody('movie','',{...fm,Kinds:['Drama']},'',true,config).facts;
    expect(agreed.filter(row=>row.label==='Genres')).toEqual([{label:'Genres',value:'Drama'}]);
    expect(titleNoteBody('movie','## Details\n\nMy own words.',fm,'',true,config).facts).toEqual([]);
    const authored=[{label:'Genres',value:'My genres'},{label:'Release date',value:'My date'}];
    expect(generatedMovieFacts(config,fm,authored,true)).toEqual(authored);
    const unsafe=yaml('Year: 2024\nPremiere: !!str 2024-03-05\nGenres: [Drama]\nKinds: !!seq [Drama]');
    expect(titleNoteBody('movie','',unsafe,'',true,config).facts).toEqual([]);
});

it('keeps chosen properties with stock and calculated names distinct in generated and managed Details',()=>{
    const profile=defaultTitleProfile('book');
    profile.reads=[{id:'length',propertyName:'Length',type:'number'},
        {id:'remaining_pages',propertyName:'Remaining pages',type:'number'}];
    profile.facts=['property.length','remaining_pages','property.remaining_pages'];
    const text='---\nType: book\nBook Schema Version: 1\nPages: 328\nCurrent Page: 96\nLength: 12\nRemaining pages: 3\n---\n\n## Details\n\n| Property | Value |\n| --- | --- |\n| Pages | 328 |';
    const fm=splitMediaFrontmatter(text).fm;
    const extra=selectedTitleFacts(profile,fm);
    const generated=(first:boolean)=>titleNoteBody('book','',fm,'',true,undefined,false,extra,first).facts.map(r=>[r.label,r.value]);
    const custom=[['Length (from my notes)','12'],['Remaining pages','232'],['Remaining pages (from my notes)','3']];
    expect(generated(false)).toEqual([['Length','328 pages'],...custom]);
    expect(generated(true)).toEqual([...custom,['Length','328 pages']]);
    const {app}=createMockApp();
    const release=bindMediaCustomization(app,()=>({...DEFAULT_SETTINGS,mediaCustomization:{version:1,titles:{book:{reads:profile.reads,facts:profile.facts}}}}));
    try {
        const facts=(raw:string)=>tableFacts(app,'book',noteLines(raw,false),11);
        expect(facts(text)?.stock).toEqual([{label:'Pages',value:'328'}]);
        expect(facts(text)?.added.map(row=>[row.label,row.value])).toEqual(custom);
        expect(facts(text.replace('| Pages | 328 |','| Pages | My own words |'))).toBeUndefined();
    } finally {release();}
});
