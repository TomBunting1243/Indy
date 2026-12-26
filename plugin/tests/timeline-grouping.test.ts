import type {TFile} from 'obsidian';
import {expect,it} from 'vitest';
import type {LibraryBaseEntry} from '../src/bases-model';
import {buildTimelineModel,timelineGroups} from '../src/bases-timeline';

function game(path:string,date?:string):LibraryBaseEntry {
    return {file:{path} as TFile,properties:{Date:date},title:path,medium:'game',year:'',status:'',cover:'',grade:'',favorite:false,progress:null,fact:'',queuePosition:null,dateAdded:''};
}

it('formats every group and the overall list with one lazy formatter per model',()=>{
    const entries=[game('a','2026-01-01'),game('b','2025-12-31')];
    const options={dateProperties:{game:'Date'},groups:[{key:'0',label:'All',entries},{key:'1',label:'Some',entries:entries.slice(1)}]};
    const original=Intl.DateTimeFormat;
    let calls=0;
    Intl.DateTimeFormat=new Proxy(original,{construct(target,args){calls++;return Reflect.construct(target,args);}});
    try {
        buildTimelineModel([game('undated')],{dateProperties:options.dateProperties});
        expect(calls).toBe(0);
        const model=buildTimelineModel(entries,{...options,locale:'en-US'});
        expect(model.months.map(month=>month.label)).toEqual(['January 2026','December 2025']);
        expect(model.nativeGroups?.map(group=>group.months.map(month=>month.label))).toEqual([['January 2026','December 2025'],['December 2025']]);
        expect(calls).toBe(1);
        expect(buildTimelineModel(entries,{...options,locale:'fr-FR'}).months[0].label).toBe('janvier 2026');
        expect(calls).toBe(2);
    } finally {Intl.DateTimeFormat=original;}
});

it('indexes only keyed draws and retains first matches, group order and repeated memberships',()=>{
    const a=game('a'),b=game('b'),duplicate={...a,title:'later'},missing=game('a');
    let reads=0;
    const entries=[a,duplicate,b].map(entry=>({...entry,get file(){reads++;return entry.file;}}));
    const group={key:'Second',hasKey:()=>true,entries:[b,a,missing,a]};
    expect(timelineGroups(entries,[{...group,hasKey:()=>false}])).toBeUndefined();
    expect(reads).toBe(0);
    const groups=timelineGroups(entries,[group,{...group,key:'First',entries:[a]}]);
    expect(reads).toBe(entries.length);
    expect(groups).toEqual([
        {key:'0',label:'Second',entries:[entries[2],entries[0],entries[0]]},
        {key:'1',label:'First',entries:[entries[0]]},
    ]);
    expect(groups?.[0].entries[1]).toBe(entries[0]);
});
