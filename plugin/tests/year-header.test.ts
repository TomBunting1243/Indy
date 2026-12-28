import {checkReadingLink} from './reading-navigation';
import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import type {MediaRow} from '../src/lens-index';
import {annualNotes, renderYearHeader} from '../src/year-header';
import {createMockApp, installObsidianDom} from './obsidian-mock';
beforeEach(() => {installObsidianDom();HTMLElement.prototype.appendText = function(text: string) {this.append(text);};document.body.replaceChildren();});
function selectMovies(h: ReturnType<typeof createMockApp>, movie: string) {
 const paths = {movie};
 Object.assign(h.raw, {plugins:{plugins:{'jack-library':{readMediaFolderRevision:()=>({selection:{version:1,paths},revision:1})}}}});
 Object.assign(h.raw.vault, {getFolderByPath:(path:string)=>path===paths.movie ? {path} : null});
 return paths;
}
describe('genre annual headers', () => {
 it('keeps plain years separate and filters counts with lens name parsing', () => {
  const h = createMockApp(), fms = new Map();
  selectMovies(h, 'Library/Movies');
  const add = (path: string, genre?: string) => {
   const f = h.addFile(path, '');
   fms.set(path, {Type:'Playlist','Playlist Kind':'Annual','Media Type':'Movie',Year:path.includes('2025') ? 2025 : 2026,...(genre ? {'Require Genre':genre} : {})});
   return f as unknown as TFile;
  };
  const movie = add('Library/Movies/Playlists/2026 Movies.md');
  const prior = add('Library/Movies/2025 Documentaries.md','Documentary');
  const doc = add('Library/Movies/2026 Documentaries.md','Documentary');
  Object.assign(h.raw.metadataCache,{getFileCache:(f:{path:string})=>({frontmatter:fms.get(f.path)})});
  expect(annualNotes(h.app).get('movie:2026')).toBe(movie);
  expect(annualNotes(h.app,'documentary').get('movie:2025')).toBe(prior);
  const root = document.body.createDiv();
  const rows = [{frontmatter:{Genres:['[[Genres/Documentary|DOCUMENTARY]]'],Year:2026,Status:'Completed','Year Rank':1}}, {frontmatter:{Genres:['Drama'],Year:2026,Status:'Completed','Year Rank':2}}] as unknown as MediaRow[];
  renderYearHeader(root,doc,{}, {app:h.app, rows:()=>rows,runCommand:vi.fn()});
  expect(root.querySelector('.fp-hub-title')?.textContent).toBe('2026 in Documentary');
  expect(root.querySelector('.fp-identity')?.textContent).toContain('1 seen');
  expect(root.querySelector('.library-year-segmented')).toBeNull();
  checkReadingLink(h.app, root.querySelector('.library-year-years button')!);
  expect(h.opened.at(-1)?.file).toBe(prior);
  root.empty();
  renderYearHeader(root,movie,{}, {app:h.app, rows:()=>rows,runCommand:vi.fn()});
  expect(root.querySelector('.fp-identity')?.textContent).toContain('2 seen');
  expect(root.querySelector('.library-year-segmented')).not.toBeNull();
  expect(root.querySelector<HTMLButtonElement>('.library-year-years button')!.disabled).toBe(true);
 });
});

it('links only a unique matching annual playlist inside a selected custom source', () => {
 const h = createMockApp(), paths = selectMovies(h, 'Film room');
 const data = new Map();
 const add = (path:string, fields = {}) => {
  data.set(path, {Type:'Playlist','Playlist Kind':'Annual','Media Type':'Movie',Year:2026,...fields});
  return h.addFile(path,'');
 };
 Object.assign(h.raw.metadataCache,{getFileCache:(f:{path:string})=>({frontmatter:data.get(f.path)})});
 add('Library/Movies/2026.md');
 add('Film room/Wrong source.md', {'Playlist Source Folder':'Library/Movies'});
 add('Film room/Project.md', {type:'project'});
 add('Film room/Wrong medium.md', {'Media Type':'TV'});
 add('Film room/Preview.md', {jack_preview_of:'X'});
 add('Film room/Edited.md', {'Exclude Genre':'Horror'});
 const good = add('Film room/Annual/Movies.md', {'Playlist Source Folder':'Film room'});
 expect(annualNotes(h.app).get('movie:2026')).toBe(good);
 add('Film room/Another.md');
 expect(annualNotes(h.app).size).toBe(0);
 paths.movie = 'Empty';
 expect(annualNotes(h.app).size).toBe(0);
});

