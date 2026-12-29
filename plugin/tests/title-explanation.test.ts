import {expect,it} from 'vitest';
import {defaultTitleProfile,type TitleProfile} from '../src/media-customization';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {titleFields} from '../src/title-catalog';
import {explainField} from '../src/title-explanation';
import {titleValue} from '../src/title-values';

const field=(p:TitleProfile,id:string)=>titleFields(p).find(f=>f.id===id)!;
function explain(p:TitleProfile,id:string,fm:Record<string,unknown>,issue?:string) {
    const f=field(p,id);
    return explainField(p,f,titleValue(p,f,fm),issue);
}

it('shows the actual spelling, duration and Movie widget choice without disclosing conflicts',()=>{
    const p=defaultTitleProfile('movie');
    p.reads=[{id:'minutes',target:'runtime',propertyName:'minutes',type:'number'}];
    expect(explain(p,'runtime',{minutes:102})).toContain('Runtime uses minutes. Its value is 102 minutes. That’s 1h 42m.');
    expect(explain(p,'runtime',{minutes:102})).toContain('default');
    p.widgets.runtime='hide';
    expect(explain(p,'runtime',{minutes:102})).toContain('hide');
    p.widgets.runtime='show';
    expect(explain(p,'runtime',{minutes:102})).toContain('allow');
    expect(explain(p,'runtime',{Runtime:123,minutes:102})).toBe('Runtime and minutes disagree. Check both values.');
});

it('distinguishes missing, blank and invalid inputs and zero remaining pages',()=>{
    const p=defaultTitleProfile('book');
    const read=(fm:Record<string,unknown>)=>explain(p,'remaining_pages',fm);
    expect(read({Pages:328,'Current Page':96})).toContain('Remaining pages uses Pages − Current Page. The result is 232.');
    expect(read({Pages:328})).toContain('needs both Pages and Current Page');
    expect(read({Pages:328,'Current Page':null})).toContain('Current Page is empty.');
    expect(read({Pages:328,'Current Page':328})).toContain('The result is 0.');
    expect(read({Pages:95,'Current Page':96})).toContain('whole current page');
    p.reads=[{id:'bookmark',target:'current_page',propertyName:'Bookmark',type:'number'}];
    expect(read({pageCount:328,Bookmark:96})).toContain('pageCount − Bookmark');
    expect(read(splitMediaFrontmatter('---\nPages: !!int 328\nBookmark: 96\n---\n').fm)).toContain('YAML');
});

it('reports checkbox presence and distinguishes Details choices from placement issues',()=>{
    const p=defaultTitleProfile('game');
    const show=(issue?:string)=>explain(p,'favorite',{Favorite:false},issue);
    expect(show()).toContain('Favorite is unchecked.');
    expect(show()).toContain('Show in Details is off.');
    p.facts=['favorite'];
    expect(show()).toContain('Show in Details is on.');
    for (const issue of [
        'This note already has a Details section. Library keeps your text in place.',
        'Plain view hides Details widgets.', 'A matching row already appears in the note.',
        'Details widgets are turned off.', 'Check Details in Reading view.',
    ]) expect(show(issue)).toContain(issue);
});

it('keeps private values, unapproved keys, identifiers and unexpected messages out of explanations',()=>{
    const p=defaultTitleProfile('book');
    p.reads=[{id:'club',propertyName:'Reading group',type:'text'}];
    p.facts=['property.club'];
    const f=field(p,'property.club'), forged={...f,key:'Private',label:'Private',aliases:['Private']};
    const outputs=[
        explain(p,'property.club',{'Reading group':'Private message'}),
        explain(p,'author',{Author:['Private']}),
        explain(p,'isbn_13',{'ISBN 13':'9780141439518'}),
        explainField(p,forged,{via:'Private',value:'Private'},'Private'),
        explainField(p,forged,{via:'Private',reason:'Private',value:'Private'}),
        explainField(p,{...forged,id:'property.private'},{value:'Private'}),
    ];
    expect(outputs[0]).toContain('Reading group');
    expect(outputs.join(' ')).not.toMatch(/Private|9780141439518/u);
});
