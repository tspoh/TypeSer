# Integrations

The Warehouse demo publishes Model Context Protocol (MCP) tools on its integration site. Open **Demo features → Integrations → Published MCP tools** in the Warehouse workspace and choose **Read published contracts** to inspect the operations installed in this database.

| Operation | Input | Result |
| --- | --- | --- |
| `get_request` | A typed request reference | The visible request, title, status and requester |
| `create_request` | A title of up to 100 characters | The saved request with its assigned identity, status and requester |
| `open_request_widget` | `action` set to `list` or `new` | Opens the Requests list or an unsaved request editor in an MCP Apps host |
| `authorize_request_widget` | The pending embedded request ID | App-only approval for the opening account and site |

In the hosted Warehouse demo, `get_request` stays available to signed-in users who can see the request. A `create_request` call from a signed-in account without `corp` returns an MCP tool error explaining how to run the demo locally. An anonymous call still receives an OAuth challenge. The MCP installation handler defines this policy through `a_mcp_tool_refusal(ctx, tool_name)`. [Demo MCP policy](../solutions.demo/demo_typeser/triggers/mcp_install-on_configuration_pre_policies.sql)

The configuration declares its service, operations and input/output memory types in metadata. Each operation binds to a SQL handler. Reading follows the request visibility policy. Creation uses the controlled object writer and checks the user's edit permission. [Service model](../solutions.demo/demo_typeser/md.tsx) · [Read handler](../solutions.demo/demo_typeser/triggers/get_request-api.sql) · [Write handler](../solutions.demo/demo_typeser/triggers/create_request-api.sql)

## Connect an MCP client

On the integration site's Home, choose **Inspect MCP discovery**. The browser reads the public protected-resource document from that site and displays its resource, authorization server and `mcp:call` scope. This works before registering a client. The SDK check below also verifies the bearer challenge and the issuer's PKCE support.

Publish The Warehouse demo and use the integration site's registered `www` origin. Its resource path is `/api/runtime-mcp/open-ai`. The same origin serves `/.well-known/oauth-protected-resource/api/runtime-mcp/open-ai`. The registered authentication origin serves `/.well-known/oauth-authorization-server`. A remote client needs reachable origins of its own.

An operator must register the client ID, exact redirect URI, resource URI, `www` site and `mcp:call` scope for that configuration. Use the authorization-code flow with PKCE `S256`. The MCP request uses a bearer token. The browser's local sign-in covers the browser application. A live external-client connection is a separate release check. [OAuth storage contract](../src/sql/runtime/0500-auth-oauth-storage.sql) · [MCP adapter](../src/platform/integrations/mcp/mcp.sql)

To check a running template before registering a client, pass its integration and authentication origins to the SDK check.

```powershell
node src/test/demo/check-live-mcp-discovery.mjs http://localhost:15331 http://localhost:15311
```

The check sends an anonymous `initialize` request, follows the HTTP 401 bearer challenge and verifies the advertised resource, issuer, scope and PKCE method. It requires no credentials. To exercise an authenticated client, sign in through its normal OAuth flow and use `tools/list` to see the published operations.

## Open Requests in an MCP Apps host

Publish the integration site's current browser bundle at its registered HTTPS `www` origin. Use a client that supports MCP Apps, embedded UI resources and the `openai/session` binding. Call `open_request_widget` with `{"action":"new"}`. The host loads `ui://tasks/requests.html` and the integration site starts a one-use session for the connected account. Cancel leaves the draft unsaved. Saving requires the same edit permission as a standalone request. Open the list with `{"action":"list"}` to check the saved row. [Resource delivery and session binding](../src/platform/integrations/mcp/mcp.sql)

For a local walkthrough, open **Embedded request forms** in the Warehouse workspace. Choose **New draft**, make an edit and cancel, then open an existing request. The browser walkthrough exercises the native list and editor. The external walkthrough also exercises the MCP host, OAuth and embedded session exchange.

## Optional providers

External login settings belong to each configuration. For example, Google credentials are selected under `auth.google.configurations.<schema>`. Apple and Microsoft also require their provider flags and registered HTTPS origins. The local demo can start with development sign-in alone. [Google login](../src/java/p/root/GoogleOAuthService.java) · [Apple and Microsoft login](../src/java/p/root/ExternalOAuthService.java)

**Map markers and selection** has a regional grid that works offline. To use Google Maps on the same data, enter a browser key restricted to the site's origin, choose **Enable Google Maps** and open the Google map. The form holds the key in memory. [Map session](../src/platform/ui/map/google-maps-session.ts)

**Text commands for a live list** supports approved ordering phrases offline. Enter `Order project names`, submit it, and answer `ascending` or `descending`. The server binds each reply to its question and the current view settings. To exercise the external planner, the operator configures the server's HTTP hook with the `tasks_view_ai` credential, signs in as the local operator and explicitly submits an instruction beginning with `Ask provider:`. The configuration validates the proposed changes against the displayed fields. [View planner](../src/platform/integrations/view-ai/view-ai.sql) · [Demo policy](../solutions.demo/demo_typeser/triggers/feature_text-before_view.sql)

## Local delivery exercises

In **WebSocket delivery**, keep one team-site tab open, send a review notice and compare the queued and received IDs. **Idempotent external delivery** exercises an inbound adapter without a remote tracker. Submit the same key and title twice, then change its title and retry. The adapter records an accepted request and its receipt together, returns the original reference for a duplicate and rejects a different payload under the same key. The source key is scoped to the current application user. [Queue contract](../src/sql/runtime/2500-web-socket.sql) · [Receipt handler](../solutions.demo/demo_typeser/triggers/feature_import-custom_trigger.sql)

In **Registration journal and messages**, submit the zero-hour example and copy the event ID from the refusal. Search for that ID in `.local/journal/<cluster-system-id>/<database-oid>/<schema>/`. The journal entry records the attempted action, while the form displays the correction to the contributor. [File journal](../src/java/p/root/FileJournal.java)

For the bundled Warehouse demo, run this from the checkout in PowerShell and paste the event ID from your form. The matching line contains `Demo.WorkEntry.Refused` and the comment `Zero hours`.

For a packaged runtime, set `event-journal.directory` (environment variable `EVENT_JOURNAL_DIRECTORY`) to the absolute path of an existing, writable directory. In Docker, mount a persistent volume at that path. Each database and schema has its own subdirectory under the mount. Local development defaults to `.local/journal` in the checkout.

```powershell
$eventId = Read-Host 'Event ID'
Get-ChildItem -File '.local/journal/*/*/demo_typeser/events-*.jsonl' |
    Select-String -SimpleMatch $eventId
```
