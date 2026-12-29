import {expect,it,vi,onTestFinished} from 'vitest';
import {Component,type BasesView} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {SettingsEdit} from '../src/settings-edit';
import {DEFAULT_SETTINGS} from '../src/settings';
import {mediaReviewContext,saveCustomizationDraft} from '../src/media-custom-actions';
import {bindMediaCustomization,customizationDraft} from '../src/media-customization';
import {setWidgetPreference} from '../src/widget-settings';
import type LibraryPlugin from '../src/main';
import {supportFixture} from './support-widget-fixture';
import {LibraryBasesRenderer} from '../src/bases-renderer';
import type {renderTimeline} from '../src/bases-timeline';

vi.mock('../src/bases-timeline',async original=>{
    const actual=await original<typeof import('../src/bases-timeline')>();
    return {...actual,renderTimeline:(...args:Parameters<typeof renderTimeline>)=>{
        const [root,model,services]=args;
        return actual.renderTimeline(root,model,{...services,virtualize:root.dataset.mode==='virtual'});
    }};
});
installObsidianDom();
for(const mode of ['virtual','plain']){
    function setup(){
        const h=createMockApp();
        const files=Array.from({length:100},(_,i)=>h.addFile('Library/Movies/Example '+i+'.md',''));
        const fm={Type:'movie',Year:2020,Rating:'B'};
        Object.assign(h.app.metadataCache,{getFileCache:()=>({frontmatter:fm})});
        function pane(){
            const root=document.body.createDiv(),scroll=root.createDiv();
            scroll.dataset.mode=mode;
            const scope=new Component();scope.load();
            const data=files.map(file=>({file,getValue:()=>null}));
            const view=Object.assign(scope,{app:h.app,allProperties:[],data:{data,groupedData:[]},config:{get:()=>undefined}});
            const renderer=new LibraryBasesRenderer(view as unknown as BasesView,{} as never,root,scroll,'timeline',
                {app:h.app,index:{isReady:true,on:()=>()=>{}},images:{display:()=>''}} as never);
            onTestFinished(()=>{scope.unload();root.remove();});
            const heading=()=>scroll.querySelector<HTMLElement>('.library-timeline-undated-heading')!;
            const expanded=()=>mode==='virtual'?heading().getAttribute('aria-expanded')==='true':scroll.querySelector('details')!.open;
            const toggle=()=>{heading().focus();heading().click();};
            const row=(i:number)=>[...scroll.querySelectorAll<HTMLElement>('.library-timeline-row')].find(el=>el.dataset.rowKey===files[i].path+':primary')!;
            return {scroll,heading,expanded,toggle,row,renderer,data,scope};
        }
        return {h,pane};
    }
    it(mode+' retains a focused row through guarded Save and Undo with in-memory settings',async()=>{
        const {h,pane}=setup(),settings=structuredClone(DEFAULT_SETTINGS);
        onTestFinished(bindMediaCustomization(h.app,()=>settings));
        const saveSettings=vi.fn(async()=>{SettingsEdit.take(settings)!.confirm(settings);});
        const plugin={app:h.app,settings,runtimeReady:true,saveSettings} as unknown as LibraryPlugin;
        const before=customizationDraft(h.app),next=structuredClone(before),reviewed=mediaReviewContext(plugin);
        setWidgetPreference(next.options,'library','library-timeline.year',false);
        const a=pane();
        await Promise.resolve();
        a.toggle();a.row(2).focus();
        await saveCustomizationDraft(plugin,before,next,reviewed);
        expect(a.row(2).querySelector('.library-timeline-year')).toBeNull();
        expect(document.activeElement===a.row(2)).toBe(true);
        await saveCustomizationDraft(plugin,next,before,reviewed);
        expect(a.row(2).querySelector('.library-timeline-year')).not.toBeNull();
        expect(document.activeElement===a.row(2)).toBe(true);
        expect(saveSettings).toHaveBeenCalledTimes(2);
        expect(settings.mediaCustomization).toBeUndefined();
        expect(h.writes).toHaveLength(0);
    });
    it(mode+' keeps the real disclosure, focus and independent panes through preference changes and reset',async()=>{
        const {h,pane}=setup(),prefs=supportFixture(h.app),a=pane(),b=pane();
        await Promise.resolve();
        a.toggle();
        expect(document.activeElement).toBe(a.heading());
        prefs.set('library',{'library-timeline.grade':false});
        await Promise.resolve();
        expect(a.expanded()).toBe(true);
        expect(b.expanded()).toBe(false);
        expect(document.activeElement).toBe(a.heading());
        expect(a.row(0).querySelector('.library-timeline-meta-grade')).toBeNull();
        a.row(0).focus();
        prefs.set('library',{'library-timeline.grade':undefined});
        await Promise.resolve();
        expect(document.activeElement).toBe(a.row(0));
        expect(a.row(0).querySelector('.library-timeline-meta-grade')).not.toBeNull();
        a.toggle();b.toggle();
        prefs.set('library',{'library-timeline.log':false});
        const elsewhere=document.body.createEl('button');elsewhere.focus();
        await Promise.resolve();
        expect(document.activeElement).toBe(elsewhere);
        elsewhere.remove();
        expect(a.expanded()).toBe(false);
        expect(b.expanded()).toBe(true);
        b.row(1).focus();
        prefs.set('library',{'library-timeline.log':undefined});
        a.heading().focus();
        await Promise.resolve();
        expect(document.activeElement===a.heading()).toBe(true);
        expect(a.expanded()).toBe(false);
        expect(b.expanded()).toBe(true);
        expect(h.writes).toHaveLength(0);
    });
    it(mode+' restores a scrolled row, falls back to Undated on removal and forgets absent groups',async()=>{
        const {h,pane}=setup(),prefs=supportFixture(h.app),a=pane();
        await Promise.resolve();
        a.toggle();
        a.scroll.scrollTop=2500;a.scroll.dispatchEvent(new Event('scroll'));
        if(mode==='virtual')expect(a.heading()).toBeNull();
        // Model viewport geometry for the non-virtual path. Simulate the browser clamping
        // scrollTop when the old list disappears, and a result moving above the anchor.
        if(mode==='plain')vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
            if(!this.matches('.library-timeline-row'))return new DOMRect();
            const index=Array.from(this.parentElement!.children).indexOf(this);
            return new DOMRect(0,44+56*index-a.scroll.scrollTop,200,56);
        });
        const replace=a.scroll.replaceChildren.bind(a.scroll);
        vi.spyOn(a.scroll,'replaceChildren').mockImplementation((...nodes)=>{a.scroll.scrollTop=0;replace(...nodes);});
        a.row(45).focus();
        const focus=vi.spyOn(HTMLElement.prototype,'focus');
        a.data.shift();
        prefs.set('library',{'library-timeline.year':false});
        await Promise.resolve();
        expect(a.scroll.scrollTop).toBe(2500-56);
        expect(focus).toHaveBeenCalledWith({preventScroll:true});
        expect(a.row(45)).toBeTruthy();
        expect(document.activeElement).toBe(a.row(45));
        expect(a.row(45).querySelector('.library-timeline-year')).toBeNull();
        a.data.splice(44,1);
        prefs.set('library',{'library-timeline.year':undefined});
        await Promise.resolve();
        expect(a.heading()).toBeTruthy();
        expect(document.activeElement).toBe(a.heading());
        const original=a.data.splice(0);
        a.renderer.onDataUpdated();await Promise.resolve();
        a.data.push(...original);a.renderer.onDataUpdated();await Promise.resolve();
        expect(a.expanded()).toBe(false);
        a.toggle();
        prefs.set('library',{'library-timeline.grade':false});
        a.scope.unload();
        await Promise.resolve();
        expect(a.heading()).toBeNull();
    });
}
