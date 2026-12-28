import type {TFile} from 'obsidian';
import {pathKey} from './media-folders';
import {seriesFileBase} from './tv-render';

/** A title can block creation, never identify a note to edit. Provider filenames add a year. */
export function conflictsWithTvTitle(note: {file: TFile; fm: Record<string, unknown>}, basename: string): boolean {
    const key = pathKey(seriesFileBase(basename));
    return [note.file.basename, note.fm.Title, note.fm.title].some(value =>
        (typeof value === 'string' || typeof value === 'number') && pathKey(seriesFileBase(String(value))) === key);
}
