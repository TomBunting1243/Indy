import {setIcon} from 'obsidian';
import {displayDate, displayGrade, displayStatus, gradeOffered} from './display-format';
import {actions, button} from './kit/button';
import {GRADES, mediaStatuses} from './media-lens-schemas';
import {titleGrade} from './title-grade';
import {quickDateChoices} from './quick-dates';
import {guidePages, type GuideContext, type GuideExample} from './setup-guide-model';
import {statusToneOf} from './status-tone';

export interface GuideMenuItem {
    label: string;
    checked?: boolean;
    icon?: string;
    identity?: string;
    disabled?: boolean;
    separatorBefore?: boolean;
    run: () => void;
}

type Popup = {anchor: HTMLElement; close: (restore?: boolean) => void};
const openPopups = new WeakMap<HTMLElement, Popup>();

/** A body-level Obsidian Menu sits behind a native setup dialog. Keep the
 * popup in that dialog instead, outside the scrolling and animated note. */
function popup(anchor: HTMLElement, owner: AbortSignal, name: string, confirmation = false) {
    if (owner.aborted) return;
    const doc = anchor.ownerDocument, win = doc.defaultView;
    const dialog = anchor.closest<HTMLElement>('dialog');
    const host = dialog ?? anchor.closest<HTMLElement>('.ls-workflow') ?? anchor.parentElement;
    if (!host || !win) return;
    const previous = openPopups.get(host);
    previous?.close(false);
    if (previous?.anchor === anchor && !confirmation) return;

    const controller = new win.AbortController();
    const {signal} = controller;
    const panel = host.createDiv({cls: 'ls-workflow-menu', attr: {role: confirmation ? 'alertdialog' : 'menu', 'aria-label': name}});
    anchor.setAttr('aria-expanded', 'true');
    const close = (restore = true) => {
        if (signal.aborted) return;
        controller.abort();
        owner.removeEventListener('abort', dispose);
        openPopups.delete(host);
        panel.remove();
        anchor.setAttr('aria-expanded', 'false');
        if (restore && anchor.isConnected) anchor.focus({preventScroll: true});
    };
    const dispose = () => close(false);
    openPopups.set(host, {anchor, close});
    owner.addEventListener('abort', dispose, {once: true});

    const place = () => {
        if (signal.aborted) return;
        const box = host.getBoundingClientRect(), target = anchor.getBoundingClientRect();
        const viewport = win.visualViewport;
        const left = Math.max(box.left, viewport?.offsetLeft ?? 0) + 8;
        const top = Math.max(box.top, viewport?.offsetTop ?? 0) + 8;
        const right = Math.min(box.right, viewport ? viewport.offsetLeft + viewport.width : win.innerWidth) - 8;
        const bottom = Math.min(box.bottom, viewport ? viewport.offsetTop + viewport.height : win.innerHeight) - 8;
        const width = Math.max(0, right - left);
        const above = target.top - top - 4, below = bottom - target.bottom - 4;
        panel.setCssProps({'--ls-menu-width': width + 'px'});
        const height = panel.scrollHeight + 2;
        const up = below < height && above > below;
        const available = up ? above : below;
        const cap = Math.min(bottom - top, Math.max(100, available));
        const x = Math.max(left, Math.min(target.left, right - panel.offsetWidth));
        const y = Math.max(top, Math.min(up ? target.top - height - 4 : target.bottom + 4, bottom - Math.min(cap, height)));
        const origin = panel.offsetParent?.getBoundingClientRect() ?? box;
        panel.setCssProps({
            '--ls-menu-x': (x - origin.left) + 'px',
            '--ls-menu-y': (y - origin.top) + 'px',
            '--ls-menu-height': Math.max(0, cap) + 'px',
        });
    };
    const capture = {capture: true, signal};
    const dismiss = (event: Event) => {
        // WebKit can focus the containing dialog between a popup button's pointerdown and click.
        if (event.type === 'focusin' && event.target === dialog) return;
        const path = event.composedPath();
        if (!path.includes(panel) && !path.includes(anchor)) close(false);
    };
    const escape = (event: Event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
    };
    doc.addEventListener('pointerdown', dismiss, capture);
    doc.addEventListener('click', dismiss, capture);
    doc.addEventListener('focusin', dismiss, capture);
    doc.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !event.isComposing) escape(event);
        else if (!confirmation && event.key === 'Tab') close();
    }, capture);
    // Settings can intercept Escape and dispatch a cancel before DOM keydown.
    anchor.closest('.ls-workflow__body')?.addEventListener('guide-dismiss', escape, {signal});
    doc.addEventListener('cancel', event => {if (event.target === dialog) escape(event);}, capture);
    doc.addEventListener('scroll', event => {
        if (!event.composedPath().includes(panel)) place();
    }, capture);
    win.addEventListener('resize', place, {signal});
    win.visualViewport?.addEventListener('resize', place, {signal});
    win.visualViewport?.addEventListener('scroll', place, {signal});
    return {panel, signal, close, place};
}

