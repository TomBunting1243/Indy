import {Component, type TFile} from 'obsidian';
import {onTestFinished} from 'vitest';
import {createMockApp, installObsidianDom} from './obsidian-mock';

/** Fill a missing host API for one test, preserving any existing descriptor. */
export function hostMethod(target: object, key: string, value: unknown) {
    const original = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, {value, configurable: true, writable: true});
    onTestFinished(() => {
        if (original) Object.defineProperty(target, key, original);
        else Reflect.deleteProperty(target, key);
    });
}

export function widgetFixture() {
    installObsidianDom();
    const mock = createMockApp();
    const scope = new Component();
    scope.load();
    onTestFinished(() => {
        scope.unload();
        document.body.replaceChildren();
    });
    // The test vault uses a smaller TFile class than the Obsidian declaration.
    const file = (path: string, text = '') => mock.addFile(path, text) as unknown as TFile;
    return {...mock, scope, file};
}
