import {afterEach,expect,it,vi} from 'vitest';
import {Component,type MarkdownPostProcessorContext} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {noteCallout,pageRhythm,renderFieldSummary} from '../src/page-rhythm';
import {bindWidgetSettings} from '../src/widget-settings';
import {titleWidgets} from '../src/title-widget-options';

installObsidianDom();
afterEach(()=>{vi.unstubAllGlobals();document.body.replaceChildren();});

const words='A'.repeat(303);
function layout() {
    let height=0, natural=0;
    const watchers=new Map<Element,()=>void>();
    vi.stubGlobal('ResizeObserver',class {
        constructor(private readonly draw:()=>void){}
        observe(p:Element){watchers.set(p,this.draw);}
        disconnect(){for(const [p,draw] of watchers) if(draw===this.draw) watchers.delete(p);}
    });
    return {watchers, measure(p:Element){
        Object.defineProperties(p,{clientHeight:{get:()=>height},scrollHeight:{get:()=>natural}});
    }, resize(h:number,n:number){height=h;natural=n;for(const draw of watchers.values()) draw();}};
}

it.each([false,true])('measures the actual Reading paragraph at mount and resize (callout %s)',callout=>{
    const box=layout(),m=createMockApp(),scope=new Component();scope.load();
    const path='Library/Movies/Bay.md', text=callout?'> [!summary]\n> '+words:words;
    m.addFile(path,text);
    scope.register(bindWidgetSettings(m.app,{read:()=>({all:{'summary.length':'short'}}),revision:()=>''}));
    const draw=pageRhythm({app:m.app,kindOf:()=> 'movie',tv:()=>null});
    const root=document.createElement('div');
    const parent=callout ? root.createDiv({cls:'callout',attr:{'data-callout':'summary'}}).createDiv('callout-content') : root;
    const p=parent.createEl('p'), em=p.createEl('em',{text:words});
    box.measure(p);
    const context:MarkdownPostProcessorContext={
        docId:'bay',sourcePath:path,frontmatter:null,
        getSectionInfo:()=>({text,lineStart:0,lineEnd:callout?1:0}),
        addChild:child=>{scope.addChild(child);}
    };
    draw(root,context);
    const more=root.querySelector('button')!;
    expect(more.hidden).toBe(true);
    expect(box.watchers.has(p)).toBe(true);
    document.body.append(root);
    box.resize(40,41);expect(more.hidden).toBe(true);
    box.resize(40,80);expect(more.hidden).toBe(false);
    box.resize(40,40);expect(more.hidden).toBe(true);
    box.resize(40,90);more.click();
    expect(box.watchers.size).toBe(0);
    expect(root.classList.contains('is-folded')).toBe(false);
    expect(p.firstElementChild).toBe(em);
    scope.unload();
    expect(m.writes).toEqual([]);
});

it('discloses hidden meaningful sibling prose but keeps links and embedded media native',()=>{
    const box=layout();box.resize(25,25);
    const style=document.createElement('style');
    style.textContent='.library-summary-callout.is-folded .callout-content>:not(:first-child){display:none}';
    document.body.append(style);
    for(const extra of ['<p><strong>Ending</strong></p>','<p> </p>','<p style="display:block">Still visible</p>','<p><a href="#">End</a></p>','<img src="cover">']){
        const root=document.body.createDiv('library-has-header');
        root.innerHTML='<div data-callout="summary" class="callout"><div class="callout-content"><p>'+words+'</p>'+extra+'</div></div>';
        const p=root.querySelector('p')!,last=p.nextElementSibling;
        box.measure(p);noteCallout(root,root.firstElementChild as HTMLElement,250);
        const more=root.querySelector('button');
        expect(!!more&&!more.hidden).toBe(extra.includes('strong'));
        if(extra.includes('href')||extra.includes('img'))expect(root.classList.contains('is-folded')).toBe(false);
        more?.click();expect(p.nextElementSibling).toBe(last);
    }
});

it('retains the Automatic and Start expanded thresholds and names the existing Short key',()=>{
    const option=titleWidgets.find(w=>w.id==='summary')!.options[0];
    expect(option.choices?.short).toBe('Short preview');
    expect(option.description).toBe('For summaries over 250 characters. The preview depends on the note layout.');
    expect(renderFieldSummary('A'.repeat(250),250).querySelector('button')).toBeNull();
    expect(renderFieldSummary('A'.repeat(520)).querySelector('button')).toBeNull();
    expect(renderFieldSummary('A'.repeat(521)).querySelector('button')?.hidden).toBe(true);
    expect(renderFieldSummary('A'.repeat(800),Infinity).querySelector('button')).toBeNull();
});

it.each([250,520])('keeps the next paragraph visible without a usable preview above %i characters',threshold=>{
    const style=document.createElement('style');
    style.textContent='.library-summary-callout.is-folded .callout-content>:not(:first-child){display:none}';
    document.body.append(style);
    for (const first of ['Summary::','Document Note::','<br>','<span hidden>Missing</span>','Unmeasurable']) {
        const root=document.body.createDiv('library-has-header');
        const callout=root.createDiv({cls:'callout',attr:{'data-callout':'summary'}});
        const content=callout.createDiv('callout-content');
        const p=content.createEl('p');
        p.innerHTML=first;
        const plot=content.createEl('p'), prose=plot.createEl('em',{text:'The original plot. '.repeat(30)});
        const before=plot.outerHTML;
        noteCallout(root,callout,threshold);
        expect(p.clientHeight).toBe(0);
        expect(getComputedStyle(plot).display,first).not.toBe('none');
        expect(root.classList.contains('is-folded')).toBe(false);
        const more=callout.querySelector('button');
        if (first==='Unmeasurable') expect(more?.hidden).toBe(true);
        else expect(more).toBeNull();
        expect(plot.outerHTML).toBe(before);
        expect(plot.firstElementChild).toBe(prose);
    }
});
