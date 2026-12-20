# Submit a free extension

The catalogue is in staging. We are testing the process with example packs. Public submissions and downloads depend on the [launch checks](#launch-checks). You can [share a local pack](workshop.md) today.

## Prepare your release

1. Choose a lowercase `publisher.package` ID. Use an organisation you control to keep the namespace stable as maintainers change. The names `arke`, `arke-studio` and `core` are reserved. Example namespaces in this guide are fixtures.
2. Build with the [SDK](../../packages/extension-sdk/README.md). Test in a clean desktop profile. Try install, use, disable, offline reinstall and rollback. Keep a public example and a test report without private data.
3. Publish the source under a tag and attach the exact tested archive as an immutable GitHub release. Enable GitHub Issues on that repository for user support. Name the licence for code, content and bundled assets. Explain any separate terms or attribution in the source.
4. Record the commit, digest, tested Studio version, access and costs. Packs in this pilot are free. Disclose paid services even if they are optional. Each update uses a new version and a fresh review.
5. Use [Submit a free extension](https://github.com/michaeljosiah/ArkeStudio/issues/new?template=extension-submission.yml) from an authorised account. Track the issue for review notes. Submit revised JSON in the same thread so reviewers can compare it.

Example for a **staging identity**. Replace the sample URLs, IDs, hashes and evidence with your own.

```json
{
  "id": "example.mythology",
  "version": "1.0.0",
  "asset": "https://github.com/pilot/examples/releases/download/v1.0.0/example.mythology.arke-extension",
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "sourceCommit": "0123456789abcdef0123456789abcdef01234567",
  "license": "AGPL-3.0-only",
  "free": true,
  "host": "windows-x64",
  "apiVersion": 1,
  "permissions": [],
  "access": "Adds world sheets after preview and approval. Uses no network.",
  "changes": "Adds Deity and Magic System sheets.",
  "example": "Create Luna with the Tides domain.",
  "testedStudio": "0.5.184",
  "evidence": "https://github.com/pilot/examples/issues/12"
}
```

## Review and updates

The proposed pilot targets are acknowledgement within two business days and an initial decision within seven. If review takes longer, the maintainer posts a new estimate on the issue. These are operating targets for the pilot.

| Status | What happens next |
| --- | --- |
| Submitted | The maintainer checks identity and runs intake on the exact asset. |
| Awaiting review | The maintainer checks the evidence and requests a separate technical review. |
| Changes | Respond with corrected details and evidence. For changed bytes, use a new version. |
| Rejected | The reviewer records why. Request reconsideration with new evidence. |
| Approved | A release maintainer independently verifies the decision before signing. |
| Listed | Users can discover the release on the next explicit refresh. |
| Superseded | An update replaced the entry. Keep historical support guidance available. |
| Delisted | Discovery and installation stop while ownership, licensing or support is resolved. |
| Withdrawn | The exact version is permanently blocked in newer catalogues. Issue a correction under a new version. |

## Find help or report a problem

GitHub asks you to sign in to submit a report or a pack for review. Downloading
the walkthrough kit and installing a local file require no account.

In **Settings → Extensions**, browse the signed list. Filter by name, publisher, host or contribution. Clear **Compatible only** to inspect unavailable releases. The listing shows the tested Studio version, API, source, publisher, requested access, change summary and digest. Open **Publisher support** for help or [report a listing](https://github.com/michaeljosiah/ArkeStudio/issues/new?template=extension-report.yml) to Studio maintainers. Follow [private reporting](../../CONTRIBUTING.md#reporting-a-security-issue) for security concerns.

Publishers maintain the support route, acknowledge reports, post known problems and offer a migration path for existing data. Before discontinuing a pack, document how users can keep reading their work, retain a safe copy and move to a supported version. Studio can [show portable records without the pack](portable-worlds.md).

## Maintainer runbook

### Run the catalogue solo

One maintainer handles submissions, support, decisions and offline signing. Use one
GitHub thread per submission. Codex provides a separate automated technical review.
You decide whether to publish. Never give Codex a signing key or recovery material.

1. **Verify ownership.** Check the signed-in GitHub account, stable numeric ID,
   repository control and support route. For organisations, confirm the request
   with an administrator. Change the [owner list](../../catalogue/owners.json) by
   PR, request `@codex review` and check the result against the exact change.
2. **Review the pack.** Run [intake](#triage-and-review) on the final archive.
   Request a separate Codex review in the pack repository. Compare the reviewed
   commit and rebuilt bytes, test the example and record your decision.
3. **Publish.** Recheck the approved versions, [sign offline](catalogue.md#release-checklist)
   and record the next renewal. If a check is unresolved, leave the pack pending.

### Authorise a publisher

The publisher owns the namespace. Only the listed GitHub account IDs can submit.
A staging example is `{"namespace":"example","publisher":"pilot","publisherId":101,"maintainers":[11]}`.

On transfer, pause intake, verify control with the old and new maintainers and
replace authorised IDs. Re-run pending reviews. After account loss, check prior
releases and repository control. Keep disputed entries delisted. A new publisher
needs a new namespace and a migration plan.

### Triage and review

Use the [open submission queue](https://github.com/michaeljosiah/ArkeStudio/issues?q=is%3Aissue%20is%3Aopen%20%22Extension%20submission%22%20in%3Atitle). Work from a trusted checkout. Copy only the JSON form and download the bounded release asset. Never execute scripts from the submission. Get the submitter ID from GitHub. Use the trusted owner list, never a roster attached to a submission.

```sh
node --import tsx scripts/extension-review.mts catalogue/owners.json 11 form.json pack.arke-extension
```

The command parses the SDK archive, checks identity, version, digest, host, declared licence, free distribution and evidence fields, and calculates contribution types. It reports the change summary, review fingerprint and required checks. Post the result or a redacted failure summary on the issue. Field validation cannot verify rights, accounts or the truth of evidence.

Request a separate review on the pack PR. One review can cover several packs in
the same commit if it examines each one. Keep a decision for each archive.

> @codex review the full pack at this commit, including unchanged files. Check
> the manifest, access, possible costs, archive inputs and rollback behaviour.
> Report findings and anything you could not verify.

Open the completed review and verify who posted it, the commit and what it covered.
Resolve findings and review the updated source after changes. A routine PR review of an
unrelated diff cannot cover a pack. Rebuild or inspect the archive, compare its
digest and check the [release rubric](catalogue.md#release-checklist) yourself.
Keep private evidence off public threads.

Write your own `decision.json`. Choose `changes`, `rejected` or `approved`.
Replace the sample fingerprint, source commit and review link below. Link the
actual Codex response. The offline checker validates the URL format and the recorded
commit. It cannot authenticate the comment, judge the findings or verify rights.

```json
{
  "reviewer": "codex",
  "reviewUrl": "https://github.com/pilot/examples/pull/12#issuecomment-75",
  "reviewedCommit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "outcome": "approved",
  "fingerprint": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "checks": ["ownership", "source", "license", "example", "compatibility", "access", "support"],
  "reason": "I checked the review, reproduced the archive and tested the starter offline."
}
```

For `execution` or `network-cost`, include every flagged check in `checks` and
add `riskEvidence` describing your test results. Check isolation for executable
code and destinations, consent, charges and cancellation for external services.
Ask for help or defer approval if you cannot verify a risk.

```sh
node --import tsx scripts/extension-review.mts catalogue/owners.json 11 form.json pack.arke-extension decision.json
```

Only an approval for the current fingerprint and all required checks produces a `release`. Rerun against the final downloaded bytes. The release maintainer exports the verified results into a JSON array called `approvals.json` and copies each approved `release` into the draft. Pass that protected array to the [offline signer](catalogue.md#release-checklist). It compares every approved entry with the review output. The files are operator inputs, never proof of account identity. No intake command has publishing authority.

An independent human review still works. Use the reviewer’s numeric account ID
instead of the Codex fields. For flagged checks, that route still requires
`specialist` with an independent numeric `reviewer` and written `evidence`.

Run signing from a trusted checkout with the latest reviewed `catalogue/owners.json`.
The signer checks this file independently of the approvals export. Bring the reviewed
roster to the offline machine before signing. A removed publisher or changed maintainer
list requires a fresh review for any release you intend to approve. Never copy a roster
from a submission. Keep the approvals export limited to the current approved entries.

### Handle a report

1. Triage by ID, version, digest and catalogue sequence. Reproduce with disposable data. Acknowledge publicly without private details. Move sensitive evidence to private reporting.
2. For a support lapse, delist the entry and contact the verified publisher. For a harmful release, issue a withdrawal immediately. The release maintainer signs a higher sequence, posts an advisory and updates the report and release notes. Users see a warning after refresh even if search filters hide that version.
3. Tell users to disable the affected pack, keep their world and restore only a known safe version. An offline installation receives no push notification. Explain recovery on the publisher tracker too.
4. Review the correction as a new release, verify it against the original report and reopen an affected world. Record the fixed digest, decision and remaining migration limits. Close the report with links.

### Rehearse an incident

Use disposable profiles, test keys and simulated downloads. Keep drill reports
off the public trackers. Record UTC times for intake, decision, signing, refresh
and correction. Acknowledge routine reports within two business days when possible.
Act on suspected harm immediately. You can withdraw a release before investigating
a correction. If you are away, pause new submissions and post the next review date.

1. Install a test version and accept a sheet. Simulate a missing support route.
   Delist the release in the next signed sequence. Refresh with a search that
   would normally hide it. Check the warning and that new installs are blocked.
2. Simulate confirmed harm. Withdraw that version in a higher sequence. Try to
   confirm a download started before the withdrawal. Check that installation stops.
   Rehearse the advice below on a second, offline profile. It receives no automatic
   warning. Verify accepted work survives removal and a known safe rollback.
3. Get a fresh review of the corrected version. Verify the original digest
   stays withdrawn after refresh. Reopen a copy of the affected world with the
   correction, then record the result and any remaining limits.

Use this advisory outline. Replace every bracketed field with verified public facts.
If there is no safe version, tell users to leave the pack disabled.

> **[Pack ID] [version] — [delisted or withdrawn]**
> Catalogue [sequence] · SHA-256 [digest] · [UTC date]
> [Affected action and symptoms.] Disable this version in Settings → Extensions.
> Keep your world. [Offline steps and any access to revoke.]
> [Known safe version and digest, or leave disabled.] [Support link and next update.]

### Launch checks

- [x] Run `node --import tsx --test apps/desktop/test/extension-publishing.test.ts` with staging identities. The exercise requests changes, rechecks ownership, verifies exact approval and rejects a substituted release.
- [x] In a disposable profile, install Mythology 1.0.0, approve Luna and simulate a report of incorrect instructions. Withdraw the listing, remove the reader, reopen the world, confirm Tides remains readable and rename the world. Approve 1.0.1 separately and verify the original record is still readable.
- [ ] Complete an independent creator submission and both usability walkthroughs. Record friction and fixes.
- [ ] Record the maintainer and test offline recovery. Verify the public support route, production pins, immutable releases, renewal schedule and emergency recovery before launch.
