// @vitest-environment node
import {afterEach,expect,it,vi} from 'vitest';
import {runInNewContext} from 'node:vm';
import {inflateSync} from 'node:zlib';
import ts from 'typescript';
import {decodeLazyPayload,encodeLazyPayload,lazyPrefix,packLazyBundle,verifyLazyPayload} from '../lazy-bundle.mjs';

afterEach(()=>vi.unstubAllEnvs());

function fixture(count=16) {
    const files=Array.from({length:count},(_,i)=>'part'+i+'.js');
    const entry='export const open=['+files.map(file=>'()=>import("./'+file+'")').join(',')+'];';
    const modules=[entry,...files.map((_,i)=>`globalThis.hits.push(${i});
        export const résumé="${i}:${'é📚'.repeat(720)}";
        ${i===0 && count>1?'export const nested=()=>import("./part1.js");':''}`)];
    const paths=['main.js',...files].map(f=>'dist/'+f);
    const lazy=(path:string)=>({path,kind:'dynamic-import'});
    return {
        metafile:{outputs:Object.fromEntries(paths.map((path,i)=>[path,{
            imports:i===0?paths.slice(1).map(lazy):i===1&&count>1?[lazy(paths[2])]:[],inputs:{},
        }]))},
        outputFiles:paths.map((path,i)=>({path,text:modules[i]})),
    };
}

type Packed=Awaited<ReturnType<typeof packLazyBundle>>;
function parts(packed:Packed) {
    const ast=ts.createSourceFile('main.js',packed.code,ts.ScriptTarget.ES2022,false,ts.ScriptKind.JS);
    const suffixes=new Map<string,string>();
    let prefix='';
    function walk(node:ts.Node) {
        if(ts.isPropertyAssignment(node)&&ts.isStringLiteral(node.name)&&ts.isStringLiteral(node.initializer))
            suffixes.set(node.name.text,node.initializer.text);
        else if(ts.isStringLiteral(node)&&node.text.length===packed.lazyPrefix.storedBytes) prefix=node.text;
        ts.forEachChild(node,walk);
    }
    walk(ast);
    expect(prefix.length).toBe(packed.lazyPrefix.storedBytes);
    const tails=packed.sizes.filter(row=>!row.startup).map(row=>{
        if (!row.runtimeId) throw Error('Missing deferred module identity');
        const encoded=suffixes.get(row.runtimeId)!;
        expect(encoded.length).toBe(row.storedBytes);
        return encoded;
    });
    return {prefix,tails};
}

function runtime(code:string,overrides:Record<string,unknown>={}) {
    const hits:number[]=[];
    const context={module:{exports:{}},hits,Blob,Response,DecompressionStream,TextDecoder,...overrides};
    runInNewContext(code,context);
    type Part={résumé:string;nested:()=>Promise<Part>};
    return {hits,context,...context.module.exports as {open:(()=>Promise<Part>)[]}};
}

it('uses a stable byte ranking, including a cut inside UTF-8, and avoids small graphs',()=>{
    const bodies=Array.from({length:16},(_,i)=>Buffer.alloc(4200,i));
    bodies[4].write('📚',3679);
    const prefix=lazyPrefix(bodies);
    expect(prefix.equals(Buffer.concat(bodies).subarray(0,20480))).toBe(true);
    expect(prefix.at(-1)).toBe(0xf0);
    expect(lazyPrefix([Buffer.alloc(5000),...bodies]).equals(prefix)).toBe(true);
    expect(lazyPrefix(bodies.slice(0,15))).toHaveLength(0);
    expect(lazyPrefix(Array(16).fill(Buffer.alloc(4095)))).toHaveLength(0);
    expect(lazyPrefix(Array(16).fill(Buffer.alloc(4096)))).toHaveLength(20480);
});

