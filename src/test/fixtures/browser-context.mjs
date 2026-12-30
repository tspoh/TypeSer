import assert from 'node:assert/strict';
import vm from 'node:vm';

export function createFixtureBrowserContext() {
    const document = {nodeType: 9, addEventListener() {}, removeEventListener() {}};
    function element(tag = 'div') {
        const name = tag.toUpperCase();
        return {
            nodeType: 1, tagName: name, nodeName: name, ownerDocument: document, style: {},
            setAttribute() {}, removeAttribute() {}, addEventListener() {}, removeEventListener() {},
            appendChild() {}, removeChild() {}, replaceChildren() {},
            classList: {add() {}, remove() {}, contains() {return false;}, toggle() {}},
        };
    }
    const rootElement = element();
    document.body = element('body');
    document.documentElement = element('html');
    document.createElement = element;
    document.getElementById = id => {
        assert.equal(id, 'root');
        return rootElement;
    };
    const window = {
        document, location: new URL('http://fixture.invalid/'), navigator: {userAgent: 'source-only'},
        addEventListener() {}, removeEventListener() {}, open() {}, close() {},
        fetch() {throw new Error('Network forbidden in source-only check');},
        getComputedStyle() {return {};},
        matchMedia() {return {matches: false, addEventListener() {}, removeEventListener() {}};},
    };
    document.defaultView = window;
    const storage = {getItem() {return null;}, setItem() {}, removeItem() {}};
    return vm.createContext({
        window, self: window, document, navigator: window.navigator, sessionStorage: storage, localStorage: storage,
        console, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Blob, FormData, Response, Headers,
        performance, Event, EventTarget, structuredClone, crypto: globalThis.crypto, setTimeout, clearTimeout, queueMicrotask,
        fetch: (...args) => window.fetch(...args),
    });
}
