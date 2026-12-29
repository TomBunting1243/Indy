// @vitest-environment node
import {inflateSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
import {transform} from 'esbuild';
import {expect, test} from 'vitest';
import {decodeLazyPayload, packLazyBundle} from '../lazy-bundle.mjs';

const source = 'export let title = "雪🌙"; export function update() { title += "!"; }';
const options = {format: 'cjs', platform: 'browser', target: 'es2022', charset: 'utf8', minify: true} as const;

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
    expect(text).toBe((await transform(source, options)).code);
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
