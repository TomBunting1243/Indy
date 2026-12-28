import {expect,it} from 'vitest';
import {defaultTitleProfile,type TitleKind} from '../src/media-customization';
import {titleNoteBody} from '../src/title-note-body-model';
import {tvSampleFacts} from '../src/tv-note-body-model';
import {gameBodyFacts} from '../src/game-note-body-model';
import {addTitleFacts,gameFactId,selectedTitleFacts} from '../src/title-widget-facts';

function selected(kind:TitleKind,fm:Record<string,unknown>,facts:string[],keys:boolean) {
    return selectedTitleFacts({...defaultTitleProfile(kind),facts},fm,keys);
}

for (const keys of [true,false]) {
    it('keeps Book Publication with its exact source and a distinct publish year, keys='+keys,()=>{
        const fm={'Release Date':'2022-01-24','Publish Year':'1950',Pages:250};
        const extra=selected('book',fm,['release_date','year','pages'],keys);
        const body=titleNoteBody('book','',fm,'',true,undefined,false,extra,true);
        expect(body.facts.map(row=>row.label)).toEqual(['Publication',keys?'Publish Year':'Publish year','Length']);
        expect(body.facts[0].value).not.toBe(fm['Release Date']);
        expect(body.facts[1].value).toBe('1950');
        const fallback={'Publish Year':'1994',Author:['Lee']};
        const additions=selected('book',fallback,['year'],keys);
        expect(titleNoteBody('book','',fallback,'',true,undefined,false,additions,true).facts.map(row=>row.label))
            .toEqual(['Publication','Author']);
    });
    it('keeps the existing episode air date and its rich display, keys='+keys,()=>{
        const fm={Type:'tv-episode',Code:'S01E02','Date Aired':'2024-04-05'};
        const native=tvSampleFacts('tv-episode',fm);
        const rows=addTitleFacts(native,selected('tv-episode',fm,['date_aired'],keys),true);
        expect(rows).toHaveLength(native.length);
        expect(rows[0]).toBe(native.find(row=>row.label==='Air date'));
    });
    it('uses the real source of show dates and only suppresses that source, keys='+keys,()=>{
        const fm={Type:'tv-show','Release Date':'1990-11-02',Started:'2025-01-01','Date Completed':'2025-12-31'};
        const ids=['date_completed','date_started','release_date','first_aired'];
        const stock=tvSampleFacts('tv-show',fm);
        const rows=addTitleFacts(stock,selected('tv-show',fm,ids,keys),true);
        expect(rows.map(row=>row.label)).toEqual(['Finished','Started','First aired']);
        const distinct={...fm,'First Aired':'1990-01-01'};
        const additional=addTitleFacts(tvSampleFacts('tv-show',distinct),selected('tv-show',distinct,ids,keys),true);
        expect(additional.map(row=>row.label)).toEqual(['Finished','Started',keys?'Release Date':'Release date','First aired']);
        expect(additional[2].value).toBe(fm['Release Date']);
    });
    it('keeps season start, finish, episode count and first air date once, keys='+keys,()=>{
        const fm={Type:'tv-season',Season:'2',Episodes:5,'season-started':'2026-01-02','Date Completed':'2026-03-14','Date Aired':'1991-03-04'};
        const native=tvSampleFacts('tv-season',fm);
        const rows=addTitleFacts(native,selected('tv-season',fm,['date_started','date_completed','date_aired','episodes'],keys));
        expect(rows).toEqual(native);
    });
}

it('maps the Game release fallback, keeps separate launch dates and distinguishes hardware from dates played',()=>{
    const render=(fm:Record<string,unknown>)=>{
        const stock=gameBodyFacts('',fm).details.map(([label,value])=>({label,value,fieldId:gameFactId(label,fm)}));
        return addTitleFacts(stock,selected('game',fm,['original_release','release_date','year','primary_platform','played_on'],false),true);
    };
    const fm={'Release Date':'2024-01-01','Release Year':'2024',Edition:'Box','Primary Platform':'PC','Played On':['2026-12-24']};
    const values=render(fm);
    expect(values.map(row=>row.label)).toEqual(['Original release','Release year','Played on','Played on','Edition']);
    expect(values[2].value).toEqual(['PC']);
    expect(values[3].value).toBe('2026-12-24');
    expect(render({...fm,'Original Release':'1984'}).map(row=>row.label).slice(0,3)).toEqual(['Original release','Release date','Release year']);
    expect(render({'Release Year':'1990'}).map(row=>row.label)).toEqual(['Original release']);
});

it('keeps a selected Movie Year from duplicating the fallback Release date but retains a distinct year next to a release',()=>{
    const fm={Year:2024};
    const additions=selected('movie',fm,['year'],false);
    const facts=(props:Record<string,unknown>)=>titleNoteBody('movie','',props,'',false,undefined,false,additions,true).facts;
    expect(facts(fm).map(row=>row.label)).toEqual(['Release date']);
    expect(facts({...fm,'Release Date':'2023-12-31'}).map(row=>row.label)).toEqual(['Year','Release date']);
});
