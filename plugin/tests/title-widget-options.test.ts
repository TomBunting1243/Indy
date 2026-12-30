import {tvSampleFacts} from '../src/tv-note-body-model';
import {renderAwards} from '../src/page-rhythm';
import {bindMovieCustomization,defaultMovieCustomization} from '../src/movie-customization';
import {customMovieDetails,generatedMovieFacts} from '../src/movie-widget-details';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Component, MarkdownRenderer, type TFile} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {bindMediaCustomization,defaultTitleProfile,refreshMediaCustomization,type TitleKind} from '../src/media-customization';
import {DEFAULT_SETTINGS} from '../src/settings';
import {bindWidgetSettings,type WidgetSettings} from '../src/widget-settings';
import {addTitleFacts,selectedTitleFacts, historyLimit} from '../src/title-widget-facts';
import {summaryThreshold,artworkGrid} from '../src/title-widget-display';
import {renderReviewLine,reviewFacts} from '../src/review-line';
import {renderQuickNote} from '../src/quick-note-callout';
import {enhanceCast,renderCompanies,syncCompanyHides,type CompanyIndex} from '../src/credits-widget';
import {mountTitleNoteBody} from '../src/title-note-body';

beforeEach(() => installObsidianDom());
afterEach(() => {document.body.empty(); vi.restoreAllMocks();});

function fixture(prefs:WidgetSettings) {
    const {app} = createMockApp();
    bindWidgetSettings(app,{read:()=>prefs,revision:()=>''});
    return app;
}

it.each<[TitleKind,string,Record<string,unknown>,string]>([
    ['movie','writer',{Writer:['[[People/Author|Rae]]','Sue']},'Rae, Sue'],
    ['book','current_page',{'Current Page':0},'0'],
    ['game','time_played',{'Time Played':1.5},'1.5 h'],
    ['tv-show','network',{Network:['West','East']},'West, East'],
    ['tv-season','episodes',{Episodes:9},'9'],
    ['tv-episode','episode_number',{'Episode Number':2},'2']
])('reads only selected %s properties in order and skips absent or invalid values',(kind,id,fm,value)=>{
    const profile=defaultTitleProfile(kind);
    profile.facts=['rating',id,'title','status.label','status.value'];
    expect(selectedTitleFacts(profile,{...fm,Rating:{bad:true},Status:'Imported'}).map(row=>row.value))
        .toEqual([value,'Imported','Imported']);
});

it('refreshes newly selected Book details and gives authored Details priority',()=>{
    const {app,addFile}=createMockApp();
    const file=addFile('Library/Books/Test.md','') as unknown as TFile;
    const settings=structuredClone(DEFAULT_SETTINGS);
    const unbind=bindMediaCustomization(app,()=>settings);
    const root=document.body.createDiv(),scope=new Component();
    const fm={Type:'book',Status:'Queue',Author:['Lee','Sue'],'Current Page':0};
    const draw=(text='')=>mountTitleNoteBody(root,{app,scope,file,kind:'book',current:()=>true,text,fm});
    draw();
    expect(root.textContent).not.toContain('Current Page');
    settings.mediaCustomization={version:1,titles:{book:{facts:['current_page','author']}},options:{book:{'details.keys':true,'details.first':true}}};
    refreshMediaCustomization(app); draw();
    expect(root.querySelector('dt')?.textContent).toBe('Current Page');
    expect(root.querySelector('dd')?.textContent).toBe('0');
    expect(root.textContent).toContain('Lee, Sue');
    draw('## Details\n\nMy [[notes]]');
    expect(root.querySelector('dt')).toBeNull();
    unbind();
});

