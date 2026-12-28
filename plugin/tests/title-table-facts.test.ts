import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import * as obsidian from 'obsidian';
import {Component,type TFile} from 'obsidian';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {bindMediaCustomization,defaultTitleProfile,refreshMediaCustomization} from '../src/media-customization';
import {prepareCreationSync} from '../src/media-creation-core';
import {compileTitleCustomization} from '../src/movie-custom-document';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {liveBlocks,liveWidgets,refreshLiveEditor,type LiveWidgetDeps} from '../src/live-widgets';
import {noteLines,pageRhythm} from '../src/page-rhythm';
import {tableFacts} from '../src/title-table-facts';
import {stockTemplate} from '../src/document-template';
import {DEFAULT_SETTINGS} from '../src/settings';

let owner:Component;
beforeEach(()=>{
    installObsidianDom();
    owner=new Component();owner.load();
});
afterEach(()=>{
    owner.unload();
    vi.restoreAllMocks();
    document.body.empty();
});

function table(host:HTMLElement,markdown:string) {
    const grid=host.createEl('table'),head=grid.createEl('thead'),body=grid.createEl('tbody');
    for (const [i,line] of markdown.trim().split('\n').entries()) {
        if (i===1) continue;
        const row=(i?body:head).createEl('tr');
        for (const value of line.split('|').slice(1,-1)) row.createEl(i?'td':'th',{text:value.trim()});
    }
    return grid;
}

function fixture(kind:'book'|'game') {
    const today='2026-12-26', common={today,status:'Index',finish:{date:today,grade:''}};
    const doc=prepareCreationSync(kind==='book'
        ? {...common,medium:'book',metadata:{id:'fixture',title:'Orbit',authors:['Lee','West'],publisher:'Bay',pages:310}}
        : {...common,medium:'game',metadata:{id:23,name:'Orbit',platforms:[{id:1,name:'PC'}],genres:[{id:2,name:'Adventure'}],
            ownedPlatforms:['PC'],involved_companies:[{developer:true,company:{id:3,name:'West'}}]}},'production');
    const profile=defaultTitleProfile(kind);
    profile.facts=['date_added',kind==='book'?'author':'platforms','status.label'];
    if (kind==='game') profile.facts.push('owned_platforms','developer');
    profile.template='Read {{ title }}';
    // Keep the real table within CodeMirror's first rendered viewport in
    // jsdom. The writing follows Details using the ordinary Arrange syntax.
    profile.after='details';
    const layout=stockTemplate(kind).replace('{{ block:details }}','')
        .replace('{{ block:summary }}','{{ block:summary }}\n\n{{ block:details }}');
    const text=compileTitleCustomization(profile,doc.content,layout,false,{},doc.path);
    const h=createMockApp(),file=h.addFile(doc.path,text) as unknown as TFile;
    const {fm}=splitMediaFrontmatter(text);
    h.raw.metadataCache.getFileCache=()=>({frontmatter:fm});
    const settings=structuredClone(DEFAULT_SETTINGS);
    settings.mediaCustomization={version:1,titles:{[kind]:{facts:profile.facts}},options:{[kind]:{'details.first':true}}};
    owner.register(bindMediaCustomization(h.app,()=>settings));
    const start=text.split('\n').indexOf('| Property | Value |');
    const markdown=text.split('\n').slice(start).join('\n').split('\n\n')[0].trim();
    return {text,start,markdown,h,file,settings,fm};
}

