import type {ClientRequest, IncomingMessage, RequestOptions} from 'node:http';

export interface LocalHttpResponse {
    status: number;
    statusText: string;
    ok: boolean;
    headers: Headers;
    url: string;
    readonly bodyUsed: boolean;
    body?: {cancel(): Promise<void>} | null;
    arrayBuffer(): Promise<ArrayBuffer>;
    text(): Promise<string>;
    json(): Promise<unknown>;
}

export function isLocalHttpUrl(input: string | URL): boolean;
export function openHttpRequest(
    input: string | URL,
    options?: RequestOptions,
    callback?: (res: IncomingMessage) => void,
): ClientRequest;
export function localHttpFetch(input: string | URL, init?: RequestInit): Promise<LocalHttpResponse | Response>;
