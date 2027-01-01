import {afterEach, expect, it, vi} from 'vitest';
import * as obsidian from 'obsidian';
import {createBundledAddServices} from '../src/bundled-add-media';
import {createMockApp, installObsidianDom} from './obsidian-mock';

const cleanup: Array<() => void> = [];
afterEach(() => {
    while (cleanup.length) cleanup.pop()?.();
    vi.useRealTimers();
    document.body.replaceChildren();
});

function fixture(legacy = false) {
    installObsidianDom();
    const prior = Object.getOwnPropertyDescriptor(DocumentFragment.prototype, 'createDiv');
    Object.defineProperty(DocumentFragment.prototype, 'createDiv', {value: HTMLElement.prototype.createDiv, configurable: true});
    cleanup.push(() => {
        if (prior) Object.defineProperty(DocumentFragment.prototype, 'createDiv', prior);
        else Reflect.deleteProperty(DocumentFragment.prototype, 'createDiv');
    });
    const notices: Notice[] = [];
    class Notice {
        containerEl = document.createElement('div');
        buttons = new Map<string, () => void>();
        hide = vi.fn();
        constructor(readonly message: string | DocumentFragment, readonly duration: number) {
            notices.push(this);
        }
        addButton(label: string, callback: () => void) {
            this.buttons.set(label, () => {this.hide(); callback();});
        }
    }
    if (legacy) Reflect.deleteProperty(Notice.prototype, 'addButton');
    const m = createMockApp();
    Object.assign(m.raw.metadataCache, {on: m.raw.vault.on, offref: m.raw.vault.offref});
    const service = createBundledAddServices(m.app, {...obsidian, Notice} as unknown as typeof obsidian);
    cleanup.push(() => service.dispose());
    return {notices, service, queue: service.queue, file: m.addFile('Movies/One.md', 'One')};
}

it('finishes progress with a timed host receipt and runs only the chosen action after dismissal', async () => {
    const {queue, file, notices} = fixture();
    const undo = vi.fn(async () => {expect(notices[1].hide).toHaveBeenCalledOnce();});
    queue.enqueue({label: 'Adding', title: 'One', destination: 'Queue', run: async () => ({files: [file], undo})});
    await vi.waitFor(() => expect(notices).toHaveLength(2));
    expect(notices[0]).toMatchObject({message: 'Adding…', duration: 0});
    expect(notices[0].hide).toHaveBeenCalledOnce();
    expect(notices[1]).toMatchObject({message: 'One → Queue', duration: 7000});
    expect(notices[0].containerEl.hasAttribute('data-library-native-action')).toBe(false);
    expect(notices[1].containerEl.hasAttribute('data-library-native-action')).toBe(true);
    expect([...notices[1].buttons.keys()]).toEqual(['Open', 'Undo']);
    expect(undo).not.toHaveBeenCalled();
    const press = notices[1].buttons.get('Undo')!;
    press();
    press();
    notices[1].buttons.get('Open')!();
    await vi.waitFor(() => expect(notices[2]).toMatchObject({message: 'Undid One', duration: 3000}));
    expect(undo).toHaveBeenCalledOnce();
    expect(notices[2].buttons.size).toBe(0);
    expect(notices[2].containerEl.hasAttribute('data-library-native-action')).toBe(false);
});

it('keeps an inline action until retirement, hands off only remaining time and rejects stale input', () => {
    vi.useFakeTimers();
    const {queue, notices, service} = fixture();
    const run = vi.fn();
    let retire!: () => void;
    const sheet = {showReceipt(row: HTMLElement, close: () => void) {
        document.body.append(row);
        retire = close;
        return () => row.remove();
    }};
    queue.toast('Saved', [{text: 'Undo', run}], 7000, sheet);
    const stale = document.querySelector('button')!;
    expect(stale.textContent).toBe('Undo');
    expect(notices).toHaveLength(0);
    vi.advanceTimersByTime(2400);
    retire();
    stale.click();
    expect(notices[0]).toMatchObject({message: 'Saved', duration: 4600});
    service.dispose();
    notices[0].buttons.get('Undo')!();
    expect(run).not.toHaveBeenCalled();
});

it('handles a declined inline receipt, preserves explicit retry and keeps persistent recovery custom', () => {
    const {queue, notices} = fixture();
    const run = vi.fn();
    queue.toast('Failed', [{text: 'Retry', run}], 12000, {showReceipt: () => undefined});
    expect(notices[0]).toMatchObject({message: 'Failed', duration: 12000});
    notices[0].buttons.get('Retry')!();
    notices[0].buttons.get('Retry')!();
    expect(run).toHaveBeenCalledOnce();
    queue.toast('Recovery', [], 0);
    expect(notices[1].message).toBeInstanceOf(DocumentFragment);
    expect(notices[1].containerEl.hasAttribute('data-library-native-action')).toBe(false);
});

it('keeps the timed TV List Add receipt native even with a legacy pulse callback', async () => {
    const {queue, file, notices} = fixture();
    const pulseReceipt = vi.fn(() => true);
    const undo = vi.fn();
    queue.enqueue({label: 'Added 1 show', quiet: true, success: () => 'Added 1 show', expectedSaves: 1,
        pulseReceipt, run: () => ({files: [file], savedKind: 'add', undo})});
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]).toMatchObject({message: 'Added 1 show', duration: 7000});
    expect(pulseReceipt).not.toHaveBeenCalled();
    notices[0].buttons.get('Undo')!();
    expect(undo).toHaveBeenCalledOnce();
});