export function openGuideMenu(anchor: HTMLElement, owner: AbortSignal, name: string, items: readonly GuideMenuItem[], onOpen?: (signal: AbortSignal) => void): void {
    if (!items.length) return;
    const menu = popup(anchor, owner, name);
    if (!menu) return;
    const {panel, signal, close, place} = menu;
    if (anchor.matches('.is-status, .is-grade')) panel.addClass('ls-workflow-menu--marks');
    const rows: HTMLButtonElement[] = [];
    let selected = 0;
    for (const item of items) {
        if (item.separatorBefore) panel.createDiv({cls: 'ls-workflow-menu__separator', attr: {role: 'separator'}});
        const control = button(panel, {
            kind: 'quiet', label: item.label, icon: item.icon, disabled: item.disabled, identity: item.identity, signal,
            onClick: () => {
                close();
                if (!owner.aborted) item.run();
            },
        });
        control.setAttr('role', item.checked === undefined ? 'menuitem' : 'menuitemradio');
        control.tabIndex = -1;
        if (item.checked !== undefined) control.setAttr('aria-checked', String(item.checked));
        if (item.checked) {
            setIcon(control.createSpan({cls: 'ls-workflow-menu__check', attr: {'aria-hidden': 'true'}}), 'check');
            if (!item.disabled) selected = rows.length;
        }
        if (!item.disabled) rows.push(control);
    }
    const focus = (index: number) => {
        if (!rows.length) return;
        selected = (index + rows.length) % rows.length;
        rows[selected].focus({preventScroll: true});
        rows[selected].scrollIntoView?.({block: 'nearest'});
    };
    panel.addEventListener('keydown', event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
        const current = rows.indexOf(panel.ownerDocument.activeElement as HTMLButtonElement);
        const index = current < 0 ? selected : current;
        if (event.key === 'Enter' || event.key === ' ') rows[index]?.click();
        else if (event.key === 'ArrowDown') focus(index + 1);
        else if (event.key === 'ArrowUp') focus(index - 1);
        else if (event.key === 'Home') focus(0);
        else if (event.key === 'End') focus(rows.length - 1);
        else if (event.key.length === 1) {
            for (let i = 1; i <= rows.length; i++) {
                const j = (index + i) % rows.length;
                if (rows[j].textContent?.toLowerCase().startsWith(event.key.toLowerCase())) {focus(j); break;}
            }
        } else return;
        event.preventDefault();
        event.stopPropagation();
    }, {signal});
    onOpen?.(signal);
    place();
    focus(selected);
}

function attachMenu(anchor: HTMLButtonElement, ctx: GuideContext, name: string, items: GuideMenuItem[], hint?: string) {
    const {signal} = ctx;
    anchor.setAttr('aria-haspopup', 'menu');
    anchor.setAttr('aria-expanded', 'false');
    const open = () => openGuideMenu(anchor, signal, name, items, menuSignal => {
        if (hint) ctx.tempHint?.(hint, menuSignal);
    });
    anchor.addEventListener('click', open, {signal});
    anchor.addEventListener('keydown', event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        open();
    }, {signal});
}

function confirmMove(anchor: HTMLElement, ctx: GuideContext, status: string) {
    const title = 'Move to ' + status + '?';
    const dialog = popup(anchor, ctx.signal, title, true);
    if (!dialog) return;
    const {panel, signal, close, place} = dialog;
    panel.addClass('ls-workflow-menu--move');
    panel.createEl('strong', {text: title});
    const detail = 'This playthrough will end as Abandoned. Your hours and notes will be kept.';
    panel.createEl('p', {text: detail});
    const {example} = ctx;
    const today = quickDateChoices(new Date())[0].value;
    const stopped = panel.createEl('label', {text: 'Stopped'}).createEl('input');
    stopped.type = 'date';
    stopped.max = today;
    stopped.min = example.lastPlayed || example.started || '';
    stopped.value = today;
    stopped.required = true;
    const notes = panel.createEl('label', {text: 'Notes'}).createEl('textarea', {attr: {rows: '2'}});
    const row = actions(panel);
    const cancel = button(row, {kind: 'secondary', label: 'Cancel', identity: 'status-cancel', signal, onClick: () => close()});
    button(row, {kind: 'primary', label: 'End and move', identity: 'status-end', signal, onClick: () => {
        if (!stopped.reportValidity()) return;
        const entry = [displayDate(stopped.value), 'Abandoned playthrough', notes.value.trim()].filter(Boolean).join(' · ');
        close();
        ctx.save({status, log: [entry, ...example.log]}, 'Playthrough ended · Moved to ' + status);
    }});
    place();
    cancel.focus({preventScroll: true});
}

