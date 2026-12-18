# Extension preview checks

Tested 18 December 2026. Use **Studio 0.5.184, revision `1cf40df9d`** on Windows x64 with Electron 43.2.0, the extension SDK 0.1.0 and API 1. This is a local preview. Use the revision and hashes to distinguish it from the [earlier build](qualification-0.5.184.md).

## What passed

The [external consumer](../../packages/extension-sdk/test/packed.test.mjs) installed the SDK tarball outside the repository, built and inspected each example and installed each archive through the profile store. It checked TypeScript usage, refused an incompatible major, tested the mock writing handshake, accepted a starter and opened the copied world on a second profile. The accepted sheets remained linked with the pack absent.

The earlier [Windows](https://github.com/michaeljosiah/ArkeStudio/actions/runs/50252434150/job/154990816168) and [Linux](https://github.com/michaeljosiah/ArkeStudio/actions/runs/50252434150/job/154990816227) consumer jobs ran at `db4e7855c`. All 13 archive hashes matched the local preview. The SDK tarballs differed, so verify the one supplied with your kit.

| SDK build | Node | Tarball SHA-256 |
| --- | --- | --- |
| Windows x64 preview | 24.11.1 | `de83b6ed641af14b5522624bfc0bf557cb3b574ba12acf961494340e379f1071` |
| Windows CI | 22.24.0 | `8b61188b53546a3360c3c5cd8830ba3da512055963ccebf933ebed22aebdf08f` |
| Linux CI | 22.23.5 | `5c8cb556e5955704448faad108680427007fc28876b6a6cf627c597e03bea3ec` |

## Sample gallery

The workshop uses the `writer` namespace. The example sources in the guides can use other IDs. To reproduce the kit, follow [Export the samples](qualification.md#automated-checks). A separate copy of the workshop passed `npm ci --offline --ignore-scripts` with a populated npm cache, all three workshop tests and an exact rebuild of Fantasy, River and Summer. The CLI inspected every exported archive.

| Example | Archive | SHA-256 |
| --- | --- | --- |
| [Magic consistency skill](skills.md) | `fantasy.arke-extension` | `1fced4d590ecd038211b228a8b1984efc7dd99b92d3417c74876661f1e76f437` |
| [River starter](starters.md) | `river.arke-extension` | `75d4d55804f8b6bd0017104b1aa59dda50abe902ba6f5e4976fa5219d69d622d` |
| [Fireflies preset](effects.md) | `summer.arke-extension` | `e48b0625c826219c0ee6c6903c83c873d7507240b4d4d05faa7cfaccfe013290` |
| [Ink model](models.md) | `ink.arke-extension` | `f8daa0f845bcec6c80f15442be2be7c699f04f2aa0b47e80ada519afede4dbc6` |
| [Pencil recipe](recipes.md) | `pencil.arke-extension` | `38f3044d08fc6a7a2d67c27fea73c2b5f211c0808276662a9473a46d58043028` |
| [Image service](image-jobs.md) | `sunrise.arke-extension` | `6331b90d39db4dff166c5a59a020f053b237e8ad282cd49977abe66d0f9e9b8a` |
| [Selection report](report-runtime.md) | `repeat.arke-extension` | `51c2ed6b730c4b02de743d4aff119ed800e7daf696240aab52923edb64f3a91c` |
| [File transfers](transfers.md) | `files.arke-extension` | `5c8d7d9cdb61b3b99f1e6b8313bd459a0135feb8b71abd6cea9b2a46594d251c` |
| [Continuity tool](../agents/README.md#add-a-continuity-check) | `rules.arke-extension` | `f0b08c4b4226ffa4fd1e57a8bb642b93302ce51724e12637ced14efcd97b6772` |
| [Chapter inspector](panels.md) | `inspector.arke-extension` | `9f1a61a1eb67fe0b2ca37ae1daa340d397914ec9ee3d697a5b6b5fd81f3d4ac9` |
| [Custom sheets](sheets.md) | `myths.arke-extension` | `cb8715177c4437247a8e7b92b6f5a890b19fbefb0758e554127bf0f496e38710` |
| [Listening workflow](workflows.md) | `audio.arke-extension` | `d33dbbc14a6bae6a1ff5c4dabc94a25f9cbf9e50c0623ad4668e2a395df7eee3` |
| [Writing reviewer](writing.md) | `proof.arke-extension` | `73e2cbe7df1d48991556fc19d15e9a32759b41cc6f4facc078cf712f5852628c` |

## Windows desktop

Use the [packaged checks](../development/testing.md#packaged-extension-checks). The smoke host loads the shipped client and ASAR preload on a sandboxed file page with an authenticated coordinator. It supplies picker choices, confirmation answers and synthetic clipboard contents. Each run has a fresh temporary profile.

All 13 modes passed against this unpacked Windows delivery.

| Mode | Observed result |
| --- | --- |
| Default | Cancelled, installed, refused extra access, updated, rolled back, toggled, removed and reinstalled a pack. |
| `--starter` | Staged one proposal with zero live sheets before acceptance. |
| `--model`, `--service` | Discovered a synthetic model, connected and reconnected a loopback mock with zero submissions. |
| `--report`, `--report-save` | Ran the isolated selection check by keyboard and approved a single refresh after saving a chapter. |
| `--formats` | Imported a draft, exported saved text and previewed a quieter WAV before saving. |
| `--tools` | Paired two clients, checked discovery, refusal, approval, a scoped MCP call and revocation. |
| `--panel`, `--sheets` | Checked pinning, theme, narrow layout and focus return. A custom sheet reached review. |
| `--workflow`, `--writer` | Cancelled before requesting narration and received two streamed fragments from the paired mock reviewer. |
| `--catalogue` | Verified a signed staging list, filtered two listings to skills and installed the reviewed archive. |

The local installer was built from that unpacked application with publication off. The bundled component licence check passed. The installer SHA-512 matched the local update metadata. Windows reported the file as unsigned.

| File | SHA-256 |
| --- | --- |
| ArkeStudio-Setup-0.5.184-x64.exe | `57696161813d38201713b45fc240ede444b831abe912348afa12798443f13c36` |
| app.asar | `09e2b39ec2fa8710a8800cafa6101a98075a95f5279c0e13aa9f42cf82411018` |

## Boundaries of this preview

- The Windows installer was built but was not run. Real picker and confirmation interaction still need [independent walkthroughs](qualification.md#two-independent-walkthroughs).
- The [earlier dedicated SDXL run](qualification-0.5.184.md) is the live local image evidence. No paid generation, real provider credentials, public SDK upload or Linux desktop build was part of this check.
- The [catalogue](catalogue.md) uses example releases, simulated GitHub responses and temporary keys. The [support exercise](publishing.md#launch-checks) uses staging identities. A real contributor submission and production trust configuration are outstanding.