it('resolves confirmed legacy annual notes and rechecks selection on navigation', () => {
 const h = createMockApp();
 const movie = h.addFile('Library/Movies/2026.md', '');
 const prior = h.addFile('Library/Movies/2025.md', '');
 const paths = selectMovies(h, 'Library/Movies');
 let mode = 'legacy';
 Object.assign(h.raw, {plugins:{plugins:{'jack-library':{readMediaFolderRevision:()=>{
  if (mode === 'pending') throw Error('pending');
  return {selection:mode === 'legacy' ? undefined : mode === 'unsupported' ? {version:null,paths} : {version:1,paths:{}},revision:1};
 }}}}});
 Object.assign(h.raw.metadataCache,{getFileCache:(file:TFile)=>({frontmatter:{Type:'Playlist','Playlist Kind':'Annual','Media Type':'Movie',Year:Number(file.basename)}})});
 expect(annualNotes(h.app).get('movie:2025')).toBe(prior);
 const root = document.body.createDiv();
 renderYearHeader(root,movie as unknown as TFile,{}, {app:h.app,rows:()=>[],runCommand:vi.fn()});
 for (mode of ['pending','unsupported','fresh']) {
  expect(annualNotes(h.app).size).toBe(0);
  root.querySelector<HTMLButtonElement>('.library-year-years button')!.click();
  expect(h.opened).toHaveLength(0);
 }
});