for (const kind of ['book','game'] as const) {
    it('adds only missing facts next to the production '+kind+' table, retires stale Reading rows and avoids duplicate labels',async()=>{
        const {h,file,text,start,markdown,fm,settings}=fixture(kind);
        const host=document.body.createDiv();
        table(host,markdown);
        const process=pageRhythm({app:h.app,kindOf:()=>kind,tv:()=>null});
        const draw=async()=>{
            const scope=owner.addChild(new Component());
            await process(host,{docId:file.path,sourcePath:file.path,frontmatter:fm,addChild:child=>scope.addChild(child),
                getSectionInfo:()=>({text,lineStart:start,lineEnd:start+markdown.split('\n').length-1})} as obsidian.MarkdownPostProcessorContext);
            return scope;
        };
        const labels=()=>[...host.querySelectorAll('dt')].map(node=>node.textContent);
        const first=await draw();
        const stock=markdown.split('\n').slice(2).map(line=>line.split('|')[1].trim());
        expect(labels()).toEqual(['Date added','Status label',...stock]);
        const original=host.querySelectorAll('dt')[2];
        const second=await draw();
        first.unload();
        expect(labels()).toEqual(['Date added','Status label',...stock]);
        settings.mediaCustomization=undefined;
        refreshMediaCustomization(h.app);
        await draw(); second.unload();
        expect(labels()).toEqual(stock);
        expect(host.querySelector('dt')).toBe(original);
        expect(h.texts.get(file.path)).toBe(text);
        expect(h.writes).toEqual([]);
    });

    it('uses the exact '+kind+' buffer and clears Live Preview rows on edits, selection and reset',async()=>{
        const {h,file,text,settings}=fixture(kind);
        vi.spyOn(obsidian.MarkdownRenderer,'render').mockImplementation(async(_app,markdown,host)=>{
            if(markdown.startsWith('| Property | Value |')) table(host,markdown);
        });
        const deps={app:h.app,enabled:()=>true,kindOf:()=>kind,tv:()=>null,
            height:()=>undefined,remember:()=>{},isMobile:()=>false,marginalia:()=>null,plainMarkdown:()=>false};
        const host=document.body.createDiv();
        const anchor=text.indexOf('## Details');
        const block=liveBlocks(text,kind,true,file.path).find(block=>block.kind==='facts');
        expect(block?.source).toContain('| Property | Value |');
        const editor=new EditorView({parent:host,state:EditorState.create({doc:text,selection:{anchor},extensions:[
            obsidian.editorLivePreviewField.init(()=>true),
            obsidian.editorInfoField.init(()=>({file}) as obsidian.MarkdownFileInfo),
            liveWidgets(deps as unknown as LiveWidgetDeps)
        ]})});
        owner.register(()=>editor.destroy());
        const date=()=>host.querySelector('.library-facts dd')?.textContent;
        await vi.waitFor(()=>expect(date()).toBe('2026-12-26'));
        const pos=text.indexOf('2026-12-26',text.indexOf('Date Added:'));
        editor.dispatch({changes:{from:pos,to:pos+10,insert:'2025-01-02'}});
        await vi.waitFor(()=>expect(date()).toBe('2025-01-02'));
        editor.dispatch({selection:{anchor:text.indexOf('| Property')}});
        expect(host.querySelector('.library-facts')).toBeNull();
        editor.dispatch({selection:{anchor}});
        await vi.waitFor(()=>expect(date()).toBe('2025-01-02'));
        settings.mediaCustomization=undefined;
        refreshMediaCustomization(h.app);refreshLiveEditor(editor);
        await vi.waitFor(()=>expect(host.querySelector('.library-facts dt')?.textContent).toBe(kind==='book'?'Author':'Platforms'));
        expect(editor.state.doc.toString()).toBe(text.slice(0,pos)+'2025-01-02'+text.slice(pos+10));
        expect(h.writes).toEqual([]);
    });

    it('rejects edited, ambiguous, nested and incompatible '+kind+' sections',()=>{
        const {h,text,start,markdown}=fixture(kind);
        const facts=(value:string)=>tableFacts(h.app,kind,noteLines(value),start);
        expect(facts(text)?.added).toHaveLength(2);
        for (const altered of [
            text.replace('Schema Version: 1','Schema Version: 2'),
            text.replace(markdown,markdown+'\n| Personal | Hello |'),
            text.replace(markdown,markdown+'\n\nMy own prose.'),
            text.replace(markdown,markdown.replace(kind==='book'?'Lee':'PC','[[My link]]')),
            text.replace(markdown,markdown.replaceAll('|','> |')),
            text.replace('## Details','## Notes'),
            text+'\n## Details\n\n'+markdown,
            text.replace('| Property | Value |','| Name | Value |')
        ]) expect(facts(altered)).toBeUndefined();
    });
}
