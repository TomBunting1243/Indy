import {expect,it,vi} from 'vitest';
import {pinnedGoogleBook,canonicalGoogleBooksIdFromUrl,canonicalGoogleBooksUrl} from '../src/book-provider-identities';
import {renderBook, splitMedia, type BookSeed} from '../src/media-add-writer-core';
import bookSearchProvider from '../vendor/add-media/bookSearchProvider.js';
import bookIdentity from '../vendor/add-media/bookIdentity.js';
import {applyBookMove} from '../vendor/add-media/book-metadata.js';

const id = 'Volume_A-1',url = 'https://books.google.com/books?id='+id;
it.each([{'Google Books ID':id}, {google_books_id:id},{URL:url},{release_date_source:url},{'Google Books URL':url,'Google Books ID':id}])
('recognizes unambiguous Google facts %#', fm => expect(pinnedGoogleBook(fm)).toEqual({kind:'google',id}));
it('moves an existing volume identified only by release_date_source without replacing personal metadata', () => {
    const identity = bookIdentity();
    const original = {Type:'book', Title:'Personal title', Subtitle:'Personal subtitle', release_date_source:url, Status:'Backlog'};
    const fm = {...original};
    const item = identity.candidateFromSearchItem({source:'googleBooks', googleBooksId:id, googleBooksUrl:url, title:'Provider title'});
    const record = identity.recordFromFile({basename:'Personal title'}, fm);
    expect(identity.matchCandidate(item, [record])).toMatchObject({status:'match', reason:'Google Books ID'});
    applyBookMove(fm, item, 'Index', '2026-12-26', null, {normalizeStatus:(value:string) => value}, identity);
    expect(fm).toEqual({...original, Status:'Index', 'Date Modified':'2026-12-26'});
});
it.each([
    {'Google Books ID':0},{'Google Books ID':{}},{'Google Books ID':[]},{google_books_id:42},
    {URL:'<'+url+'>'},{URL:'[volume]('+url+')'},{URL:'//books.google.com/books?id=one'},
    {release_date_source:'books.google.com/books?id=one'}, {URL:'https://www.googleapis.com/books/v1/volumes/one'},
    {'Google Books ID':'one',URL:url},{'Google Books ID':'a/b'},{'Google Books ID':' vol '},{'Google Books URL':[]},
    {'Google Books ID':id,'Open Library Key':'bad'},{'Open Library Key':'/works/OL1W','Google Books URL':url},
    {URL:url+'&id=dup'},{URL:[url]},
])('fails closed on malformed or conflicting Google claims %#',fm => expect(pinnedGoogleBook(fm)).toEqual({kind:'invalid'}));
it.each([1,'historic',id])('preserves an explicit Open Library owner with a retired Google ID %s',value=>{
    expect(pinnedGoogleBook({'Open Library Key':'/works/OL1W','Google Books ID':value})).toEqual({kind:'none'});
});
it('never adopts a credential-bearing link or non-volume origin as the canonical saved URL',()=>{
    expect(canonicalGoogleBooksUrl(canonicalGoogleBooksIdFromUrl(url+'&key=mock'))).toBe(url);
    for(const s of ['https://books.google.com.evil.test/books?id=a','https://bad@books.google.com/books?id=a','https://books.google.com:82/books?id=a'])
        expect(canonicalGoogleBooksIdFromUrl(s)).toBeUndefined();
});
const metadata:BookSeed={source:'googleBooks',googleBooksId:id,id,url,title:'Volume',authors:['Author'],published:'2000',
    cover:'https://example.invalid/provider-cover',banner:'https://example.invalid/provider-banner',description:'provider description'};
const render=(seed:BookSeed)=>renderBook(seed,'Queue',{grade:'',date:'2026-01-02'},'2026-01-02',[{id:'overview',on:true}]);
it('explicitly owned Google volumes never persist provider-owned images or descriptions',()=>{
    const doc=render(metadata);
    expect(doc.content).not.toMatch(/provider-cover|provider description|provider-banner/u);
    expect(splitMedia(doc.content).fm).toMatchObject({'Google Books ID':id,'Google Books URL':url,URL:url,release_date_source:url});
});
it.each([{id:'other'},{url:'https://example.test'},{openLibrary:'/works/OL2W'},{firstPublished:true},
    {isbn10:'0306406152',isbn13:'9780140328721'}])('refuses conflicting caller-supplied Google sources %#',change=>{
    expect(()=>render({...metadata,...change})).toThrow(/Book/u);
});
it.each(['rate-limit','busy'])('preserves the exact fallback Open Library %s error rather than converting it to no-match',async code=>{
    const pressure=Object.assign(new Error('pressure'),{provider:'openLibrary',code,status:429,retryAfterMs:120000});
    const google=vi.fn().mockRejectedValue(Object.assign(new Error('outage'),{provider:'googleBooks',code:'network'}));
    const ol=vi.fn().mockRejectedValue(pressure);
    const books=bookSearchProvider({}, {user:{addProviders:()=>({googleBooks:{configured:async()=>true,search:google},openLibrary:{search:ol}})}});
    await expect(books.search('query')).rejects.toBe(pressure);
    expect(google).toHaveBeenCalledOnce();expect(ol).toHaveBeenCalledOnce();
});