it('keeps notes and manual links intact inside expandable initial excerpts',async()=>{
    const app=fixture({all:{'review.grade':false,'quick-note.excerpt':'120'},movie:{'viewing-notes.excerpt':'120'}});
    const host=document.body.createDiv(),text='Long note '.repeat(15).trim();
    renderReviewLine(host,reviewFacts({Rating:'A','Viewing Notes':text},'movie'),vi.fn(),app,'movie');
    expect(host.querySelector('.library-review-grade')).toBeNull();
    expect(host.querySelector('details p')?.textContent).toBe(text);
    const book=document.body.createDiv();
    renderReviewLine(book,reviewFacts({Rating:'A','Viewing Notes':text},'book'),vi.fn(),app,'book');
    expect(book.querySelector('details,.library-review-grade')).toBeNull();
    expect(book.textContent).toBe(text);
    const link=document.createElement('a');
    link.textContent=text;
    vi.spyOn(MarkdownRenderer,'render').mockImplementation(async (_app,_text,node)=>{
        const callout=node.createDiv({cls:'callout'});
        callout.dataset.callout='quick-note';
        callout.createDiv({cls:'callout-content'}).append(link);
    });
    const quick=document.body.createDiv();
    await renderQuickNote(quick,text,app,'test.md',new Component(),'movie');
    const fold=quick.querySelector('details')!;
    fold.querySelector('summary')!.click();
    expect(fold.open).toBe(true);
    expect(fold.querySelector('a')).toBe(link);
});

it('preserves cast anchors and expands cast and history independently',()=>{
    const app=fixture({movie:{'credits.roles':false,'credits.names':'3','history.rows':'3'}});
    const host=document.body.createDiv(),p=host.createEl('p'),table=host.createEl('table'),body=table.createEl('tbody');
    const lines:string[]=[];
    for(let n=0;n<5;n++){
        p.createEl('strong',{text:'Role:'}); p.createEl('a',{text:'Actor '+n}); p.createEl('br');
        lines.push('**Role:** [[Actor '+n+']]');
        body.createEl('tr').createEl('td',{text:String(n)});
    }
    const links=[...p.querySelectorAll('a')];
    expect(enhanceCast(host,false,lines,app,'movie')).toBe(1);
    expect(host.querySelector('.library-credit-role')).toBeNull();
    expect(host.querySelectorAll('.library-credit.is-hidden')).toHaveLength(2);
    historyLimit(table,app,'movie');
    expect(body.rows[3].hidden).toBe(true);
    host.querySelector<HTMLButtonElement>('button')!.click();
    expect(host.querySelectorAll('.library-credit.is-hidden')).toHaveLength(0);
    expect([...host.querySelectorAll('a')]).toEqual(links);
    expect(body.rows[3].hidden).toBe(true);
    (table.nextElementSibling as HTMLButtonElement).click();
    expect(body.rows[3].hidden).toBe(false);
});

it('applies eligible shared options, kind overrides and stock defaults',()=>{
    const app=fixture({all:{'summary.length':'short','artwork.size':'large'},game:{'summary.length':'full'}});
    expect(summaryThreshold(app,'movie')).toBe(250);
    expect(summaryThreshold(app,'game')).toBe(Infinity);
    expect(summaryThreshold(app,'article')).toBe(520);
    const grid=Object.assign(document.createElement('div'),{setCssStyles:vi.fn()});
    artworkGrid(grid,app,'tv-episode');
    expect(grid.setCssStyles).not.toHaveBeenCalled();
    artworkGrid(grid,app,'book');
    expect(grid.setCssStyles).toHaveBeenCalledWith({gridTemplateColumns:expect.stringContaining('200px')});
});

it('keeps false personal Movie values alongside opted-in catalog facts and skips conflicting status labels',()=>{
    const {app}=createMockApp();
    const settings=structuredClone(DEFAULT_SETTINGS),movie=defaultMovieCustomization();
    movie.fields=[{id:'own',key:'Own copy',type:'checkbox',ask:false,show:true}];
    movie.labels.Queue='Up next';
    settings.movieCustomization=movie;
    settings.mediaCustomization={version:1,titles:{movie:{facts:['writer','status.label']}}};
    const removeMovie=bindMovieCustomization(app,()=>movie);
    const removeSettings=bindMediaCustomization(app,()=>settings);
    const fm={Type:'movie','Own copy':false,Writer:'Rae',Status:'Queue'};
    const config=customMovieDetails(app)!;
    expect(generatedMovieFacts(config,fm,[]).map(item=>item.value)).toEqual(['false','Rae','Up next']);
    expect(generatedMovieFacts(config,{...fm,type:'game'},[]).at(-1)?.value).toBe('Queue');
    removeSettings(); removeMovie();
});

