import http from 'node:http';
import https from 'node:https';

// Bypass NODE_USE_ENV_PROXY / HTTP_PROXY / NO_PROXY mismatches for local TypeSer endpoints.
const directLocalAgent = new http.Agent({keepAlive: false, proxyEnv: {}});
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

export function isLocalHttpUrl(input) {
    const url = input instanceof URL ? input : new URL(String(input));
    return url.protocol === 'http:' && !url.username && !url.password
        && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
}

function normalizeHeaders(headers, target) {
    const normalized = new Headers(headers);
    const result = {};
    for (const [name, value] of normalized.entries()) result[name] = value;
    if (!normalized.has('host')) result.host = target.host;
    return result;
}

export function openHttpRequest(input, options = {}, callback) {
    const target = input instanceof URL ? input : new URL(String(input));
    if (isLocalHttpUrl(target)) {
        const headers = normalizeHeaders(options.headers, target);
        return http.request({
            protocol: 'http:',
            host: '127.0.0.1',
            port: target.port ? Number(target.port) : 80,
            path: target.pathname + target.search,
            family: 4,
            agent: directLocalAgent,
            ...options,
            headers,
        }, callback);
    }
    const transport = target.protocol === 'https:' ? https : http;
    return transport.request(target, options, callback);
}

function bodyBuffer(body) {
    if (body === undefined || body === null) return null;
    if (Buffer.isBuffer(body)) return body;
    if (typeof body === 'string') return Buffer.from(body, 'utf8');
    if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    if (body instanceof ArrayBuffer) return Buffer.from(body);
    throw new TypeError('Unsupported local HTTP request body type');
}

