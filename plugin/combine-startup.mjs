import path from 'node:path';
import {build} from 'esbuild';
import ts from 'typescript';
import {hostModules} from './lazy-bundle.mjs';

const entry = 'dist/main.js', shared = 'dist/shared.js';
const local = name => './' + path.posix.basename(name);
const internal = spec => spec.startsWith('./') ? 'dist/' + spec.slice(2) : null;
const isStatic = edge => edge.kind === 'import-statement';

function same(label, before, after) {
    if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Changed ' + label);
}

// The order here is also the evaluation order of the virtual entry's bare imports.
function inspect(outputs) {
    if (!outputs[entry]) throw Error('Missing startup entry');
    const eager = new Set(), visiting = new Set(), hosts = [], dynamic = [], external = new Set(), inputs = new Set();
    function visit(name) {
        if (visiting.has(name)) throw Error('Startup cycle at ' + name);
        if (eager.has(name)) return;
        visiting.add(name);
        let hostSeen = false;
        for (const edge of outputs[name].imports) {
            if (!isStatic(edge)) continue;
            if (edge.external) {
                hosts.push(edge.path);
                hostSeen = true;
            } else {
                if (name === entry && hostSeen) throw Error('Startup dependency after host import');
                visit(edge.path);
            }
        }
        visiting.delete(name);
        eager.add(name);
    }
    for (const [name, output] of Object.entries(outputs)) {
        if (!/^dist\/[\w.-]+\.js$/u.test(name)) throw Error('Unexpected split path: ' + name);
        for (const key of Object.keys(output.inputs)) inputs.add(key);
        for (const edge of output.imports) {
            if (edge.external) {
                if (!hostModules.includes(edge.path) || !(isStatic(edge) || edge.kind === 'require-call'))
                    throw Error('Unsupported host import: ' + edge.path);
                external.add(edge.kind + ':' + edge.path);
            } else if (!Object.hasOwn(outputs, edge.path) || edge.path === entry ||
                !(isStatic(edge) || edge.kind === 'dynamic-import')) {
                throw Error('Invalid split dependency: ' + edge.path);
            } else if (!isStatic(edge)) dynamic.push(edge.path);
        }
    }
    visit(entry);
    for (const name of dynamic) if (eager.has(name)) throw Error('Dynamic startup import: ' + name);
    const deferred = Object.keys(outputs).filter(name => !eager.has(name));
    eager.delete(entry);
    return {eager, inventory: [deferred, hosts, dynamic.sort(), [...external].sort(), [...inputs].sort()]};
}

// Validate actual declarations before a second bundling pass can remove any of them.
function parse(name, source, output) {
    const ast = ts.createSourceFile(name, source, ts.ScriptTarget.ES2022, false, ts.ScriptKind.JS);
    if (ast.parseDiagnostics.length) throw Error('Invalid split module: ' + name);
    const declarations = [], dynamic = [];
    function walk(node) {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
            declarations.push(node);
        } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
            if (node.arguments.length !== 1 || !ts.isStringLiteral(node.arguments[0])) throw Error('Unsupported dynamic import');
            dynamic.push(internal(node.arguments[0].text));
        } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
            const [target] = node.arguments;
            if (node.arguments.length !== 1 || !ts.isStringLiteral(target) ||
                !output.imports.some(i => i.external && i.kind === 'require-call' && i.path === target.text)) {
                throw Error('Unexpected require in ' + name);
            }
        } else ts.forEachChild(node, walk);
    }
    walk(ast);
    same('static imports in ' + name, output.imports.filter(isStatic).map(i => i.external ? i.path : local(i.path)),
        declarations.map(node => node.moduleSpecifier.text));
    same('dynamic imports in ' + name, output.imports.filter(i => i.kind === 'dynamic-import').map(i => i.path).sort(), dynamic.sort());
    return {ast, declarations};
}

const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ$_';
function alias(n) {
    return (n < alphabet.length ? '' : alias(Math.floor(n / alphabet.length) - 1)) + alphabet[n % alphabet.length];
}

