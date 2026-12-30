import {parseYaml} from 'obsidian';
import {Parser,type CST} from 'yaml';

const decorated = (part:CST.SourceToken) => part.type === 'tag' || part.type === 'anchor' || part.type === 'explicit-key-ind';
const simple = (value?:CST.Token) => !value || value.type === 'scalar' || value.type === 'block-scalar'
    || value.type === 'single-quoted-scalar' || value.type === 'double-quoted-scalar';

function supported(value?:CST.Token) {
    if (value?.type === 'block-seq' || value?.type === 'flow-collection' && value.start.type === 'flow-seq-start') {
        return value.items.every(item => !item.key && !item.sep && !item.start.some(decorated) && simple(item.value));
    }
    return simple(value);
}

/** Use with the exact snapshot's own, unnormalized properties. Aliases and
 * explicit tags have already disappeared from the host's parsed values. */
export function titleYamlGuard(source:string): (key:string)=>boolean {
    const keys = new Map<string,boolean>();
    try {
        const header = /^\uFEFF?---\r?\n([\s\S]*?\n)---(?:\r?\n|$)/u.exec(source);
        if (!header) return () => false;
        let seen = false;
        for (const doc of new Parser().parse(header[1])) {
            if (doc.type === 'comment' || doc.type === 'space' || doc.type === 'newline') continue;
            if (seen || doc.type !== 'document' || doc.value?.type !== 'block-map' || doc.start.some(decorated)) return () => false;
            seen = true;
            for (const {key,start,sep,value} of doc.value.items) {
                // An aliased mapping key can shadow a literal key on a permissive host.
                if (key?.type === 'alias') return () => false;
                if (!key || (key.type !== 'scalar' && key.type !== 'single-quoted-scalar' && key.type !== 'double-quoted-scalar')) continue;
                const name:unknown = key.type === 'scalar' ? key.source : parseYaml(key.source);
                if (typeof name === 'string') keys.set(name,!keys.has(name) && !start.some(decorated) && !sep.some(decorated) && supported(value));
            }
        }
    } catch {return () => false;}
    return key => keys.get(key) === true;
}