it('keeps manually hidden games out of limited company shelves, even while expanded',()=>{
    const h=createMockApp(),file=h.addFile('Library/Video Games/Current.md','') as unknown as TFile;
    const titles=Array.from({length:6},(_,i)=>h.addFile('Library/Video Games/Test '+i+'.md','') as unknown as TFile);
    const release=bindWidgetSettings(h.app,{read:()=>({game:{'game-credits.roles':false,'game-credits.limit':'3'}}),revision:()=>''});
    h.raw.metadataCache.getFileCache=()=>({frontmatter:{Type:'game',Developer:['Small worlds']}});
    const index={targetOf:()=>({key:'small',name:'Small worlds'}),titlesOf:()=>titles} as unknown as CompanyIndex;
    const root=document.body.createDiv();
    root.createEl('p',{text:'Small worlds'});
    expect(renderCompanies(root,file,{app:h.app,index,cover:()=>'',compact:false},'game','Developer')).toBe(1);
    syncCompanyHides(root,new Set([titles[1].path]));
    const shown=()=>[...root.querySelectorAll<HTMLElement>('.library-company-cover:not([hidden])')].map(tile=>tile.dataset.path);
    expect(root.querySelector('.library-company-roles')).toBeNull();
    expect(shown()).toEqual([titles[0].path,titles[2].path,titles[3].path]);
    const more=root.querySelector<HTMLButtonElement>('.library-company-all')!;
    more.scrollIntoView=vi.fn();
    expect(more.textContent).toBe('See all 5');
    more.click();
    expect(shown()).toHaveLength(5);
    expect(shown()).not.toContain(titles[1].path);
    more.click();
    expect(shown()).toHaveLength(3);
    expect(more.textContent).toBe('See all 5');
    release();
});

it('changes only award icons on reused rows and keeps the exact authored link',()=>{
    const prefs:WidgetSettings={movie:{'linked-facts.award-icons':false}};
    const app=fixture(prefs),host=document.createElement('div');
    const row=host.createEl('ul').createEl('li'),link=row.createEl('a',{text:'Lifetime achievement'});
    row.append(' · Won');
    renderAwards(host,app);
    expect(row.querySelector('.library-award-icon')).toBeNull();
    expect(row.querySelector('.library-award-result')?.textContent).toBe('Won');
    delete prefs.movie;
    renderAwards(host,app);
    expect(row.querySelectorAll('.library-award-icon')).toHaveLength(1);
    prefs.movie={'linked-facts.award-icons':false};
    renderAwards(host,app);
    expect(row.querySelector('.library-award-icon')).toBeNull();
    expect(row.querySelector('a')).toBe(link);
    expect(row.querySelectorAll('.library-award-result')).toHaveLength(1);
});

it('moves existing generated Book facts in selection order and restores the stock order without changing rich rows',()=>{
    const stock=[{label:'Length',value:'42 pages'},{label:'Author',value:'Lee',url:'https://example.org/lee'},{label:'Publisher',value:'West'}];
    const extra=[{label:'Publisher',value:'West'},{label:'Author',value:'Lee'},{label:'Current page',value:'0'}];
    const first=addTitleFacts(stock,extra,true);
    expect(first.map(row=>row.label)).toEqual(['Publisher','Author','Current page','Length']);
    expect(first[1]).toBe(stock[1]);
    expect(addTitleFacts(stock,extra).map(row=>row.label)).toEqual(['Length','Author','Publisher','Current page']);
    expect(addTitleFacts(stock,[],true)).toBe(stock);
});

it('uses the local TV sample and preserves generated units and one network row',()=>{
    const profile=defaultTitleProfile('tv-episode');
    profile.facts=['network','runtime'];
    const fm={Type:'tv-episode',Code:'S02E01',Runtime:42,Network:['West']};
    const stock=tvSampleFacts(profile.kind,fm);
    const rows=addTitleFacts(stock,selectedTitleFacts(profile,fm),true);
    expect(rows.slice(0,2)).toMatchObject([{label:'Network',value:'West'},{label:'Runtime',value:'42 min'}]);
    expect(rows.filter(row=>row.label==='Network')).toHaveLength(1);
});