// Each original file has its own export namespace. Preserve the consumer's local
// identifiers and keep the dependency live, even when multiple files export "a".
function rewrite(name, source, output, parsed, eager, exportsByFile, nextAlias) {
    const {ast, declarations} = parsed;
    const bindings = [], edits = [];
    for (const node of declarations) {
        const target = internal(node.moduleSpecifier.text);
        if (!eager.has(target)) continue;
        const clause = node.importClause;
        if (!ts.isImportDeclaration(node) || node.attributes ||
            (clause && (clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)))) {
            throw Error('Unsupported startup import in ' + name);
        }
        for (const item of clause?.namedBindings.elements ?? []) {
            const exported = item.propertyName ?? item.name;
            if (!ts.isIdentifier(exported)) throw Error('Unsupported startup binding');
            if (!exportsByFile.has(target)) exportsByFile.set(target, new Map());
            const names = exportsByFile.get(target);
            if (!names.has(exported.text)) names.set(exported.text, nextAlias());
            bindings.push(names.get(exported.text) + ' as ' + item.name.text);
        }
        edits.push([node.getStart(ast), node.end]);
    }
    const imports = [];
    let inserted = false;
    for (const edge of output.imports) {
        if (!eager.has(edge.path)) imports.push(edge);
        else if (!inserted) {
            inserted = true;
            imports.push({kind: 'import-statement', path: shared});
        }
    }
    const replacement = 'import' + (bindings.length ? '{' + bindings.join(',') + '}from' : '') + '"./shared.js";';
    for (let i = edits.length - 1; i >= 0; i--) {
        const [start, end] = edits[i];
        source = source.slice(0, start) + (i ? '' : replacement) + source.slice(end);
    }
    return {source, imports};
}

async function bundleShared(outputs, files, eager, exportsByFile) {
    const lines = outputs[entry].imports.filter(i => eager.has(i.path)).map(i => 'import "' + local(i.path) + '";');
    for (const [name, names] of exportsByFile) {
        const bindings = [...names].map(([key, value]) => key + ' as ' + value);
        lines.push('export{' + bindings.join(',') + '}from"' + local(name) + '";');
    }
    const result = await build({
        stdin: {contents: lines.join('\n'), sourcefile: 'shared.js', loader: 'js'},
        bundle: true, format: 'esm', target: 'es2022', platform: 'browser', minify: true,
        charset: 'utf8', metafile: true, write: false,
        plugins: [{name: 'startup', setup(builder) {
            builder.onResolve({filter: /.*/}, args => {
                const name = internal(args.path);
                if (args.kind === 'import-statement' && eager.has(name)) return {path: name, namespace: 'startup'};
                if (outputs[args.importer]?.imports.some(i => i.kind === args.kind &&
                    (i.external ? i.path === args.path : args.kind === 'dynamic-import' && i.path === name))) {
                    return {path: args.path, external: true};
                }
                throw Error('Unexpected startup dependency: ' + args.path);
            });
            builder.onLoad({filter: /.*/, namespace: 'startup'}, args => ({contents: files.get(args.path), loader: 'js'}));
        }}],
    });
    const info = result.metafile.outputs['stdin.js'];
    same('startup participants', [...eager].map(name => 'startup:' + name).sort(),
        Object.keys(result.metafile.inputs).filter(key => key !== 'shared.js').sort());
    const imports = info.imports.map(i => i.kind === 'dynamic-import' ? {kind: i.kind, path: internal(i.path)} : i);
    const inputs = Object.create(null);
    for (const name of eager) for (const [key, value] of Object.entries(outputs[name].inputs)) {
        inputs[key] ??= {bytesInOutput: 0};
        inputs[key].bytesInOutput += value.bytesInOutput;
    }
    return {source: result.outputFiles[0].text, metadata: {imports, inputs, exports: info.exports}};
}

// Only combine already-synchronous factories. Keep main and all deferred factories
// separate so startup never needs to inflate a payload or read another file.
export async function combineStartup(result) {
    const outputs = result.metafile.outputs;
    if (outputs[shared]) throw Error('Startup filename collision');
    const {eager, inventory} = inspect(outputs);
    const files = new Map(), parsed = new Map();
    for (const file of result.outputFiles) {
        const name = 'dist/' + path.basename(file.path);
        if (path.basename(path.dirname(file.path)) !== 'dist' || files.has(name) || !Object.hasOwn(outputs, name))
            throw Error('Unexpected split file: ' + file.path);
        files.set(name, file.text);
        const module = parse(name, files.get(name), outputs[name]);
        if (!eager.has(name)) parsed.set(name, module);
    }
    if (files.size !== Object.keys(outputs).length) throw Error('Missing split file');
    if (!eager.size) return result;
    const merged = {}, outputFiles = [], exportsByFile = new Map();
    let index = 0;
    function add(name, source, meta) {
        merged[name] = {...meta, bytes: Buffer.byteLength(source)};
        outputFiles.push({path: name, text: source});
    }
    for (const [name, output] of Object.entries(outputs)) {
        if (eager.has(name)) continue;
        const {source, imports} = rewrite(name, files.get(name), output, parsed.get(name), eager, exportsByFile, () => alias(index++));
        add(name, source, {...output, imports});
    }
    const {source, metadata} = await bundleShared(outputs, files, eager, exportsByFile);
    add(shared, source, metadata);
    same('split inventory', inventory, inspect(merged).inventory);
    return {metafile: {...result.metafile, outputs: merged}, outputFiles};
}
