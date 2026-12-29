import type LibraryPlugin from './main';
import type {TitleProfile} from './media-customization';
import type {MovieFieldType} from './movie-customization';
import type {Medium} from './media-lens-schemas';
import {resolveMediaFolder} from './media-folders';
import {isScopedTvPath} from './tv-import-scope';
import {isScopedBookPath} from './book-folder-scope';
import {documentSelection, eligibleNotes} from './document-actions';
import {readType} from './media-fields';
import {canReadProperty, readKey, titleFields} from './title-catalog';
import {DocumentIssue} from './document-defaults';

export interface DiscoveryRow {
    propertyName: string;
    present: number;
    filled: number;
    invalid: number;
    types: Map<MovieFieldType, number>;
    collision?: boolean;
}
export interface TitleDiscovery {
    total:number;
    coverage:Map<string,number>;
    suggestions:DiscoveryRow[];
    current():boolean;
}
export function discoveredType(row:DiscoveryRow) {
    return !row.invalid && !row.collision && row.types.size === 1 ? row.types.keys().next().value : undefined;
}

export const staleScan = 'The notes or folder changed. Scan again before using a property.';
const unavailable = 'The selected folder is unavailable. Check Library settings and scan again.';

// Keep counts and identity checks in the editor session only. Never retain
// frontmatter or note values, and never open a note to complete a cache miss.
export function discoverTitleProperties(plugin:LibraryPlugin, profile:TitleProfile):TitleDiscovery {
    const {kind} = profile, medium = kind.split('-')[0] as Medium;
    const {vault, metadataCache} = plugin.app;
    const ready = () => plugin.runtimeReady && !plugin.disposed && plugin.index?.isReady && !plugin.index.isMediaPending(medium);
    if (!ready()) throw new DocumentIssue('Library is still finding notes. Scan again when indexing finishes.');
    const scope = documentSelection(plugin,kind);
    const folder = resolveMediaFolder(vault,medium,plugin.readMediaFolderRevision().selection);
    if (!scope?.active() || !('folder' in folder)) throw new DocumentIssue(unavailable);
    const fields = titleFields(profile).filter(f => f.source!=='Calculated');
    const known = new Set(fields.flatMap(f => [f.key,...f.aliases]));
    const scan = () => {
        const candidates = vault.getMarkdownFiles().filter(file => medium === 'tv'
            ? isScopedTvPath(folder.path,file.path,vault.configDir)
            : medium === 'book' ? isScopedBookPath(file.path,folder)
            : file.parent === folder.folder && file.path.slice(0,file.path.lastIndexOf('/')) === folder.path);
        const files = [...new Set(eligibleNotes(plugin,kind,candidates))];
        const coverage = new Map<string,number>(), found = new Map<string,DiscoveryRow>();
        const names = new Map<string,string>();
        const evidence = files.map(file => {
            const fm = metadataCache.getFileCache(file)?.frontmatter;
            if (vault.getFileByPath(file.path) !== file || !fm || !scope.accepts(file,fm)) throw new DocumentIssue(staleScan);
            const observations:string[] = [];
            for (const {key,id,aliases} of fields) {
                if (Object.hasOwn(fm,key) || aliases.some(a => Object.hasOwn(fm,a))) {
                    coverage.set(id,(coverage.get(id) ?? 0)+1);
                    observations.push(id);
                }
            }
            for (const propertyName of Object.keys(fm)) {
                if (known.has(propertyName) || !canReadProperty(propertyName,profile)) continue;
                let row = found.get(propertyName);
                if (!row) {
                    row = {propertyName,present:0,filled:0,invalid:0,types:new Map()};
                    found.set(propertyName,row);
                    const key = readKey(propertyName), other = names.get(key);
                    if (other) row.collision = found.get(other)!.collision = true;
                    else names.set(key,propertyName);
                }
                row.present++;
                const descriptor = Object.getOwnPropertyDescriptor(fm,propertyName);
                const type = descriptor && 'value' in descriptor ? readType(descriptor.value) : 'invalid';
                observations.push(propertyName + ':' + (type ?? ''));
                if (type === 'invalid') row.invalid++;
                else if (type) {
                    row.filled++;
                    row.types.set(type,(row.types.get(type) ?? 0)+1);
                }
            }
            return {file,version:JSON.stringify([file.path,file.stat.mtime,file.stat.size,observations])};
        });
        if (!ready() || !scope.active()) throw new DocumentIssue(staleScan);
        const suggestions = [...found.values()].sort((a,b) => b.present-a.present || a.propertyName.localeCompare(b.propertyName));
        return {coverage,suggestions,evidence};
    };
    const {coverage,suggestions,evidence} = scan();
    return {total:evidence.length,coverage,suggestions,current() {
        try {
            if (!ready() || !scope.active()) return false;
            const next = scan().evidence;
            return next.length === evidence.length && next.every(({file,version},i) => file === evidence[i].file && version === evidence[i].version);
        } catch {return false;}
    }};
}
