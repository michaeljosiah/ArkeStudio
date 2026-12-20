# Discover and review a pack

**Pilot status** · The public feed is off until maintainers approve a signing authority and the external pilot. The desktop check below runs with throwaway keys, two real example packs and a simulated GitHub host. It contacts no publisher.

## In Studio

1. Open **Settings → Extensions → Browse cached catalogue**. Browsing reads the last signed list on disk. If the pilot is unavailable, [install from file](settings.md) instead.
2. Choose **Refresh catalogue** to ask GitHub for the public list. That request has no world details, credentials or list of installed packs. GitHub sees a normal request from your network. Check the issue and expiry dates. Offline results may predate a withdrawal.
3. Compare the publisher, version, contribution types, changes and licence. **Verified publisher** means a reviewer checked control of the named GitHub account at submission. **Reviewed** applies to the exact archive. Neither gives the pack permission to use your work.
4. Choose **Download and review** to fetch that release. Studio checks size, SHA-256, manifest identity and contribution types. Read the native confirmation. A new pack starts enabled in this profile. An update keeps your enable setting. Cancel to discard the download.
5. For a failed download, check the clock and connection, then refresh. You can still use your installed packs or a trusted local file. If an update misbehaves, disable it or [roll back](settings.md) to a known good version. Avoid a withdrawn build, including any local copy.

An expired list is for browsing only. A withdrawal blocks catalogue installation after refresh. It never erases local work, deletes your installed copy or stops an in-flight job. If a release is withdrawn, disable it, disconnect credentials where applicable and check the publisher's advisory.

## Submit a GitHub release

Build and test using the [workshop](workshop.md). Use a stable publisher namespace. Publish source under a tag in a repository controlled by that GitHub account. Attach the exact SDK-built `.arke-extension` to the tagged release. Use immutable releases, retain the source and never replace bytes under an existing version. Use a fresh version and tag for corrections.

Use the [submission form and reviewer workflow](publishing.md). Supply the tag, asset URL, byte count, SHA-256, licence, support route, change summary, host and API, all contributions, access and any cost, plus an example and clean-profile test evidence. Never submit credentials, private worlds or working keys.

## Signed format 1

[The schema](../../packages/contracts/src/extension-directory.ts) is authoritative. The envelope contains `payload` (one compact JSON string in schema field order) and `signature` (base64 Ed25519 signature of its UTF-8 bytes). The [offline signer](../../scripts/extension-catalogue.mts) parses and serializes the payload. The entire file must fit in 512 KiB.

| Field | Meaning |
| --- | --- |
| `format`, `sequence` | Format 1 and a strictly increasing positive integer. Repeating the identical payload is safe. |
| `issued`, `expires` | UTC timestamps. Lifetime at most 30 days. Renew before expiry, even if no pack changed. |
| `releases` | Up to 256 records including retained history, one approved version per package. |
| `id`, `name`, `version`, `apiVersion`, `permissions` | Manifest identity. API 1 requires an empty permissions array. |
| `host`, `categories` | `windows-x64` for the current desktop, or `other`. List all nonempty contribution keys. |
| `publisher`, `publisherId`, `repository` | GitHub owner login, stable numeric account ID and repository name. One owner per namespace. |
| `asset`, `bytes`, `sha256` | HTTPS GitHub release URL under this owner and repository, exact size up to 3 MiB and lowercase hex digest. One redirect to the GitHub release CDN is allowed. |
| `review`, `license`, `changes` | `approved`, `superseded`, `delisted` or `withdrawn`, redistribution licence and user-facing release notes. |

The `sourceCommit` field pins the reviewed source by Git commit. `testedStudio` records the verified Studio version and `access` explains what the publisher says the pack will use.

## Release checklist