it.each(['0','1'])('round trips every body and opens nested modules on compressor %s',async system=>{
    vi.stubEnv('LIBRARY_SYSTEM_ZLIB',system);
    const packed=await packLazyBundle(fixture());
    expect(packed.lazyPrefix.rawBytes).toBe(20480);
    const {prefix,tails}=parts(packed);
    const head=decodeLazyPayload(prefix);
    const inflated=tails.map(s=>inflateSync(Buffer.concat([head,decodeLazyPayload(s)])));
    const bodies=inflated.map(bytes=>bytes.subarray(20480));
    const raw=lazyPrefix(bodies);
    expect(tails).toHaveLength(16);
    for (const [i,bytes] of inflated.entries()) {
        expect(bytes.subarray(0,20480).equals(raw)).toBe(true);
        expect(bodies[i].length).toBe(packed.sizes[i+1].factoryBytes);
        expect(new TextDecoder('utf-8',{fatal:true}).decode(bodies[i])).toContain('é📚');
    }
    const {open,hits}=runtime(packed.code);
    expect(hits).toEqual([]);
    const [first,again,second]=await Promise.all([open[0](),open[0](),open[1]()]);
    expect(first).toBe(again);
    expect(await first.nested()).toBe(second);
    expect(first.résumé).toBe('0:'+'é📚'.repeat(720));
    expect(hits.sort()).toEqual([0,1]);
    expect((await packLazyBundle(fixture())).code).toBe(packed.code);
    const small=await packLazyBundle(fixture(1));
    expect(small.lazyPrefix).toEqual({rawBytes:0,storedBytes:0});
    expect((await runtime(small.code,{TextDecoder:undefined}).open[0]()).résumé).toBe(first.résumé);
},20000);

it('refuses swapped, damaged, truncated, trailing and mismatched data before execution',async()=>{
    vi.stubEnv('LIBRARY_SYSTEM_ZLIB','0');
    const packed=await packLazyBundle(fixture(),{minify:false});
    const {prefix,tails}=parts(packed);
    const head=decodeLazyPayload(prefix),tail=decodeLazyPayload(tails[0]);
    const decoded=inflateSync(Buffer.concat([head,tail]));
    const raw=decoded.subarray(0,20480),body=decoded.subarray(20480);
    expect(()=>verifyLazyPayload(raw,body,head,decodeLazyPayload(tails[1]))).toThrow();
    expect(()=>verifyLazyPayload(Buffer.alloc(raw.length),body,head,tail)).toThrow();
    expect(()=>verifyLazyPayload(raw,body,head,Buffer.concat([tail,Buffer.from([1])]))).toThrow();
    expect(()=>verifyLazyPayload(raw,body,head,Buffer.alloc(0))).toThrow();
    const altered=(s:string)=>s.slice(0,-1)+(s.endsWith('a')?'b':'a');
    for(const [from,to] of [[prefix,altered(prefix)],[tails[0],altered(tails[0])],
        [tails[0],encodeLazyPayload(tail.slice(0,-1))],[prefix,encodeLazyPayload(head.slice(1))]]) {
        const {open,hits}=runtime(packed.code.replace(from,()=>to));
        await expect(open[0]()).rejects.toThrow();
        expect(hits).toEqual([]);
    }
});

it('keeps cold failures retryable, validates the body slice and isolates fresh runtimes',async()=>{
    vi.stubEnv('LIBRARY_SYSTEM_ZLIB','0');
    const packed=await packLazyBundle(fixture());
    const {open,hits,context}=runtime(packed.code,{DecompressionStream:undefined});
    expect(hits).toEqual([]);
    await expect(open[0]()).rejects.toThrow(/unavailable/u);
    Object.assign(context,{DecompressionStream,TextDecoder:undefined});
    await expect(open[0]()).rejects.toThrow(/unavailable/u);
    Object.assign(context,{TextDecoder});
    for(const bad of [new Uint8Array(20480),new Uint8Array(20481).fill(255)]){
        context.Response=class extends Response {override async arrayBuffer(){return bad.buffer;}};
        await expect(open[0]()).rejects.toThrow();
    }
    expect(hits).toEqual([]);
    context.Response=Response;
    const first=await open[0]();
    expect(hits).toEqual([0]);
    const fresh=runtime(packed.code);
    expect(await fresh.open[0]()).not.toBe(first);
    expect(fresh.hits).toEqual([0]);
});
