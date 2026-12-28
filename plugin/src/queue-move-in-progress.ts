/** Raised only before starting a queue restore, while another move owns the queue. */
export class QueueMoveInProgress extends Error {
    readonly retryableUndo = true;
    constructor() {super('A queue move is in progress. Try Undo again when it finishes.');}
}