it.each([
    [Error('Library: newer edits prevent Undo'), 'newer edits prevent Undo'],
    [Object.assign(Error('private adapter detail'), {hasPartialWrites: true}), 'Check the affected notes'],
    [Object.assign(Error('private adapter detail'), {uncertainPaths: ['One.md']}), 'Check the affected notes'],
] as const)('retires an uncertified Undo after %s', async (error, explanation) => {
    const {queue, file, notices} = fixture();
    const undo = vi.fn().mockRejectedValue(error);
    queue.enqueue({label: 'Adding', quiet: true, run: () => ({files: [file], undo})});
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    const press = notices[0].buttons.get('Undo')!;
    press();
    await vi.waitFor(() => expect(notices).toHaveLength(2));
    expect(notices[1].buttons.size).toBe(0);
    expect(notices[1].message).toContain(explanation);
    expect(notices[1].message).not.toContain('private adapter detail');
    press();
    expect(undo).toHaveBeenCalledOnce();
});

it('offers one continuation for a writer-certified remainder', async () => {
    const {queue, file, notices} = fixture();
    const undo = vi.fn().mockRejectedValueOnce(Object.assign(Error('busy'), {retryableUndo: true, uncertainPaths: ['One.md']}))
        .mockResolvedValue(undefined);
    queue.enqueue({label: 'Adding', quiet: true, run: () => ({files: [file], undo})});
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    notices[0].buttons.get('Undo')!();
    await vi.waitFor(() => expect(notices).toHaveLength(2));
    const retry = notices[1].buttons.get('Retry Undo')!;
    retry();
    retry();
    await vi.waitFor(() => expect(notices[2].message).toBe('Undid Adding'));
    expect(undo).toHaveBeenCalledTimes(2);
});

it('honors a non-retryable failure anywhere in a retry-enabled job', async () => {
    const {queue, notices} = fixture();
    queue.enqueue({label: 'Adding', quiet: true, retryOnFailure: true, run: () => ({
        failures: [{message: 'offline'}, {message: 'unverified', retryable: false}],
    })});
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0].buttons.size).toBe(0);
    expect(notices[0].message).toContain('Some changes may remain.');
});

for (const legacy of [false, true]) {
    it.each([
        ['read failure', {undoId: 'saved:1'}, true],
        ['verified remainder', {undoId: 'saved:1', hasPartialWrites: true, uncertainPaths: ['Other.md']}, true],
        ['retained edit', {retryableUndo: true}, true],
        ['newer edits', {}, false],
        ['spent receipt', {undoId: '', hasPartialWrites: true}, false],
        ['invalid receipt', {undoId: 7}, false],
    ] as const)(`${legacy ? 'legacy' : 'native'} Add keeps only the original certified continuation for %s`, async (_, details, retryable) => {
        const {queue, file, notices} = fixture(legacy);
        const undo = vi.fn().mockRejectedValueOnce(Object.assign(Error('Library: Undo interrupted'), details)).mockResolvedValue(undefined);
        const run = vi.fn(() => ({files: [file], undo}));
        queue.enqueue({label: 'Adding', quiet: true, run});
        const action = (index: number, text: string) => {
            const notice = notices[index];
            if (!legacy) return notice.buttons.get(text);
            const button = [...(notice.message as DocumentFragment).querySelectorAll('button')].find(item => item.textContent === text);
            return button?.click.bind(button);
        };
        await vi.waitFor(() => expect(notices).toHaveLength(1));
        if (legacy) expect(notices[0].containerEl.hasAttribute('data-library-native-action')).toBe(false);
        const press = action(0, 'Undo')!;
        press();
        await vi.waitFor(() => expect(notices).toHaveLength(2));
        press();
        const retry = action(1, 'Retry Undo');
        expect(Boolean(retry)).toBe(retryable);
        if (retry) {
            retry();
            retry();
            await vi.waitFor(() => expect(notices).toHaveLength(3));
            const result = notices[2].message;
            expect(typeof result === 'string' ? result : result.textContent).toBe('Undid Adding');
        }
        expect(undo).toHaveBeenCalledTimes(retryable ? 2 : 1);
        expect(run).toHaveBeenCalledOnce();
    });
}

it('schedules and cancels an inline receipt on the actual popout owner even if its row is adopted again', () => {
    const {queue} = fixture();
    const frame = document.body.appendChild(document.createElement('iframe'));
    const popup = frame.contentWindow!;
    const schedule = vi.spyOn(popup, 'setTimeout').mockReturnValue(871);
    const cancel = vi.spyOn(popup, 'clearTimeout').mockImplementation(() => {});
    const mainCancel = vi.spyOn(window, 'clearTimeout');
    try {
        let row!: HTMLElement;
        const sheet = {showReceipt: (el: HTMLElement) => {
            row = el;
            popup.document.body.append(el);
            return () => el.remove();
        }};
        const receipt = queue.toast('Timed in popout', [], 7000, sheet);
        expect(row.ownerDocument).toBe(popup.document);
        expect(schedule).toHaveBeenCalledWith(expect.any(Function), 7000);
        document.body.append(row); // The originally scheduled timer still belongs to the popup.
        receipt.hide();
        expect(cancel).toHaveBeenCalledWith(871);
        expect(mainCancel).not.toHaveBeenCalledWith(871);
        expect(row.isConnected).toBe(false);
    } finally {
        schedule.mockRestore(); cancel.mockRestore(); mainCancel.mockRestore(); frame.remove();
    }
});
