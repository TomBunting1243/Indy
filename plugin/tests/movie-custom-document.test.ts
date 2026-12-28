import {expect,it} from 'vitest';
import type LibraryPlugin from '../src/main';
import {saveTemplate} from '../src/document-actions';
import {previewMovieCustomization} from '../src/movie-custom-actions';
import {movieSettings} from '../src/movie-creation-settings';
import {writeQuickNote} from '../src/quick-note-text';
import {SettingsEdit} from '../src/settings-edit';
import {bindDocumentDefaults, DocumentIssue, type DocumentDefaults} from '../src/document-defaults';
import {arrangeExisting,compileDocument,prepareNewNote} from '../src/document-layout';
import {movieWritingSlot,movieWritingStamp} from '../src/movie-writing-marker';
import {stockTemplate,wrapWriting} from '../src/document-template';
import {reconcileMarkdownGrade} from '../src/markdown-grade';
import {MediaCreationWriter,type CreationRequest} from '../src/media-creation';
import {prepareCreationSync} from '../src/media-creation-core';
import {captureMovieCreationScope} from '../src/media-folders';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {compileMovieCustomization,readMovieWriting,updateMovieWriting} from '../src/movie-custom-document';
import {applyMovieValues} from '../src/movie-custom-properties';
import {bindMovieCustomization,defaultMovieCustomization,type MovieCustomization} from '../src/movie-customization';
import {documentSlots,reviewBody,setReview} from '../src/review-order';
import {createMockApp,TFile,TFolder} from './obsidian-mock';

const request: Extract<CreationRequest,{medium:'movie'}> = {
    medium:'movie',today:'2026-12-25',status:'Queue',
    metadata:{title:'Friday Night',id:37,overview:'A winter evening.',runtime:102,connections:true,review:'Great!',notes:'Mine.'},
};
const base = prepareCreationSync(request,'production').content;
const answers = {watched_with:'Jo',tickets:0,subtitled:false};
const stock = stockTemplate('movie');
function custom(template = '## My evening\n\n{{ title }} · {{ status.label }}\nWith {{ field.watched_with }} 🎥  \nTickets {{ field.tickets }} · {{ field.subtitled }}'):MovieCustomization {
    const defaults = defaultMovieCustomization();
    return {...defaults,template,labels:{...defaults.labels,Queue:'Friday picks'},fields:[
        {id:'watched_with',key:'Watched with',type:'text',ask:true,show:true},
        {id:'tickets',key:'Tickets',type:'number',ask:true,show:true},
        {id:'subtitled',key:'Subtitled',type:'checkbox',ask:true,show:true},
    ]};
}
const writing = '## My evening\n\nFriday Night · Friday picks\nWith Jo 🎥  \nTickets 0 · false';
function span(note:string) {
    const {body} = splitMediaFrontmatter(note);
    const slot = documentSlots(body).find(s=>s.name.startsWith('writing-'))!;
    return body.slice(slot.start,slot.end);
}