- [ ] Reviewers verify GitHub account and repository control, source tag, redistribution rights and support route. Rebuild or inspect the SDK archive and compare its inventory and digest to the published asset.
- [ ] Test on a clean supported host. Check compatibility, accessibility, offline use, disable, rollback, missing packs and the absence of undeclared access. For code, inspect source and containment. For network or paid work, inspect destinations, credentials, price disclosure, cancellation and recovery. Record named reviewers, exact digest, evidence and reasons.
- [ ] The release maintainer compares the draft with the last signed list and approvals. Keep historical records and mark an old release superseded. Never change its asset, bytes, digest or publisher. Increment the sequence. Confirm authority and dates independently.
- [ ] Export [verified approval results](publishing.md#triage-and-review) for the approved releases. Sign offline using `node --import tsx scripts/extension-catalogue.mts draft.json approvals.json /secure/private.pem index.json` with a protected Ed25519 key outside the repository. The command creates a new file. It cannot publish. Keep the private key out of CI, logs and Studio.
- [ ] Verify in staging. Publish only the reviewed envelope as `catalogue/index.json` on the main branch of `michaeljosiah/ArkeStudio`. Check the public file, expiry, offline refresh failure and an actual download before announcing availability.

## Check a proposed list

From a trusted checkout of main with dependencies installed, run these commands.
Keep the candidate in a separate folder so it cannot supply its own keys or code.

```sh
node apps/desktop/scripts/catalogue-pins.mjs
node --import tsx scripts/check-extension-catalogue.mts --owners ../proposal/owners.json
node --import tsx scripts/check-extension-catalogue.mts --candidate ../proposal/index.json
node --import tsx scripts/check-extension-catalogue.mts --live
```

Use the second command only for a roster change. Review keys and publisher changes
separately and merge them before submitting a signed list. The **Extension catalogue**
workflow reads proposed files as data. The first list needs a trusted key. Later lists
must keep release history and advance the sequence for any payload change.
An unchanged list can be checked again. Before the first publication, `--live` skips
the network check. Afterwards it compares the public file byte for byte with main.

For each approved pack the checker verifies repository ownership, Issues, the
immutable release tag and source commit, then reads the archive and manifest.
Shared metadata is fetched once per run. Local checks default to anonymous requests.
The workflow uses its read-only token only for GitHub API metadata to avoid exhausting
the anonymous quota. Index and archive requests always remain anonymous.
The checker never launches the pack. Historical releases
can stay listed even when their assets are gone. A pass cannot grant approval.

- **Network failure or rate limit** — check GitHub availability and retry later.
  For a missing asset, verify its direct URL while signed out.
- **Wrong owner, tag, access or digest** — stop publication. Compare the named
  version with its review record. Send changed bytes through review as a new version.
  Refer licence and support concerns to the [reviewers](publishing.md#triage-and-review).
- **Expired or invalid signature** — check UTC, sequence and the bundled key.
  Follow [recovery](#trust-rotation-and-incident-recovery) if compromise is possible.

## Preview the web gallery

The gallery is in staging. Use **Settings → Extensions** to review a local file
until the public list is available. The preview command checks a signed candidate
and its published assets before it creates any pages.

```sh
node --import tsx scripts/check-extension-catalogue.mts --candidate ../proposal/index.json --gallery ../preview
```

Use a new folder each time. Open `../preview/index.html` in a browser. Check search,
the contribution filter, keyboard focus and each pack at narrow and wide widths.
Check the ID, publisher, version and SHA-256 against Studio. A direct file still
needs local review. Refresh in Studio for the latest withdrawals.

For an official pack, put a short example in `catalogue/gallery/pack-PUBLISHER.PACK.txt`.
Replace `PUBLISHER.PACK` with the exact ID. Use the same stem with `.png` and
`.alt.txt` for a reviewed screenshot and a sentence describing what it shows.
Aim for 1200 pixels wide and less than 500 KB. Remove private data and metadata.
Missing images or descriptions leave a text page. Never embed publisher HTML.

On main, catalogue publication and successful live checks produce an
`extension-gallery` artifact when a signed list exists. The workflow has no
deployment permission. After launch approval, check the artifact against the
live sequence and expiry. Replace the entire static site on the approved HTTPS
host and revalidate cached HTML on each visit. Verify signed-out pages before
linking them. If hosting is unavailable, use Studio directly.

After a withdrawal, rebuild promptly, clear the host cache and open the old
`pack-PUBLISHER.PACK.html` bookmark. Its history must show the advisory without
the withdrawn download. Open pages cannot see a new withdrawal until refreshed.
Downloads disappear on expiry. If the live check fails, pause publication and
investigate before replacing the site.

## Renew and monitor

1. Record a primary and backup operator, the latest successful run and the next
   renewal date in the release record. The workflow runs daily at 07:17 UTC.
   Use **Actions → Extension catalogue → Run workflow** on main for a manual check.
   The backup checks the run history weekly and runs `--live` if a check was missed.
2. After the first successful public check, set the repository variable
   `CATALOGUE_ALERTS` to `enabled`. A separate scheduled job opens one tracking
   issue on failure and closes it after recovery. Only that job can write issues.
   Check the linked run for the affected version. Licence and safety concerns still
   need a human decision even when the automated check recovers.
3. For a 30-day list, renew by day 21. With seven days left the live check fails
   with `renew`. With two days left it reports `escalate`. Bring in the backup
   immediately. Expired cached lists remain readable. Use local files until recovery.
4. Even when no pack changed, reconfirm approvals and ownership. Keep every row
   and withdrawal, advance the sequence and set fresh UTC dates. Follow the
   [release checklist](#release-checklist) to sign offline, check the candidate
   and publish it. Run `--live`, refresh from the previous desktop cache and record
   the new sequence, expiry and next renewal. Automation never signs or publishes.

## Before activating the feed

The release custodian and backup need separate access to the recovery instructions.
Record the responsible people, who can authorise activation and the date of the last
recovery drill in the launch issue. Keep backup locations and access instructions private.
Use a dedicated offline Ed25519 key. The Windows installer certificate serves a different purpose.

1. On the offline machine, export the **public** key in DER SubjectPublicKeyInfo format.
   For a public PEM file, run `openssl pkey -pubin -in catalogue-public.pem -outform DER -out catalogue-public.der`.
   Run `openssl dgst -sha256 catalogue-public.der` and `openssl base64 -A -in catalogue-public.der`.
2. Put the base64 public value and the first authorised sequence in a reviewed change to
   `catalogue/keys.json`. Run `node apps/desktop/scripts/catalogue-pins.mjs` from the repository root.
   Two maintainers independently compare the printed SHA-256 with the offline fingerprint
   using a separate channel. Record only the public fingerprint, sequence and confirmations.
3. The desktop build runs the same check. It rejects malformed or repeated keys and
   non-increasing activation sequences. An empty list keeps local file installs available
   and disables the feed. Passing this check alone does not establish who controls a key.
4. Verify the packaged build and the signed list before announcement. A desktop without
   the new key needs an update. Users can still install a trusted local file.

Rehearse a lost key with disposable keys and a temporary profile. Have the backup custodian
verify the recovered public fingerprint and a test signature. If custody is uncertain,
follow compromise recovery below. Never send a private key to a developer or a CI job.

## Trust, rotation and incident recovery

The release team controls the offline key. Two maintainers compare its public fingerprint out of band. Ship [public pins](../../catalogue/keys.json) in a desktop update, ordered by increasing activation sequence. Each row looks like `{"from":1,"spki":"<base64 DER SubjectPublicKeyInfo>"}`. An empty list disables this feed. Never load keys from a world, downloaded list or publisher. Test keys stay in memory.

For planned rotation, ship both pins before the switch. If the new key starts at sequence 3, the old one can only validate sequences 1 and 2. Sign 3 with the new key. Older hosts without the new pin must upgrade. Keep the old public pin during migration so previous caches can still be checked.

The signed cache in `extensions/directory.json` is the local high-water mark. A clean profile relies on the first pin's minimum sequence and expiry. Keep a protected copy of the last published index. After compromise, pause distribution, announce the affected digests and ship a new trusted desktop build with a new key and a minimum sequence above the last trusted release. If the old cache fails verification, close Studio, preserve that file for investigation and move just that file out of the profile **after upgrading**. Refresh and compare the new sequence and digest with the recovery announcement. Never reset the cache to accept an older feed.

For a bad release, publish a higher sequence marking it withdrawn. Keep the record permanently. Correct it with a separately reviewed new version. To undo an erroneous update, publish another higher sequence with the last safe, non-withdrawn build approved. Contact affected users through release notes and the support advisory. Offline users need that advisory separately.

## Reproduce the pilot

Run `node --import tsx --test apps/desktop/test/extension-directory.test.ts`. It compares local and catalogue installs, switches signing keys at sequence 3, restarts with the replacement key, rejects replay and expiry, and withdraws an update during approval. The previous installation must survive. The [Windows check](../development/testing.md) uses `--packaged --catalogue` with the Fantasy toolkit and Continuity inspector. A contributor-approved external submission remains a launch requirement.
