import type {LibraryGameDraft} from './game-library-edits';
import type {GameSheetContext} from './game-sheets';

type Undo = () => Promise<void>;

/** Finish inside the open sheet. Other actions and draft-only callers still
 * hand off on close. Return the original Undo without replaying the edit. */
export async function withGameFinish(
    context: GameSheetContext,
    open: () => Promise<LibraryGameDraft | null>,
    save: (draft: LibraryGameDraft, offered?: () => void) => Promise<Undo>,
) {
    let undo: Undo | undefined;
    context.saveFinish = async draft => {
        let offered = false;
        try {
            undo = await save(draft, () => {offered = true;});
            return 'saved';
        } catch (error) {
            // A rejected Vault.process may have published the replacement even
            // when its error has no partial-write marker.
            return offered || (error instanceof Error && 'hasPartialWrites' in error) ? 'uncertain' : 'refused';
        }
    };
    const draft = await open();
    return undo ?? (draft ? save(draft) : undefined);
}
