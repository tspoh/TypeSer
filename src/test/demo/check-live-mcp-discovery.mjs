// Check the public OAuth handshake of a running task template with the MCP client SDK.
import assert from 'node:assert/strict';
import {Client, StreamableHTTPClientTransport, discoverAuthorizationServerMetadata,
    discoverOAuthProtectedResourceMetadata, extractWWWAuthenticateParams} from '@modelcontextprotocol/client';

async function main() {
    assert.equal(process.argv.length, 4, 'Pass the integration site origin and authentication origin');
    const [site, auth] = process.argv.slice(2).map(argument => {
        const url = new URL(argument);
        assert.ok(['http:', 'https:'].includes(url.protocol) && url.href === url.origin + '/', 'Expected an HTTP origin');
        return url.origin;
    });
    const endpoint = new URL('/api/runtime-mcp/open-ai', site);
    const metadataUrl = new URL('/.well-known/oauth-protected-resource' + endpoint.pathname, site);
    const client = new Client({name: 'typeser-discovery-check', version: '0.1.0'});
    let challenge;
    const request = (url, init = {}) => {
        const timeout = AbortSignal.timeout(10000);
        return fetch(url, {...init, redirect: 'error', signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout});
    };
    const transport = new StreamableHTTPClientTransport(endpoint, {fetch: async (url, init) => {
        const response = await request(url, init);
        if (response.status === 401 && init?.method === 'POST') challenge = extractWWWAuthenticateParams(response);
        return response;
    }});
    try {
        await assert.rejects(client.connect(transport), error => {
            if (!challenge) throw error;
            return true;
        }, 'Anonymous initialization must require OAuth');
    } finally {
        await client.close();
    }
    assert.equal(challenge?.error, 'invalid_token', 'Expected the MCP endpoint to return a bearer challenge');
    assert.equal(challenge.scope, 'mcp:call');
    assert.equal(challenge.resourceMetadataUrl?.href, metadataUrl.href);

    const resource = await discoverOAuthProtectedResourceMetadata(endpoint, {resourceMetadataUrl: metadataUrl}, request);
    assert.equal(resource.resource, endpoint.href);
    assert.deepEqual(resource.authorization_servers, [auth], 'The protected resource advertised a different OAuth issuer');
    assert.ok(resource.scopes_supported?.includes('mcp:call'), 'The protected resource must advertise mcp:call');
    const issuer = await discoverAuthorizationServerMetadata(auth, {fetchFn: request});
    assert.equal(issuer?.issuer, auth);
    assert.equal(issuer.authorization_endpoint, new URL('/api/oauth/authorize', auth).href);
    assert.equal(issuer.token_endpoint, new URL('/api/oauth/token', auth).href);
    assert.ok(issuer.grant_types_supported?.includes('authorization_code'), 'The issuer must support authorization code');
    assert.ok(issuer.code_challenge_methods_supported?.includes('S256'), 'The issuer must support PKCE S256');
    console.log('PASS: the integration site returned a bearer challenge and the configured issuer advertised authorization code with PKCE S256.');
}

try {
    await main();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
