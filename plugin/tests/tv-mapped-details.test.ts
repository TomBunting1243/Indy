import {Component, type TFile} from 'obsidian';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {bindMediaCustomization} from '../src/media-customization';
import {normalizeSettings} from '../src/settings-model';
import {mountTvNoteBody} from '../src/tv-note-body';
import type {Episode} from '../src/tv-model';
import {createMockApp, installObsidianDom} from './obsidian-mock';

beforeEach(() => {installObsidianDom();});
afterEach(() => {document.body.empty();});

type Role = 'tv-show' | 'tv-season' | 'tv-episode';
async function details(kind:Role, local:Record<string,unknown>, facts=['network','genres'], text='') {
    const m=createMockApp(), root=document.body.createDiv(), scope=new Component();
    const add=(name:string)=>m.addFile('TV/'+name+'.md','') as unknown as TFile;
    const show=add('Crossing'), season=add('One/Crossing (Season 1)'), episode=add('One/Crossing - S01E01 - Start');
    const link='[[TV/Crossing]]';
    const file=kind==='tv-show'?show:kind==='tv-season'?season:episode;
    const cache=new Map<TFile,Record<string,unknown>>([
        [show,{Series:true,Title:'Crossing',Network:['Series TV'],Genres:['Drama'],'Created By':['Alex']}],
        [season,{Season:1,Show:[link],Episodes:1}],
        [episode,{Season:1,Episode:1,Series:link}]
    ]);
    const fm=Object.assign(cache.get(file)!,local);
    m.raw.metadataCache.getFileCache=f=>({frontmatter:cache.get(f as unknown as TFile)!});
    const row:Episode={n:1,title:'Start',code:'S01E01',aired:'2022-02-18',grade:'',note:episode,runtime:'44m',
        watched:false,watchedDate:'',summary:'',reviewText:'',favorite:false,plays:0,still:''};
    const settings=normalizeSettings({});
    settings.mediaCustomization={version:1,titles:{[kind]:{facts,reads:[
        {id:'channel',propertyName:'Channel',type:'list',target:'network'},
        {id:'kinds',propertyName:'Kinds',type:'list',target:'genres'},
        {id:'creators',propertyName:'Makers',type:'list',target:'created_by'},
        ...kind==='tv-episode'?[{id:'duration',propertyName:'Length in minutes',type:'number',target:'runtime'}]:[]
    ]}}};
    const dispose=bindMediaCustomization(m.app,()=>settings);
    scope.load();
    try {
        await mountTvNoteBody(root,{kind,file,fm,scope,app:m.app,text,current:()=>true,includes:id=>id==='details',
            showOf:()=>show,seasonOfEpisode:()=>season,
            tv:{app:m.app,episodes:async()=>[row],progress:vi.fn(async()=>({seasons:[],watched:0,total:0,next:null})),
                actions:vi.fn(),seasons:vi.fn(),isMobile:()=>false,cover:()=>''}});
        return [...root.querySelectorAll('.tvb-facts dt')].map(el=>[el.textContent,el.nextElementSibling?.textContent]);
    } finally {scope.unload();dispose();}
}

describe('generated TV Details with mapped properties',()=>{
    for(const role of ['tv-show','tv-season','tv-episode'] as const) {
        it(role+' omits only selected contradictions and refuses malformed mapped values',async()=>{
            const rows=await details(role,{Network:['One'],Channel:['Two'],Genres:['Comedy'],Kinds:42});
            expect(rows).toContainEqual(['Created by','Alex']);
            expect(rows.map(([label])=>label)).not.toContain('Network');
            expect(rows.map(([label])=>label)).not.toContain('Genres');
        });
        it(role+' keeps unselected and agreeing rows once and respects authored Details',async()=>{
            const fm={Network:['One'],Channel:['Two'],Genres:['Comedy'],Kinds:['Comedy']};
            const rows=await details(role,fm,['genres']);
            expect(rows).toContainEqual(['Network','One']);
            expect(rows.filter(([label])=>label==='Genres')).toEqual([['Genres','Comedy']]);
            expect(await details(role,fm,['genres'],'## Details\nMy own notes')).toEqual([]);
        });
    }
    it('refuses contradictory episode Runtime and Created by without dropping unrelated rows',async()=>{
        const rows=await details('tv-episode',{Runtime:45,'Length in minutes':50,'Created By':['Alex'],Makers:['Casey']},
            ['runtime','created_by']);
        expect(rows).toContainEqual(['Network','Series TV']);
        expect(rows.map(([label])=>label)).not.toContain('Runtime');
        expect(rows.map(([label])=>label)).not.toContain('Created by');
    });
    for(const role of ['tv-season','tv-episode'] as const) {
        it(role+' prefers valid local mappings and retains ordinary missing-value fallback',async()=>{
            const rows=await details(role,{Channel:['My TV'],Kinds:['Mystery']});
            expect(rows).toContainEqual(['Series','Crossing']);
            expect(rows.filter(([label])=>label==='Network')).toEqual([['Network','My TV']]);
            expect(rows.filter(([label])=>label==='Genres')).toEqual([['Genres','Mystery']]);
            expect(await details(role,{})).toContainEqual(['Network','Series TV']);
        });
    }
});