it.each([true,false])('creates a snapshot from final native properties in plain=%s, without evaluating literal writing',plain=>{
    const layout = stock.replace('{{ block:review }}',wrapWriting('## Journal\n\nKeep {{ title }} literal.')+'\n\n{{ block:review }}');
    const result = compileMovieCustomization(custom(),base,layout,plain,answers);
    expect(readMovieWriting(result)).toBe(writing);
    expect(splitMediaFrontmatter(result).fm).toMatchObject({Status:'Queue','Watched with':'Jo',Tickets:0,Subtitled:false});
    expect(result).toContain('Keep {{ title }} literal.');
    expect(result.indexOf('A winter evening.')).toBeLessThan(result.indexOf(writing));
    expect(result.indexOf(writing)).toBeLessThan(result.indexOf('## Journal'));
    expect(reviewBody(result)).toBe('Great!');
    if (plain) expect(result).not.toMatch(/```(?:library|base)|## Writing/u);
    else expect(result).toContain('view document-block {"block":"history"}');
    expect(updateMovieWriting(custom(),result)).toBe(result);
});

it.each([true,false])('keeps a legacy literal row separate from a matching Movie heading through Arrange and refresh, plain=%s',plain=>{
    const literal = '## Journal\n\nKeep {{ title }} literal.';
    const layout = stock.replace('{{ block:review }}',wrapWriting(literal)+'\n\n{{ block:review }}');
    const reordered = layout.replace('Keep {{ title }} literal.','New prompt.')
        .replace('{{ block:review }}\n\n{{ block:notes }}','{{ block:notes }}\n\n{{ block:review }}');
    const config = {...custom('## Journal\n\nFirst {{ title }}'),after:'review'};
    const changed = custom('## Journal\n\nUpdated {{ title }}');
    const legacy = compileDocument('movie',layout,base,undefined,plain).content;
    const generated = compileMovieCustomization(config,base,layout,plain,answers);

    for (const note of [legacy,generated]) {
        const moved = arrangeExisting('movie',reordered,note);
        expect(moved.indexOf('## Notes')).toBeLessThan(moved.indexOf('## Review'));
        expect(moved).not.toContain('New prompt.');
        expect(arrangeExisting('movie',reordered,moved)).toBe(moved);
        const reset = arrangeExisting('movie',stock,moved);
        expect(reset.split(literal)).toHaveLength(2);
        if (note === legacy) {
            expect(reset).not.toContain(movieWritingStamp);
            expect(()=>updateMovieWriting(changed,reset)).toThrow(DocumentIssue);
            continue;
        }
        expect(readMovieWriting(reset)).toBe('## Journal\n\nFirst Friday Night');
        const refreshed = updateMovieWriting(changed,reset);
        expect(readMovieWriting(refreshed)).toBe('## Journal\n\nUpdated Friday Night');
        expect(refreshed.match(/^## Journal$/gmu)).toHaveLength(2);
        expect(refreshed.split(literal)).toHaveLength(2);
        expect(refreshed.split(movieWritingStamp)).toHaveLength(2);
        expect(documentSlots(splitMediaFrontmatter(refreshed).body).filter(s=>s.name===movieWritingSlot)).toHaveLength(1);
        expect(updateMovieWriting(changed,refreshed)).toBe(refreshed);
    }
});

it.each([true,false])('anchors unheaded snapshots after Review without absorbing them on a later Review edit, plain=%s',plain=>{
    const config = {...custom('Watching with {{ field.watched_with }}.'),after:'review'};
    const result = compileMovieCustomization(config,base,undefined,plain,answers);
    expect(result.indexOf('Great!')).toBeLessThan(result.indexOf('Watching with Jo.'));
    expect(result.indexOf('Watching with Jo.')).toBeLessThan(result.indexOf('## Notes'));
    const edited = setReview(result,'Another review.','Friday Night.md');
    expect(readMovieWriting(edited)).toBe('Watching with Jo.');
    expect(reviewBody(edited)).toBe('Another review.');
    expect(edited).toContain('Mine.');
});

it('preserves the default, property-only and empty conditional note format',()=>{
    const {app} = createMockApp();
    const config = custom('{{#if field.watched_with}}\n## With {{ field.watched_with }}\n{{/if}}');
    for (const plain of [true,false]) {
        bindDocumentDefaults(app,()=>undefined,()=>plain);
        const expected = prepareNewNote(app,'movie',base);
        expect(compileMovieCustomization(defaultMovieCustomization(),base,undefined,plain)).toBe(expected);
        expect(compileMovieCustomization(config,base,undefined,plain)).toBe(expected);
        const properties = compileMovieCustomization(custom(''),base,undefined,plain,answers);
        expect(properties).toBe(applyMovieValues(expected,custom(''),answers));
        expect(properties).not.toContain('library-movie-writing');
    }
});

it('requires an anchor in the saved layout, including when its generated section is empty',()=>{
    const config = {...custom(),after:'awards'};
    expect(()=>compileMovieCustomization(config,base,stock.replace('{{ block:awards }}',''),true)).toThrow(DocumentIssue);
    expect(readMovieWriting(compileMovieCustomization(config,base,stock,true,answers))).toBe(writing);
    expect(()=>compileMovieCustomization(config,base,stock+'\n'+wrapWriting('## Other','writing-f1daba90-8ec6-41e8-af15-b76e32514ee7'),true)).toThrow(DocumentIssue);
});

it.each(['## Review','## Grade','Grade\n---','> [!summary]\n> Plot.','```library\nview media-stacks\n```',
    '### Rewatches','## Completion History','| Date | Grade | Notes |\n| --- | --- | --- |',
    '~~~base\nviews: []\n~~~','<!-- library-grade:v1 -->','<!-- library-movie-writing:v1:123 -->'])('refuses conflicting rendered Markdown (%#)',text=>{
    expect(()=>compileMovieCustomization(custom(text),base,stock,true)).toThrow(DocumentIssue);
    const note = compileMovieCustomization(custom(),base,stock,true,answers);
    expect(()=>updateMovieWriting(custom(text),note)).toThrow(DocumentIssue);
});

it('refreshes only the untouched section in place from current properties and keeps BOM, CRLF, comments, and surrounding prose',()=>{
    const source = '\uFEFF'+base.replace('Type: movie','Type: "movie" # keep').replaceAll('\n','\r\n');
    const first = compileMovieCustomization(custom(),source,stock,true,answers)+'\r\nMy own ending.  ';
    const signed = span(first);
    const patched = applyMovieValues(first,custom(),{watched_with:'Sam'});
    expect(span(patched)).toBe(signed);
    const next = {...custom('## At home\n\nWith {{ field.watched_with }}\n'),after:'notes'};
    const refreshed = updateMovieWriting(next,patched);
    expect(readMovieWriting(refreshed)).toBe('## At home\r\n\r\nWith Sam\r\n');
    expect(refreshed).toBe(patched.replace(signed,span(refreshed)));
    expect(updateMovieWriting(next,refreshed)).toBe(refreshed);
    expect(updateMovieWriting(custom(),applyMovieValues(refreshed,custom(),answers))).toBe(first);
    expect(()=>updateMovieWriting(custom(''),refreshed)).toThrow(DocumentIssue);
});

it('refuses missing, edited, hidden, malformed, duplicated and ambiguous ownership while preserving independent property edits',()=>{
    const config = custom();
    const note = compileMovieCustomization(config,base,stock,true,answers);
    const owned = span(note);
    for (const candidate of [
        base,note.replace(owned,''),note.replace('With Jo','With Mo'),note.replace('🎥','🎤'),note.replace('🎥  \n','🎥 \n'),
        note.replace('library-movie-writing:v1','library-movie-writing:v2'),note.replace('<!-- /folio-slot:', '  <!-- /folio-slot:'),
        note+owned,note+'\n```text\n'+owned+'```\n',note.replace(owned,'```text\n'+owned+'```\n'),
        note.replace(owned,'<div>\n\n'+owned+'\n</div>\n'),note.replace(owned,'%%\n'+owned+'%%\n'),
        note.replace('Type: movie','Type: game'),note.replace('Type: movie','Type: movie\ntype: movie'),
    ]) expect(()=>updateMovieWriting(custom('Replace me.'),candidate)).toThrow(DocumentIssue);
    const edited = note.replace('With Jo','My story');
    const patched = applyMovieValues(edited,config,{watched_with:'Sam'});
    expect(splitMediaFrontmatter(patched).body).toBe(splitMediaFrontmatter(edited).body);
});

it.each(['## My evening\n\nWith Jo.','With Jo.'])('inserts and removes a later plain Grade outside the intact snapshot (%#)',template=>{
    const {app} = createMockApp();
    bindDocumentDefaults(app,()=>undefined,()=>true);
    const note = compileMovieCustomization(custom(template),base,undefined,true,answers);
    const graded = reconcileMarkdownGrade(app,note,note.replace('Type: movie','Type: movie\nRating: A'));
    expect(readMovieWriting(graded)).toBe(template);
    expect(graded.indexOf('## Grade')).toBeLessThan(graded.indexOf('<!-- folio-slot:'));
    expect(reconcileMarkdownGrade(app,graded,graded.replace('Rating: A\n',''))).toBe(note);
});

it('refuses to adopt a handwritten Grade marker inside the Movie snapshot',()=>{
    const {app} = createMockApp();
    bindDocumentDefaults(app,()=>undefined,()=>true);
    const note = compileMovieCustomization(custom('A prompt.'),base,undefined,true)
        .replace('A prompt.','## Grade\n\n**A** <!-- library-grade:v1 -->').replace('Type: movie','Type: movie\nRating: A');
    expect(()=>reconcileMarkdownGrade(app,note,note.replace('Rating: A','Rating: B'))).toThrow(DocumentIssue);
});

function production(scoped:boolean) {
    const m = createMockApp(), path = scoped ? 'Films' : 'Library/Movies';
    const folder = new TFolder(path);
    m.files.set(path,folder);
    const settings = {config:custom(),plain:true,grade:true,defaults:{} as DocumentDefaults};
    bindMovieCustomization(m.app,()=>settings.config);
    bindDocumentDefaults(m.app,()=>settings.defaults,()=>settings.plain,()=>settings.grade);
    const create = m.raw.vault.create;
    Object.assign(m.raw.vault,{configDir:'.obsidian',getFolderByPath:(name:string)=>m.files.get(name),
        create:async (name:string,content:string)=>{
            const file = await create(name,content);
            folder.children.push(file);
            return file;
        },
        readBinary:async (file:TFile)=>new TextEncoder().encode(m.texts.get(file.path)).buffer,
    });
    Object.assign(m.raw.metadataCache,{resolvedLinks:{},unresolvedLinks:{},
        getFileCache:(file:TFile)=>({frontmatter:splitMediaFrontmatter(m.texts.get(file.path)!).fm})});
    Object.assign(m.raw.fileManager,{trashFile:async(file:TFile)=>{
        m.files.delete(file.path);
        m.texts.delete(file.path);
        folder.children = folder.children.filter(child=>child!==file);
    }});
    const scope = scoped ? captureMovieCreationScope(m.app.vault,()=>({selection:{version:1,paths:{movie:path}},revision:0})) : undefined;
    const writer = new MediaCreationWriter(m.app,'movie','production',()=>true,undefined,scope);
    return {...m,writer,path,settings};
}

it.each([true,false])('passes the exact preview through dry run and create, and undoes after settings change, scope=%s',async scoped=>{
    const f = production(scoped);
    const doc = await f.writer.prepare({...request,movieValues:answers,movieSettingsSnapshot:movieSettings(f.app).signature});
    expect(doc.content).toBe(compileMovieCustomization(f.settings.config,base,undefined,true,answers));
    expect(f.writer.dryRun([doc])).toEqual([doc]);
    expect(f.writes).toEqual([]);
    const receipt = await f.writer.commit([doc],'Added',{silent:true});
    expect(doc.path).toBe(f.path+'/Friday Night.md');
    expect(f.texts.get(doc.path)).toBe(doc.content);
    f.settings.config = defaultMovieCustomization();
    await f.writer.undo(receipt.id);
    expect(f.texts.size).toBe(0);
});

it('keeps the proof intact when adding a watched movie with a Grade and a deferred review',async()=>{
    const f = production(true);
    const finish = {date:request.today,rating:'B+',viewingMode:'' as const,theater:[],favorite:false,reviewText:'',viewingNotes:''};
    const doc = await f.writer.prepare({...request,metadata:{title:'Friday Night',id:37},movieValues:answers,
        finish,status:'Completed',reviewLater:true});
    expect(readMovieWriting(doc.content)).toBe(writing.replace('Friday picks','Watched'));
    expect(doc.content).toContain('## Grade\n\n**B+**');
    expect(doc.content).toContain('- [ ] Add Review of [[Films/Friday Night|Friday Night]]');
    expect(doc.content).toContain('<!-- jack-movie-log:');
    expect(updateMovieWriting(f.settings.config,doc.content)).toBe(doc.content);
});

it('keeps existing behavior without writing or answers and rejects a stale Add sheet',async()=>{
    const f = production(false);
    const opening = movieSettings(f.app).signature;
    f.settings.config = defaultMovieCustomization();
    const doc = await f.writer.prepare(request);
    expect(doc.content).toBe(prepareNewNote(f.app,'movie',base));
    await expect(f.writer.prepare({...request,movieSettingsSnapshot:opening,movieValues:answers})).rejects.toThrow(/settings changed/u);
    expect(f.writes).toEqual([]);
});

it('refuses a change during preparation, then refuses the same change between dry run and commit',async()=>{
    const f = production(true);
    const pending = f.writer.prepare({...request,movieValues:answers});
    f.settings.config.template = 'New wording';
    await expect(pending).rejects.toThrow(/settings changed/u);
    const doc = await f.writer.prepare({...request,movieValues:answers});
    const approved = f.writer.dryRun([doc]);
    f.settings.config.fields[0].key = 'Guests';
    await expect(f.writer.commit(approved)).rejects.toThrow(/settings changed/u);
    expect(f.writes).toEqual([]);
});

it.each(['template','layout','mode','grade'])('rejects a change to %s during the final creation check without writing',async change=>{
    const f = production(true);
    const pending = {...request,movieValues:answers,movieSettingsSnapshot:movieSettings(f.app).signature};
    const doc = await f.writer.prepare(pending);
    const beforeCreate = ()=>{
        if (change==='template') f.settings.config.template = 'Another template';
        if (change==='layout') f.settings.defaults.movie = {version:1,body:stock,revision:1};
        if (change==='mode') f.settings.plain = false;
        if (change==='grade') f.settings.grade = false;
    };
    await expect(f.writer.commit([doc],'Movie',{beforeCreate})).rejects.toThrow(/settings changed/u);
    await expect(f.writer.prepare(pending)).rejects.toThrow(/settings changed/u);
    expect(f.writes).toEqual([]);
});

it.each([true,false])('refreshes from the edited Quick note after retiring its legacy property, plain=%s',plain=>{
    const config = custom('Recommended by {{quick_note}}');
    const source = prepareCreationSync({...request,details:{quickNote:'Sam'}},'production').content;
    const first = compileMovieCustomization(config,source,undefined,plain);
    expect(readMovieWriting(first)).toBe('Recommended by Sam');
    const edited = writeQuickNote(first,'Jo');
    expect(splitMediaFrontmatter(edited).fm).not.toHaveProperty('Quick Note');
    expect(readMovieWriting(edited)).toBe('Recommended by Sam');
    const updated = updateMovieWriting(config,edited);
    expect(readMovieWriting(updated)).toBe('Recommended by Jo');
    expect(updated).toBe(edited.replace(span(edited),span(updated)));
});

it('rejects conflicting Quick note sources only when the template reads Quick note',()=>{
    const source = prepareCreationSync({...request,details:{quickNote:'Sam'}},'production').content;
    const note = compileMovieCustomization(custom(),source,undefined,true,answers).replace('> Sam','> Jo');
    expect(()=>updateMovieWriting(custom('Recommended by {{ quick_note }}'),note)).toThrow(/Quick note/u);
    expect(()=>updateMovieWriting(custom('{{#if quick_note}}Known{{/if}}'),note)).toThrow(/Quick note/u);
    const literal = 'A literal `{{ quick_note }}`';
    expect(readMovieWriting(updateMovieWriting(custom(literal),note))).toBe(literal);
    expect(updateMovieWriting(custom(),note)).toBe(note);
});

const conditional = {...custom('{{#if field.watched_with}}With {{ field.watched_with }}{{/if}}'),after:'awards'};
const omitted = stock.replace('{{ block:awards }}','');
function arrangement() {
    const {app} = createMockApp();
    const plugin = {app,settings:{movieCustomization:structuredClone(conditional),markdownOnlyNewNotes:true},
        runtimeReady:true,disposed:false,saveSettings:async()=>{SettingsEdit.take(plugin.settings)!.confirm(plugin.settings);},
    } as unknown as LibraryPlugin;
    return plugin;
}

it('validates a missing layout position in Add and in the settings example even when conditional writing is empty',async()=>{
    const f = production(true);
    f.settings.config = conditional;
    f.settings.defaults.movie = {version:1,revision:1,body:omitted};
    const plugin = arrangement();
    plugin.settings.documentTemplates = f.settings.defaults;
    expect(()=>previewMovieCustomization(plugin,conditional,{})).toThrow(DocumentIssue);
    await expect(f.writer.prepare(request)).rejects.toThrow(DocumentIssue);
    expect(f.writes).toEqual([]);
});

it('rejects removing a configured position in Arrange and accepts a reset to a valid stock layout',async()=>{
    const plugin = arrangement();
    await expect(saveTemplate(plugin,'movie',omitted,undefined)).rejects.toThrow(DocumentIssue);
    expect(plugin.settings.documentTemplates).toBeUndefined();
    const saved = {version:1 as const,revision:1,body:omitted};
    plugin.settings.documentTemplates = {movie:saved};
    await saveTemplate(plugin,'movie',null,saved);
    expect(plugin.settings.documentTemplates).toBeUndefined();
    expect(readMovieWriting(previewMovieCustomization(plugin,conditional,answers).content)).toBe('With Jo');
});

it('rechecks placement against the latest Movie configuration inside the queued layout save',async()=>{
    const plugin = arrangement();
    plugin.settings.movieCustomization!.after = 'summary';
    const save = plugin.saveSettings;
    plugin.saveSettings = async()=>{
        plugin.settings.movieCustomization!.after = 'awards';
        await save();
    };
    await expect(saveTemplate(plugin,'movie',omitted,undefined)).rejects.toThrow(DocumentIssue);
    expect(plugin.settings.documentTemplates).toBeUndefined();
});

it('preserves long literal examples, comments, and a repeated heading when refreshing Unicode and Markdown punctuation',()=>{
    const config = custom('## Evening\n\nWith {{ field.watched_with }}');
    const note = compileMovieCustomization(config,base,stock,true,answers);
    const patched = applyMovieValues(note,config,{watched_with:'Zoë 和 🎬 [[Jo]] | *Sam* & #tag'});
    const literal = '~~~md\n'+('<!-- folio-slot:example -->\n## Evening\n{{ title }}\n').repeat(2048)+'~~~\n';
    const nearby = '\n%%\n## Evening\nWith Jo\n%%\n<!-- keep -->\n## Evening\n\nWith Jo\n';
    const original = patched.replace(span(patched),slot=>literal+'\n'+slot+nearby)+'Text '+'<b>x</b>'.repeat(1500);
    const updated = updateMovieWriting(config,original);
    expect(readMovieWriting(updated)).toBe('## Evening\n\nWith Zoë 和 🎬 &#91;&#91;Jo&#93;&#93; &#124; &#42;Sam&#42; &#38; &#35;tag');
    expect(updated).toBe(original.replace(span(original),()=>span(updated)));
    expect(updateMovieWriting(config,updated)).toBe(updated);
    expect(()=>updateMovieWriting(config,updated.replace('With Zoë 和','With Zoe\u0308 和'))).toThrow(DocumentIssue);
});

it('rejects near misses, hidden and duplicate snapshots without adopting a literal example',()=>{
    const config = custom('Before');
    const note = compileMovieCustomization(config,base,stock,true);
    const owned = span(note);
    for (const malformed of [
        owned.replace(movieWritingStamp,movieWritingStamp+'0'),
        owned.replace(movieWritingStamp,movieWritingStamp.toUpperCase()),
        owned.replace(movieWritingStamp,'<!-- library-movie-writing :v1:'),
        owned.replace(movieWritingStamp,' '+movieWritingStamp),
        owned.replace(movieWritingSlot,movieWritingSlot+'1'),
        owned.replace('Before','Before  '),
        owned.replace('Before','Before\r'),
        '~~~md\n'+owned+'~~~\n','<!--\n'+owned+'-->\n','%%\n'+owned+'%%\n',
        '<details>\n\n'+owned+'\n</details>\n','<section>\n\n'+owned+'\n</section>\n',
        owned+'\n'+owned,owned+'\n%%\n'+owned+'%%\n',
    ]) {
        const candidate = note.replace(owned,()=>malformed);
        expect(()=>readMovieWriting(candidate)).toThrow(DocumentIssue);
        expect(()=>updateMovieWriting(custom('After'),candidate)).toThrow(DocumentIssue);
    }
});

it('keeps expanded writing within 64 KB after matching the note line endings',()=>{
    const lf = 'é'.repeat(32766)+'\nxyz';
    const crlf = base.replaceAll('\n','\r\n');
    const note = compileMovieCustomization(custom('Before'),crlf,stock,true);
    expect(readMovieWriting(updateMovieWriting(custom(lf.slice(0,-1)),note))).toBe(lf.slice(0,-1).replace('\n','\r\n'));
    expect(readMovieWriting(compileMovieCustomization(custom(lf),base,stock,true))).toBe(lf);
    expect(()=>updateMovieWriting(custom(lf),note)).toThrow(/64 KB/u);
    expect(()=>compileMovieCustomization(custom(lf),crlf,stock,true)).toThrow(/64 KB/u);
});

it('counts the actual writing bytes independently of JSON quoting and still rejects ambiguous or unsafe text',()=>{
    const note = compileMovieCustomization(custom('Before'),base,stock,true);
    const quoted = '"'.repeat(33000);
    expect(readMovieWriting(updateMovieWriting(custom(quoted),note))).toBe(quoted);
    for (const text of ['a\u2028b','a\u2029b','<script>alert(1)</script>','<!-- folio-slot:review -->','## Summary','a\0b','~~~md\nunfinished']) {
        expect(()=>updateMovieWriting(custom(text),note)).toThrow(DocumentIssue);
    }
});