function abortReason(signal) {
    return signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

export async function localHttpFetch(input, init = {}) {
    const target = input instanceof URL ? input : new URL(String(input));
    if (!isLocalHttpUrl(target)) return await globalThis.fetch(input, init);
    const {method = 'GET', headers: rawHeaders, body: rawBody, signal, redirect = 'follow'} = init;
    if (signal?.aborted) throw abortReason(signal);
    const payload = bodyBuffer(rawBody);
    const headers = normalizeHeaders(rawHeaders, target);
    if (payload && !Object.hasOwn(headers, 'content-length')) headers['content-length'] = String(payload.length);
    return await new Promise((resolve, reject) => {
        let headersSettled = false;
        let bodyClosed = false;
        let bodyUsed = false;
        let rejectBody = null;
        let streamError = null;
        let streamAborted = false;
        let req;
        let res;
        const cleanupSignal = () => {
            if (signal) signal.removeEventListener('abort', onAbort);
        };
        const closeStream = () => {
            if (bodyClosed) return;
            bodyClosed = true;
            cleanupSignal();
            const currentRes = res;
            const currentReq = req;
            res = null;
            req = null;
            if (currentRes && !currentRes.destroyed) currentRes.destroy();
            if (currentReq && !currentReq.destroyed) currentReq.destroy();
        };
        const failHeaders = error => {
            if (headersSettled) return;
            headersSettled = true;
            closeStream();
            reject(error);
        };
        const onAbort = () => {
            const reason = abortReason(signal);
            if (!headersSettled) {
                failHeaders(reason);
                return;
            }
            const activeReject = rejectBody;
            rejectBody = null;
            closeStream();
            activeReject?.(reason);
        };
        if (signal) signal.addEventListener('abort', onAbort, {once: true});
        req = openHttpRequest(target, {method, headers}, response => {
            res = response;
            const status = response.statusCode ?? 0;
            const statusText = response.statusMessage ?? '';
            if (redirect === 'error' && REDIRECT_STATUSES.has(status)) {
                failHeaders(new TypeError('Redirect is not allowed'));
                return;
            }
            const responseHeaders = new Headers();
            for (let i = 0; i < response.rawHeaders.length; i += 2) {
                responseHeaders.append(response.rawHeaders[i], response.rawHeaders[i + 1]);
            }
            const isNullBody = method.toUpperCase() === 'HEAD' || NULL_BODY_STATUSES.has(status);
            if (isNullBody) {
                const finishNullBody = () => {
                    bodyClosed = true;
                    cleanupSignal();
                    res = null;
                    req = null;
                };
                response.once('end', finishNullBody);
                response.once('close', finishNullBody);
                response.on('error', finishNullBody);
                response.resume();
                headersSettled = true;
                if (signal?.aborted) closeStream();
                resolve({
                    status,
                    statusText,
                    ok: status >= 200 && status < 300,
                    headers: responseHeaders,
                    url: target.href,
                    get bodyUsed() { return false; },
                    body: null,
                    async arrayBuffer() { return new ArrayBuffer(0); },
                    async text() { return ''; },
                    async json() { return JSON.parse(''); },
                });
                return;
            }
            response.on('error', error => {
                streamError = error;
                cleanupSignal();
                const activeReject = rejectBody;
                rejectBody = null;
                activeReject?.(error);
            });
            response.once('aborted', () => {
                streamAborted = true;
                cleanupSignal();
                const activeReject = rejectBody;
                rejectBody = null;
                activeReject?.(signal?.aborted ? abortReason(signal) : new Error('Local HTTP response aborted'));
            });
            response.once('close', () => {
                cleanupSignal();
                res = null;
                req = null;
                if (!bodyClosed && rejectBody) {
                    const activeReject = rejectBody;
                    rejectBody = null;
                    activeReject(streamError ?? (signal?.aborted ? abortReason(signal) : new Error('Local HTTP response closed before completion')));
                }
            });

            const readBody = () => {
                if (bodyUsed) return Promise.reject(new TypeError('Body has already been used'));
                bodyUsed = true;
                return new Promise((resolveBody, rejectBodyPromise) => {
                    if (signal?.aborted) {
                        closeStream();
                        rejectBodyPromise(abortReason(signal));
                        return;
                    }
                    if (bodyClosed) {
                        rejectBodyPromise(new TypeError('Response body has already been cancelled'));
                        return;
                    }
                    if (streamError) {
                        rejectBodyPromise(streamError);
                        return;
                    }
                    if (streamAborted) {
                        rejectBodyPromise(new Error('Local HTTP response aborted'));
                        return;
                    }
                    let chunks = [];
                    const currentRes = res;
                    rejectBody = error => {
                        chunks = null;
                        rejectBody = null;
                        cleanupSignal();
                        res = null;
                        req = null;
                        rejectBodyPromise(error);
                    };
                    currentRes.on('data', chunk => {
                        if (chunks) chunks.push(chunk);
                    });
                    currentRes.once('end', () => {
                        const collected = chunks;
                        chunks = null;
                        bodyClosed = true;
                        rejectBody = null;
                        cleanupSignal();
                        res = null;
                        req = null;
                        resolveBody(Buffer.concat(collected));
                    });
                    currentRes.resume();
                });
            };

            headersSettled = true;
            resolve({
                status,
                statusText,
                ok: status >= 200 && status < 300,
                headers: responseHeaders,
                url: target.href,
                get bodyUsed() { return bodyUsed; },
                body: {
                    async cancel() {
                        bodyUsed = true;
                        const activeReject = rejectBody;
                        rejectBody = null;
                        closeStream();
                        activeReject?.(new TypeError('Response body was cancelled'));
                    },
                },
                async arrayBuffer() {
                    const data = await readBody();
                    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
                },
                async text() {
                    return (await readBody()).toString('utf8');
                },
                async json() {
                    return JSON.parse((await readBody()).toString('utf8'));
                },
            });
        });
        req.on('error', error => {
            if (!headersSettled) failHeaders(error);
            else {
                streamError = error;
                cleanupSignal();
                const activeReject = rejectBody;
                rejectBody = null;
                activeReject?.(error);
            }
        });
        if (payload) req.end(payload);
        else req.end();
    });
}
