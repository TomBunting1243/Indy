import {describe,it,expect} from 'vitest';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {sectionProperties} from '../src/ready-section';
import {selectedTitleFacts} from '../src/title-widget-facts';
import {defaultTitleProfile} from '../src/media-customization';
import {defaultMovieCustomization} from '../src/movie-customization';
import {generatedMovieFacts,movieDetailsKey} from '../src/movie-widget-details';

describe('only direct YAML may supply a selected detail',()=>{
    it.each(['Subtitle: *hidden','Subtitle: !!str confidential','Subtitle: &private confidential',
        'Author: [*hidden]','Author: [Public, *hidden]','Author:\n  - !!str confidential','Author:\n  - *hidden'])(
        'omits %s without hiding an ordinary selected property',line=>{
            const raw='\uFEFF---\nType: book\nPrivate: &hidden confidential\n'+line+'\nCurrent Page: 96\n---\n\nMy writing.';
            const p=defaultTitleProfile('book');
            p.facts=['subtitle','author','current_page'];
            for(const source of [raw,raw.replaceAll('\n','\r\n')]){
                const {fm}=splitMediaFrontmatter(source);
                expect(fm.Subtitle??fm.Author).toBeTruthy();
                for(const fields of [fm,sectionProperties(source)!]){
                    expect(selectedTitleFacts(p,fields).map(row=>row.value)).toEqual(['96']);
                    expect(selectedTitleFacts(p,fields,true).map(row=>row.value)).toEqual(['96']);
                }
            }
        });
    it('does not interpret quoted punctuation or comments as aliases',()=>{
        const raw='---\nType: book\nAuthor: ["Mo & Jo"] # *hidden\n"Subtitle": "*Three!"\nPrivate: &p secret\nOther: *p\n---\n';
        const p=defaultTitleProfile('book');
        p.facts=['author','subtitle'];
        expect(selectedTitleFacts(p,splitMediaFrontmatter(raw).fm).map(row=>row.value)).toEqual(['Mo & Jo','*Three!']);
    });
    it('keeps unsafe values out of Movie Details and its Live Preview comparison key',()=>{
        const config=defaultMovieCustomization();
        config.widgets.director='show';
        config.widgets.runtime='show';
        config.fields=[{key:'Guests',id:'guests',type:'list',show:true,ask:false},{key:'Screen',id:'screen',type:'number',show:true,ask:false}];
        const raw='---\nType: movie\nPrivate: &person confidential\nMinutes: &number 43\nDirector: [*person]\nRuntime: *number\nGuests: [*person]\nScreen: 7\n---\n';
        const fields=splitMediaFrontmatter(raw).fm;
        expect(generatedMovieFacts(config,fields,[])).toEqual([{label:'Screen',value:'7'}]);
        expect(movieDetailsKey(config,fields)).not.toMatch(/confidential|43 min/u);
    });
});
