// @vitest-environment node
import {inflateSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
import {transform} from 'esbuild';
import {expect, test} from 'vitest';
import {compactLazySource, decodeLazyPayload, packLazyBundle, restoreLazySource} from '../lazy-bundle.mjs';

const source = 'export let title = "雪🌙"; export function update() { title += "!"; }';
const options = {format: 'cjs', platform: 'browser', target: 'es2022', charset: 'utf8', minify: true} as const;

test('restores the exact esbuild source with both short and long local names', async () => {
    const {code} = await transform(source, options);
    for (const original of [code, code.replace(/\b([a-zA-Z])\b/gu, 'long$$$1')]) {
        const packed = compactLazySource(original);
        expect(packed.length).toBeLessThan(original.length);
        expect(Buffer.from(restoreLazySource(packed))).toEqual(Buffer.from(original));
    }
});

test('leaves unfamiliar builds, near misses and prologue text outside the prefix untouched', async () => {
    const {code} = await transform(source, options);
    for (const text of ['', 'module.exports={}', code.replace('enumerable:!0', 'enumerable:1'),
        '/* notice */' + code, (await transform(source, {...options, minify: false})).code]) {
        expect(compactLazySource(text)).toBe(text);
        expect(restoreLazySource(text)).toBe(text);
    }
});

test('a packed lazy module keeps checksums, synchronous startup and live exports', async () => {
    const entry = 'export const load=()=>import("./part.js");';
    const {code} = await packLazyBundle({
        metafile: {outputs: {
            'dist/main.js': {imports: [{path: 'dist/part.js', kind: 'dynamic-import'}], inputs: {}},
            'dist/part.js': {imports: [], inputs: {}},
        }},
        outputFiles: [{path: 'main.js', text: entry}, {path: 'part.js', text: source}],
    });
    const packed = code.match(/"\.\/1":"([^"]+)"/u)![1];
    const text = inflateSync(decodeLazyPayload(packed)).toString();
    expect(text.startsWith('\0')).toBe(true);
    expect(restoreLazySource(text)).toBe((await transform(source, options)).code);
    const broken = packed.slice(0, -1) + (packed.endsWith('0') ? '1' : '0');
    expect(() => decodeLazyPayload(broken)).toThrow(/invalid lazy payload/u);
    const context = {module: {exports: {} as {load: () => Promise<{title: string, update(): void}>}}};
    runInNewContext(code, context);
    expect(typeof context.module.exports.load).toBe('function');
    await expect(context.module.exports.load()).rejects.toThrow(/decompression unavailable/u);
    Object.assign(context, {Blob, Response, DecompressionStream});
    const part = await context.module.exports.load();
    part.update();
    expect((await context.module.exports.load()).title).toBe('雪🌙!');
});