describe('annual heading ownership', () => {
 const releases: (() => void)[] = [];
 beforeEach(() => {
  document.body.classList.add('show-inline-title');
  document.body.createEl('style').textContent = readFileSync('src/dashboard.css', 'utf8').split('\n')
   .filter(line => line.includes('.fp-hub-title') && line.startsWith('body.show-inline-title')).join('\n');
 });
 afterEach(() => {
  for (const release of releases.splice(0)) release();
  document.body.classList.remove('show-inline-title');
 });
 function annual(live: boolean, basename = '2026 in books', genre = '', embedded = false, detached = false) {
  const h = createMockApp(), path = 'Library/Books';
  Object.assign(h.raw, {plugins:{plugins:{'jack-library':{readMediaFolderRevision:()=>({selection:undefined,revision:1})}}}});
  Object.assign(h.raw.vault, {getFolderByPath:(name:string)=>name === path ? {path} : null});
  const file = h.addFile(path + '/' + basename + '.md', '') as unknown as TFile;
  Object.assign(h.raw.metadataCache,{getFileCache:()=>({frontmatter:{Type:'Playlist','Playlist Kind':'Annual','Media Type':'Book',Year:2026,'Require Genre':genre}})});
  const host = document.body.createDiv({cls: (live ? 'markdown-source-view is-live-preview' : 'markdown-preview-view') + ' folio-hub'});
  const sizer = host.createDiv({cls:live ? 'cm-sizer' : 'markdown-preview-sizer'});
  const parent = live ? sizer : sizer.createDiv({cls:'mod-header'});
  const title = parent.createDiv({cls:'inline-title', text:basename});
  // Model native layout availability separately from the generated heading's actual CSS.
  title.checkVisibility = () => !title.hidden && title.style.display !== 'none';
  title.getClientRects = () => [new DOMRect(0,0,200,28)] as unknown as DOMRectList;
  const container = embedded ? sizer.createDiv({cls:'internal-embed markdown-embed'}) : sizer;
  const root = container.createDiv({cls:live ? 'cm-embed-block' : 'block-language-library-year'});
  if (detached) root.remove();
  const runCommand = vi.fn();
  const release = renderYearHeader(root,file,{}, {app:h.app, rows:()=>[],runCommand});
  if (release) releases.push(release);
  const heading = root.querySelector<HTMLElement>('.fp-hub-title')!;
  return {heading, title, root, parent, container, release, runCommand, file, hidden:()=>getComputedStyle(heading).display === 'none'};
 }
 it.each([false,true])('uses only its matching native title, including setting changes (live %s)', async live => {
  const f = annual(live,'2026 IN Books');
  expect(f.hidden()).toBe(true);
  expect(f.title.textContent).toBe('2026 IN Books');
  expect(f.heading.textContent).toBe('2026 in books');
  expect(f.root.querySelector('.library-index-title')).toBeNull();
  expect(f.root.querySelector('.fp-identity')?.textContent).toContain('0 read');
  expect(f.root.querySelector('.library-year-current')?.textContent).toBe('2026');
  expect(f.root.querySelector('.library-year-segmented [aria-pressed=true]')?.textContent).toBe('Books');
  f.root.querySelector<HTMLButtonElement>('.fp-hub-actions button')!.click();
  await Promise.resolve();
  expect(f.runCommand).toHaveBeenCalledWith(expect.any(String), {targetFilePath:f.file.path});
  document.body.classList.remove('show-inline-title');
  expect(f.hidden()).toBe(false);
  document.body.classList.add('show-inline-title');
  expect(f.hidden()).toBe(true);
  f.title.textContent = 'My reading year';
  await Promise.resolve();
  expect(f.hidden()).toBe(false);
  f.title.textContent = ' 2026 in books ';
  await Promise.resolve();
  expect(f.hidden()).toBe(true);
  f.title.hidden = true;
  await Promise.resolve();
  expect(f.hidden()).toBe(false);
  f.title.hidden = false;
  f.title.remove();
  await Promise.resolve();
  expect(f.hidden()).toBe(false);
  f.parent.prepend(f.title);
  await Promise.resolve();
  expect(f.hidden()).toBe(true);
  f.release?.();
  f.title.textContent = '2026 in books';
  await Promise.resolve();
  expect(f.hidden()).toBe(false);
 });
 it.each([false,true])('preserves unrelated, filtered and embedded context in a hub (live %s)', async live => {
  const other = annual(!live);
  const local = annual(live);
  local.title.remove();
  await Promise.resolve();
  expect(local.hidden()).toBe(false);
  expect(other.hidden()).toBe(true);
  for (const custom of ['My reading year','2026 in book','2026 in books!']) expect(annual(live,custom).hidden()).toBe(false);
  expect(annual(live,'2026 in History','History').hidden()).toBe(false);
  expect(annual(live,'2026 in books','',true).hidden()).toBe(false);
 });
 it('checks the local Reading title on insertion and releases the hook on unload', () => {
  const previous = Object.getOwnPropertyDescriptor(HTMLElement.prototype,'onNodeInserted');
  let insert: (() => void) | undefined;
  Object.defineProperty(HTMLElement.prototype,'onNodeInserted',{configurable:true,value:(cb:()=>void)=>{insert=cb;return ()=>{insert=undefined;};}});
  try {
   const f = annual(false,'2026 in books','',false,true);
   expect(f.heading.classList.contains('library-year-duplicate')).toBe(false);
   f.container.append(f.root);
   insert?.();
   expect(f.hidden()).toBe(true);
   f.release?.();
   expect(insert).toBeUndefined();
  } finally {
   if (previous) Object.defineProperty(HTMLElement.prototype,'onNodeInserted',previous);
   else Reflect.deleteProperty(HTMLElement.prototype,'onNodeInserted');
  }
 });
});
