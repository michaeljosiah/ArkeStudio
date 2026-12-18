# Image Jobs v1

The [Sunrise descriptor](image-service/extension.json) describes one text-to-image service. The [mock server](mock-image-service.mjs) draws a small PNG on your machine. Its rate of $0.015 per image is fictional. No payment service or model is involved.

## Try the server

Run the example with Node 22.12 or later. Keep it running while testing. It listens on port 49184 on IPv4 loopback. Stop it with Ctrl+C. Requests are held in memory until it stops.

```sh
node docs/extensions/mock-image-service.mjs
```

Use a second terminal to check access with the public demo token.

```sh
curl -H "Authorization: Bearer local-sunrise-demo" http://127.0.0.1:49184/v1/capabilities
```

For a lost-reply test, restart the mock with `--drop-first-reply`. The first submission creates the job and closes the connection. A lookup by the original request key returns the job ID. Restarting the mock clears both jobs and lookups, so leave the server running when restarting Studio.

## Connect the demo to Studio

1. Start the mock. In a project with the [SDK](../../packages/extension-sdk/README.md) installed, create a pack.

   ```sh
   npx arke-extension init writer.sunrise --template provider
   npx arke-extension validate writer.sunrise
   npx arke-extension pack writer.sunrise --out sunrise.arke-extension
   npx arke-extension inspect sunrise.arke-extension
   ```

2. On the desktop, install the archive from **Settings → Extensions**. Installation alone makes no request. Verify the listed address is `http://127.0.0.1:49184`.
3. Copy only `local-sunrise-demo`. Select **Connect service**. Read the address in the native confirmation before choosing **Connect**. Studio reads your clipboard once and checks access. It saves a verified token encrypted on this PC. Replace the clipboard contents when you're done.
4. Open an image picker. Choose **Paper sunrise · writer.sunrise**, enter “River at dawn” and review the unverified $0.015 estimate for one image. Generate one candidate. Expect a 256 × 256 sunrise. The demo records a simulated cost in your ledger. Use a test profile for a clean spending history.
5. After restarting Studio, choose **Check access** in Extensions to allow new work. This check generates no image. Use **Replace token** to rotate credentials or **Forget token** to delete the stored token.

## Before using a real service

- Use only a token issued for the exact service shown. A publisher name is self-declared. Verify the service, current price, data use and billing terms with the operator. A request shares the prompt with that destination.
- The extension supplies the description. Studio constructs each request and injects the token. The renderer receives connection status only. Call history records routing and HTTP status without response bodies, prompts or headers. A job still records its own prompt.
- Provider identity combines the protocol, publisher, package, contribution and a digest of the origin. A new origin needs a new connection. A revised archive requires selecting the revised model. Built-in provider keys cannot be selected in a pack.
- Removing the pack hides its models. A job accepted before removal can still finish using the original service. Its history, saved image and ledger entry remain. To delete the credential, wait for pending jobs to finish and **Forget token** before removal. If necessary, reinstall the original archive to reach this control. Revoke access at the service as well.
- When a job is unresolved, check the service's job history and charges before deciding whether to submit again. The mock forgets its jobs at shutdown. A remote operator determines retention.

## Implement the protocol

Use a single HTTPS origin with a DNS name and no path, trailing slash, query, user information or fragment. For development use `http://127.0.0.1:PORT` with an explicit port of 1024 or above. Every operation uses a bearer token for that origin. The host refuses redirects. No API operation accepts a result URL.

Return HTTP 2xx with `application/json` and at most 4096 bytes except for the PNG response. The job ID is 32 lower-case hexadecimal characters. Keep jobs and request keys scoped to the authenticated account.

| Operation | Request | Successful response |
| --- | --- | --- |
| Check availability without billing | `GET /v1/capabilities` | `{"protocol":"image-jobs-v1","image":true,"idempotencyLookup":true}` |
| Generate one image | `POST /v1/jobs` with `{"prompt":"River at dawn"}` and an `Idempotency-Key` header | `{"id":"0123456789abcdef0123456789abcdef"}` |
| Find a submission | `GET /v1/requests/{key}` | The original `{"id":"…"}` |
| Read progress | `GET /v1/jobs/{id}` | `{"state":"running"}`. Other values are `queued`, `succeeded`, `failed` and `cancelled` |
| Fetch a finished job | `GET /v1/jobs/{id}/image` | One non-interlaced 8-bit RGB or RGBA `image/png` up to 16 MiB, subject to Studio's transfer limits |
| Request cancellation | `DELETE /v1/jobs/{id}` | `{"state":"cancelled"}` when cancellation is confirmed |

The host sends a 64-character SHA-256 digest of its durable request key. Save that key and the job atomically before acknowledging a submission. Replaying the same key must return the original job without generating or charging again. If lookup cannot confirm a job, Studio must leave the outcome unresolved. A failed request or missing record cannot establish whether the account was charged.

Limit the service to one image per request. Document the actual per-image price and date in the descriptor. The service cannot change the price through a response. Cancellation can race completion. Check billing with the service before retrying an uncertain submission.

## Run conformance checks

From `packages/providers` run `node --import tsx --test test/image-jobs.test.ts`. The tests start an ephemeral copy of the mock, exercise lookup after a lost reply, and cover cancellation, malformed responses, redirects and redacted call history.

From `packages/coordinator` run `node --import tsx --test test/extensions/providers.test.ts` to check recovery, result validation, removal and settlement. After building Studio run `node --import tsx apps/desktop/scripts/smoke-extensions.mjs --service` from the repository root. It drives the built Settings screen with simulated native approvals and a test token.
