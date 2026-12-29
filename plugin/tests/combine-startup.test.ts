// @vitest-environment node
import {expect, it} from 'vitest';
import {runInNewContext} from 'node:vm';
import {combineStartup} from '../combine-startup.mjs';
import {packLazyBundle} from '../lazy-bundle.mjs';

const edge = (name: string, kind = 'import-statement') => ({path: 'dist/' + name + '.js', kind});
const lazy = (name: string) => edge(name, 'dynamic-import');
const host = {path: 'obsidian', kind: 'import-statement', external: true};
function fixture() {
    const modules: Record<string, [string, ReturnType<typeof edge>[]]> = {
        main: [`import {a as first, a as again, count, open} from "./one.js";
            import "./effect.js"; import {a as second} from "./two.js";
            import {trace} from "obsidian";
            trace.push("main"); export const label="./one.js";
            export const read=()=>[first===again, count, second];
            export const singleton=first, left=()=>import("./left.js"), right=open;`,
            [edge('one'), edge('effect'), edge('two'), host, lazy('left')]],
        one: [`import {trace} from "obsidian"; trace.push("one");
            export let count=0; export const a={}, add=()=>++count, open=()=>import("./right.js");`, [host, lazy('right')]],
        effect: ['import {trace} from "obsidian"; trace.push("effect");', [host]],
        two: ['import {trace} from "obsidian"; trace.push("two"); export const a=42;', [host]],
        left: [`import {a, add} from "./one.js"; import "./nested.js"; import {a as b} from "./two.js";
            export const object=a, increment=add, value=b;`, [edge('one'), edge('nested'), edge('two')]],
        right: [`import {a, count} from "./one.js"; export const object=a, read=()=>count;
            export const next=()=>import("./nested.js");`, [edge('one'), lazy('nested')]],
        nested: ['import "./effect.js"; export const value="nested";', [edge('effect')]],
    };
    return {
        outputFiles: Object.entries(modules).map(([name, [text]]) => ({path: edge(name).path, text})),
        metafile: {outputs: Object.fromEntries(Object.entries(modules).map(([name, [, imports]]) =>
            [edge(name).path, {imports, inputs: {'src/common.ts': {bytesInOutput: 1}}}]))},
    };
}

async function exercise(split: ReturnType<typeof fixture>) {
    const {code} = await packLazyBundle(split);
    const trace: string[] = [];
    const runtime = {module: {exports: {}}, require: (name: string) => {
        expect(name).toBe('obsidian');
        return {trace};
    }, Blob, Response, DecompressionStream};
    runInNewContext(code, runtime);
    const main = runtime.module.exports as {
        singleton: object, label: string, read(): unknown[],
        left(): Promise<{object: object, increment(): number, value: number}>,
        right(): Promise<{object: object, read(): number, next(): Promise<{value: string}>}>,
    };
    expect(trace).toEqual(['one', 'effect', 'two', 'main']);
    expect(main.label).toBe('./one.js');
    expect(main.read()).toEqual([true, 0, 42]);
    const [left, right, again] = await Promise.all([main.left(), main.right(), main.left()]);
    expect(left).toBe(again);
    expect(left.object).toBe(main.singleton);
    expect(right.object).toBe(main.singleton);
    expect(left.value).toBe(42);
    expect(left.increment()).toBe(1);
    expect(right.read()).toBe(1);
    expect(main.read()).toEqual([true, 1, 42]);
    expect((await right.next()).value).toBe('nested');
    expect(trace).toEqual(['one', 'effect', 'two', 'main']);
}

it('keeps live imports and ordered side effects across concurrent cold opens', async () => {
    const original = fixture();
    await exercise(original);
    const merged = await combineStartup(original);
    expect(merged.metafile.outputs['dist/shared.js'].inputs['src/common.ts'].bytesInOutput).toBe(3);
    expect(merged.metafile.outputs['dist/left.js'].imports).toEqual([edge('shared'), edge('nested')]);
    await exercise(merged);
});

it.each(['import fallback from', 'import * as ns from', 'export {a} from'])('refuses %s at the boundary', async form => {
    const split = fixture();
    split.outputFiles[0].text = split.outputFiles[0].text.replace(/^import .*? from/u, form);
    await expect(combineStartup(split)).rejects.toThrow('Unsupported startup import');
});

it('rejects invalid graphs before bundling', async () => {
    const reject = async (change: (split: ReturnType<typeof fixture>) => void, reason: string) => {
        const split = fixture();
        change(split);
        await expect(combineStartup(split)).rejects.toThrow(reason);
    };
    await reject(s => s.outputFiles.pop(), 'Missing split file');
    await reject(s => delete s.metafile.outputs['dist/left.js'], 'Invalid split dependency');
    await reject(s => s.metafile.outputs['dist/one.js'].imports.push(edge('one')), 'Startup cycle');
    await reject(s => s.metafile.outputs['dist/one.js'].imports.push(edge('main')), 'Invalid split dependency');
    await reject(s => s.metafile.outputs['dist/one.js'].imports.push(lazy('two')), 'Dynamic startup import');
    await reject(s => s.metafile.outputs['dist/one.js'].imports.push({...host, path: 'fs'}), 'Unsupported host');
    await reject(s => s.metafile.outputs['dist/main.js'].imports.push(edge('one')), 'after host');
    await reject(s => s.metafile.outputs['dist/main.js'].imports.unshift(edge('one')), 'Changed static imports');
    await reject(s => s.metafile.outputs['dist/shared.js'] = s.metafile.outputs['dist/main.js'], 'filename collision');
    await reject(s => s.outputFiles[1].text += 'import("./unexpected.js");', 'Changed dynamic imports');
    await reject(s => s.outputFiles[1].text += 'require("fs");', 'Unexpected require');
    await reject(s => s.outputFiles[0].text = s.outputFiles[0].text.replace('"./one.js"', '"./one.js" with {type:"json"}'),
        'Unsupported startup import');
});
