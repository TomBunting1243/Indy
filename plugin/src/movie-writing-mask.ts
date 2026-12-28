import {writingSlots} from './review-order';

export {movieWritingBoundary} from './review-order';

/** Hide all writing interiors from legacy discovery, preserving the boundaries,
 * original line breaks and UTF-16 offsets used to splice the untouched source. */
export function maskMovieWriting(body: string): string {
    const slots = writingSlots(body);
    if (!slots.length) return body;
    let masked = '', cursor = 0;
    for (const slot of slots) {
        masked += body.slice(cursor,slot.from)
            + body.slice(slot.from,slot.to).replace(/[^\r\n]+/gu,line => ' '.repeat(line.length));
        cursor = slot.to;
    }
    return masked + body.slice(cursor);
}
