import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {JackLens} from '../src/lens';
import {MediaLensSchemas} from '../src/media-lens-schemas';
import {MediaCreationWriter} from '../src/media-creation';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {movieAddFields} from '../src/movie-add-fields';
import {readMovieWriting} from '../src/movie-custom-document';
import {readMovieValues} from '../src/movie-custom-properties';
import {bindMovieCustomization, defaultMovieCustomization, MOVIE_STATUSES, type MovieField} from '../src/movie-customization';
import {createMockApp, DropdownComponent, installObsidianDom, TextAreaComponent, TextComponent} from './obsidian-mock';
import {fixture} from './playlist-add-script-fixture';

function settings() {
    const config = defaultMovieCustomization();
    config.labels = {Queue:'Next up', Backlog:'Later', Index:'Archive', Completed:'Seen'};
    config.template = '{{status.label}} · {{field.tickets}} · {{field.subtitled}} · {{field.guests | join:" + "}} · {{field.seat28}}';
    config.fields = [
        {id:'tickets', key:'Tickets', type:'number', ask:true, show:true},
        {id:'subtitled', key:'Subtitled', type:'checkbox', ask:true, show:true},
        {id:'guests', key:'Guests', type:'list', ask:true, show:true},
        ...Array.from({length:29}, (_,i):MovieField => ({id:'seat'+i, key:'Seat '+i, type:'text', ask:true, show:true})),
    ];
    return config;
}

const guests = '"Lee, Jo", "A ""quote""", " padded "';
const answers = {tickets:0, subtitled:false, guests:['Lee, Jo','A "quote"',' padded ']};
const today = '2026-12-26';

it.each(MOVIE_STATUSES)('prepares all 32 Movie answers with canonical %s and the original writing snapshot', async status => {
    const {app,writes} = createMockApp(), config = settings();
    const unbind = bindMovieCustomization(app, () => config);
    const writer = new MediaCreationWriter(app,'movie','production');
    try {
        const sheet = movieAddFields(app);
        const seats = Object.fromEntries(Array.from({length:29}, (_,i) => ['seat'+i,'00'+i]));
        const draft = {tickets:'0', subtitled:'false', guests, ...seats};
        const request = {...sheet.request(draft), medium:'movie' as const, metadata:{title:'Crossing'}, today,
            status:sheet.canonicalize(sheet.label(status)), details:{quickNote:'From Jo'},
            finish:status === 'Completed' ? {date:today,rating:'B+',viewingMode:'' as const,theater:[],favorite:false,reviewText:'Good.',viewingNotes:'Matinee'} : undefined};
        draft.tickets = '12';
        const {content} = await writer.prepare(request);
        const {fm} = splitMediaFrontmatter(content);
        expect(fm.Status).toBe(status);
        expect(readMovieValues(config,fm)).toEqual({...answers,...seats});
        expect(content).toContain('From Jo');
        if (status === 'Completed') expect(fm).toMatchObject({Rating:'B+', 'Date Completed':today});
        const expected = config.labels[status] + ' · 0 · false · Lee, Jo + A "quote" + padded · 0028';
        config.template = 'A newer template';
        config.labels[status] = 'Updated';
        config.fields[0].key = 'New ticket count';
        expect(sheet.label(status)).not.toBe('Updated');
        expect(readMovieWriting(content)).toBe(expected);
        await expect(writer.prepare({...request,...sheet.request(draft)})).rejects.toThrow(/settings changed/u);
        expect(writes).toEqual([]);
    } finally {writer.dispose(); unbind();}
});

// Use the Add sheet's preview controls and queue jobs, replacing only the host controls,
// provider and production handoff. The preparation tests above cover the resulting data.
class Setting {
    settingEl: HTMLElement;
    constructor(parent: HTMLElement) {this.settingEl = parent.createDiv();}
    setName(name: string) {this.settingEl.dataset.field = name; return this;}
    setClass(cls: string) {this.settingEl.addClass(cls); return this;}
    addText(build: (c: TextComponent) => void) {build(new TextComponent(this.settingEl)); return this;}
    addTextArea(build: (c: TextAreaComponent) => void) {build(new TextAreaComponent(this.settingEl)); return this;}
    addDropdown(build: (c: DropdownComponent) => void) {build(new DropdownComponent(this.settingEl)); return this;}
}

beforeEach(() => {installObsidianDom(); vi.useFakeTimers();});
afterEach(() => {vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren();});

it('retains Add answers across a provider retry and refuses a late match without replacing existing data', async () => {
    const f = fixture('movie',false), config = settings();
    const unbind = bindMovieCustomization(f.m.app, () => config);
    try {
        const match = vi.fn().mockReturnValue(null);
        Object.assign(f.tp.obsidian,{Setting});
        Object.assign(f.tp.user,{JackLens,MediaLensSchemas,movieAddFields:()=>movieAddFields(f.m.app),
            MovieLibraryUtils:()=>({buildMovieLibraryIndex:()=>({entries:[]}),findExistingMovieMatch:match})});
        const spec = await f.open(), movie = f.meta.movie;
        const pane = f.sheet.contentEl.createDiv('jp-aside');
        Object.defineProperty(pane,'offsetWidth',{value:400});
        Object.assign(f.sheet,{destination:'Queue',selectedRows:()=>[movie]});
        f.sheet.picker.refreshFooter = vi.fn();
        const render = () => spec.sources.tmdb.previewControls(movie,pane,f.sheet);
        const input = (key:string) => pane.querySelector('[aria-label="'+key+'"]') as HTMLInputElement | HTMLSelectElement;
        const edit = (key:string,value:string) => {
            const el = input(key);
            el.value = value;
            el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input',{bubbles:true}));
        };
        const submit = async () => {
            expect(spec.canCommit(f.sheet)).toBe(true);
            await spec.commit([movie],'Queue',f.sheet);
            return f.jobs.shift();
        };
        render();
        expect(pane.querySelectorAll('.library-movie-add-field')).toHaveLength(32);
        edit('Quick note','From Jo');
        edit('Tickets','0');
        edit('Subtitled','false');
        edit('Guests','"unfinished');
        expect(spec.canCommit(f.sheet)).toBe(false);
        expect(input('Guests').getAttribute('aria-invalid')).toBe('true');
        edit('Guests',guests);
        f.details.mockRejectedValueOnce(new Error('Offline'));
        const failed = await submit();
        await expect(failed.run()).rejects.toThrow('Offline');
        failed.done({files:[],failures:['Offline']});
        render();
        expect(input('Guests').value).toBe(guests);
        expect(input('Subtitled').value).toBe('false');
        expect(input('Tickets').value).toBe('0');
        const collision = await submit();
        match.mockReturnValueOnce(null).mockReturnValueOnce({file:f.m.files.get('Library/Movies/New.md')});
        await expect(collision.run()).rejects.toThrow(/Already in Library/u);
        collision.done({files:[],failures:['duplicate']});
        expect(f.add).not.toHaveBeenCalled();
        expect(f.m.texts.get('Library/Movies/New.md')).toBe('new');
        const retry = await submit();
        await retry.run();
        expect(f.add).toHaveBeenCalledTimes(1);
        expect(f.add.mock.calls[0][0]).toMatchObject({movieValues:answers,details:{quickNote:'From Jo'},status:'Queue'});
    } finally {unbind(); f.unload();}
});
