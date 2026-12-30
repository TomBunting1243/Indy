import {it,expect} from 'vitest';
import {Component,type TFile} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {mountGameNoteBody} from '../src/game-note-body';
import {mountTitleNoteBody} from '../src/title-note-body';
import {bindMediaCustomization,defaultTitleProfile} from '../src/media-customization';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {DEFAULT_SETTINGS} from '../src/settings';
import {noteLines} from '../src/page-rhythm';
import {tableFacts} from '../src/title-table-facts';

function mount(kind:'game'|'book',fields:string,body='',selected=true) {
    installObsidianDom();
    const h=createMockApp(),root=document.body.createDiv(),scope=new Component();
    scope.load();
    const text='---\nType: '+kind+'\n'+fields+'\n---\n'+body;
    const file=h.addFile('Library/'+(kind==='game'?'Video Games':'Books')+'/Book.md',text) as unknown as TFile;
    const {fm}=splitMediaFrontmatter(text),p=defaultTitleProfile(kind);
    p.reads=kind==='game'?[{propertyName:'Makers',target:'developer',type:'list',id:'makers'},
        {propertyName:'Press',target:'publisher',type:'list',id:'press'}]:[{propertyName:'Sheets',target:'pages',type:'number',id:'sheets'}];
    p.facts=selected?p.reads.map(r=>r.target!):[];
    const settings=structuredClone(DEFAULT_SETTINGS);
    settings.mediaCustomization={version:1,titles:{[kind]:{reads:p.reads,facts:p.facts}}};
    scope.register(bindMediaCustomization(h.app,()=>settings));
    try {
        const args={app:h.app,file,text,fm,kind,scope,current:()=>true};
        if(kind==='game') mountGameNoteBody(root,args);
        else mountTitleNoteBody(root,args);
        const table=tableFacts(h.app,kind,noteLines(text,false),text.split('\n').indexOf('| Property | Value |'));
        expect(h.writes).toEqual([]);
        return {rows:[...root.querySelectorAll('dt')].map(n=>[n.textContent,n.nextElementSibling?.textContent]),table};
    } finally {scope.unload();root.remove();}
}

it('mounts selected mapped Game companies once and deduplicates actual named credits',()=>{
    const fields='Makers: [North Studio]\nPress: [South Studio]';
    const rows=[['Developer','North Studio'],['Publisher','South Studio']];
    expect(mount('game',fields).rows).toEqual(rows);
    expect(mount('game',fields,'',false).rows).toEqual([]);
    expect(mount('game',fields+'\nDeveloper: [North Studio]').rows).toEqual([rows[1],rows[0]]);
    expect(mount('game',fields,'## Credits\nDeveloper: North Studio').rows).toEqual([rows[1]]);
    expect(mount('game',fields,'## Details\nMy words').rows).toEqual([]);
    expect(mount('game',fields+'\nDeveloper: [Other]').rows).toEqual([rows[1]]);
    expect(mount('game','Makers: !!seq [North Studio]').rows).toEqual([]);
});

it('adds a mapped company beside a recognized table only when not already credited',()=>{
    const fields='Game Schema Version: 1\nMakers: [North Studio]\nPlatforms: [PC]';
    const table='## Details\n\n| Property | Value |\n| --- | --- |\n| Platforms | PC |';
    expect(mount('game',fields,table).table?.added).toMatchObject([{value:'North Studio'}]);
    expect(mount('game',fields,table+'\n\n## Credits\nDeveloper: North Studio').table).toBeUndefined();
    expect(mount('game',fields,table.replace(' PC ',' My edition ')).table).toBeUndefined();
});

it('omits a conflicting selected Book length while preserving independent rows and unselected native data',()=>{
    const fields='Sheets: 300\nPages: 328\nAuthor: [Nora]';
    expect(mount('book',fields).rows).toEqual([['Author','Nora']]);
    expect(mount('book',fields,'',false).rows).toEqual([['Length','328 pages'],['Author','Nora']]);
    expect(mount('book',fields.replace('300','328')).rows).toEqual([['Length','328 pages'],['Author','Nora']]);
    expect(mount('book','Sheets: 300').rows).toEqual([['Pages','300']]);
});