function chooseStatus(anchor: HTMLElement, ctx: GuideContext, value: string) {
    const {example} = ctx;
    const status = displayStatus(value, example.medium);
    if (status === example.status) return;
    if (value === 'Completed') {
        ctx.go(example.medium === 'movie' ? 'activity' : 'finish');
        return;
    }
    if (example.medium === 'game') {
        if (value === 'In Progress') {ctx.go('activity'); return;}
        if (example.status === 'In progress') {confirmMove(anchor, ctx, status); return;}
    }
    ctx.save(guideStatusPatch(example, status), example.title + ' → ' + status);
}

export function guideStatusPatch(example: Readonly<GuideExample>, status: string): Partial<GuideExample> {
    const patch: Partial<GuideExample> = {status};
    if (example.medium === 'book' && status === 'Reading' && example.status !== status) {
        // Finishing a manual book clears Started. Saved progress keeps a string even when left blank.
        const finished = example.status === 'Finished' || (!example.manual && example.page === guidePages)
            || (example.manual && example.lastFinished && example.started === undefined);
        if (finished) {
            patch.page = 0;
            patch.started = quickDateChoices(new Date())[0].value;
        }
    }
    return patch;
}

function storedStatus({medium, status}: Readonly<GuideExample>): string {
    return mediaStatuses(medium).find(value => displayStatus(value, medium) === status) ?? status;
}

export function mountGuideStatus(parent: HTMLElement, ctx: GuideContext, dateLine?: string): void {
    const {medium, status} = ctx.example;
    const choices = mediaStatuses(medium).filter(value => value !== 'Wishlist');
    const current = storedStatus(ctx.example);
    if (!choices.includes(current)) choices.push(current);
    const anchor = parent.createEl('button', {
        cls: 'library-header-chip is-status is-' + statusToneOf(current),
        attr: {type: 'button', 'aria-label': 'Status ' + status, 'data-fd-control': 'guide-status'},
    });
    anchor.createSpan({cls: 'lh-chip-label', text: status});
    setIcon(anchor.createSpan({cls: 'lh-chip-caret', attr: {'aria-hidden': 'true'}}), 'chevron-down');
    const items: GuideMenuItem[] = [];
    if (dateLine) items.push({label: dateLine, identity: 'status-last-finished', disabled: true, run: () => undefined});
    for (const value of choices) {
        const label = displayStatus(value, medium);
        items.push({label, identity: 'status-' + label, checked: value === current,
            separatorBefore: !!dateLine && value === choices[0], run: () => chooseStatus(anchor, ctx, value)});
    }
    attachMenu(anchor, ctx, 'Set status', items, 'A status shows your plans or progress, like Queue for what’s next.');
}

export function mountGuideGrade(parent: HTMLElement, ctx: GuideContext): void {
    const {example} = ctx;
    const fields = {Rating: example.grade};
    const grade = titleGrade(fields);
    const kind = example.medium === 'tv' ? 'tv-show' : example.medium;
    if (!gradeOffered(kind, storedStatus(example), grade, fields)) return;
    const shown = displayGrade(grade);
    const anchor = parent.createEl('button', {
        cls: 'library-header-chip is-grade' + (grade ? '' : ' is-empty'),
        attr: {type: 'button', 'aria-label': grade ? 'Grade ' + shown : 'Grade', 'data-fd-control': 'guide-grade'},
    });
    anchor.createSpan({cls: 'lh-chip-label', text: shown || 'Grade'});
    setIcon(anchor.createSpan({cls: 'lh-chip-caret', attr: {'aria-hidden': 'true'}}), 'chevron-down');
    const items: GuideMenuItem[] = GRADES.map(value => ({
        label: displayGrade(value), identity: 'grade-' + value, checked: value === grade,
        run: () => {
            if (value !== grade) ctx.save({grade: value}, example.title + ' → ' + displayGrade(value));
        },
    }));
    if (grade) items.push({
        label: 'Clear grade', identity: 'grade-clear', separatorBefore: true,
        run: () => ctx.save({grade: undefined}, example.title + ' · grade cleared'),
    });
    attachMenu(anchor, ctx, 'Grade', items);
}

export function mountGuideMore(parent: HTMLElement, ctx: GuideContext): void {
    const {example, signal} = ctx;
    const items: GuideMenuItem[] = [];
    if (example.medium === 'game' && example.status === 'In progress') {
        items.push({label: 'Finish playthrough…', icon: 'check-circle', identity: 'guide-finish', run: () => ctx.go('finish')});
    }
    if (!example.manual) {
        items.push({label: 'Change poster…', icon: 'image', identity: 'guide-poster', run: () => ctx.go('poster')});
        if (example.id === 'game') items.push({label: 'Choose screenshots…', icon: 'images', identity: 'guide-screenshots', run: () => ctx.go('screenshots')});
    }
    if (!items.length || signal.aborted) return;
    const anchor = parent.createEl('button', {
        cls: 'library-header-more',
        attr: {type: 'button', 'aria-label': 'More actions for ' + example.title, 'data-fd-control': 'guide-more'},
    });
    setIcon(anchor, 'more-horizontal');
    anchor.createSpan({cls: 'library-visually-hidden', text: 'More'});
    attachMenu(anchor, ctx, 'More actions', items);
}
