# Extension qualification for Studio 0.5.184

Tested 18 December 2026 with SDK 0.1.0 and extension API 1. This is a development
candidate. Use the revision and hashes to distinguish it from other builds with the
same version. The Windows package used application sources through `38007b6f1`.
The [external consumer](https://github.com/michaeljosiah/ArkeStudio/pull/3753)
ran at `c6737074f`. The additional recipe check is in this report's revision.

## Results

| Check | Result | Observed |
| --- | --- | --- |
| External consumer, Windows x64, Node 24.11.1 | Pass twice | The SDK installed outside Studio. Both runs gave identical SDK and archive hashes below. |
| [Windows CI](https://github.com/michaeljosiah/ArkeStudio/actions/runs/50233103993/job/154927592788), Node v22.24.0 | Pass | The SDK tarball and all six archives matched Windows Node 24. |
| [Ubuntu CI](https://github.com/michaeljosiah/ArkeStudio/actions/runs/50233103993/job/154927592622), Node v22.24.0 | Pass | All six archives matched Windows. The SDK tarball had a distinct digest. |
| Windows x64, Electron 43.2.0, packaged file page | Pass | Cancel, install Fantasy 1.0.0, refuse added access, update to 2.0.0, roll back, disable, enable, remove and reinstall. |
| Starter and portability | Pass | Packaged Settings staged one proposal with no live sheets. The consumer accepted both sheets and opened the copy with their link intact in a second profile before reinstall. API 99 was refused. |
| Effects | Pass in host tests | Edited firefly frames survived removal. Timeline playback in the packaged app was skipped. |
| Image model and service | Pass | Settings showed the synthetic model without a key. The loopback service connected, forgot access and reconnected with zero submissions. |
| Local image recipe | Pass | Installed Sketchbook and found Pencil study in packaged Settings. The same host queued one image on a dedicated local engine. |
| Failure recovery, Windows, Node 24.11.1 | Pass, 32 tests | Abrupt exit before and after publication, disk failure, stale reads, safe mode, lost provider acknowledgement, restart, cancellation and world recovery. The simulated job settled once. |
| Human walkthroughs and OS installation | Skipped | The two [independent trials](qualification.md#two-independent-walkthroughs) and real installer, picker and dialog checks remain open. |

The smoke host loaded the shipped client and ASAR preload in a sandboxed Electron
window. It used an authenticated coordinator in a disposable profile and supplied
file choices, dialog answers and a synthetic clipboard token. No paid provider
requests were made. No Linux desktop, public SDK release or signed distribution
was tested.

## Reproduce

Use the [consumer and benchmark](qualification.md#automated-checks), then the
[Windows checks and failure steps](../development/testing.md#packaged-extension-checks).
For the recovery cases run this from `packages/coordinator` with live generation off.

```sh
node --import tsx --test test/extensions/*.test.ts test/world/extension-data.test.ts
```

On an Intel Core i9-10850K running Windows x64 and Node 24.11.1, median host start
over seven measured runs was 7.0 ms without the registry, 6.9 ms empty and 124.1 ms
with 100 packs. Manual refresh took 0.3 ms empty and 113.8 ms with 100. These are
local observations excluding Electron and installation. The small difference between
the first two runs is within normal variation.

The first recipe attempt was stopped during unrelated weight verification. Queue
and history were empty. Expose only the checkpoint folder to the test host.
The completed run used ComfyUI 0.38.0, SDXL Base 1.0 and an RTX 3080.
Seed `1364210135` produced a 1024 × 1024 PNG of 1,858,964 bytes. Future runs pick
a fresh seed. Check dimensions and job count rather than expecting identical pixels.

## SHA-256 inventory

The consumer produced identical extension archives on both platforms. The SDK
is built separately with npm and includes the generated types, CLI and fixtures.
The cause of the tarball difference has not been isolated. Compare the exact
artifact to its own digest before distribution. These are local and CI builds.

| Artifact | SHA-256 |
| --- | --- |
| Local installer | `eb30cb3401ebff18d6d0c3746af215d76195561688378cb560a0e5a8c63c8802` |
| app.asar | `b07ec249fedc732a993b6a255fe29454d267b2bcd2b135cabd654cbd37d6516d` |
| SDXL checkpoint | `31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b` |
| Recipe template | `f9deb36ab89eb2648bac49e3478a20e8a9c0c00ba7f3f50a589986dc599b8958` |
| Landed image | `e9cadcb2a2c5a72c2b4e0d2dbbdf19b50c97467c96f5c4267b2830b8e758bdac` |
| SDK tarball, Ubuntu | `01b3ed9123a28bdd1693e1d7537fd30939b81d57b8e80c9b6e4698885dcd44ff` |
| SDK tarball, Windows | `21f168da40b875a9de8ed450db3406cf97f826f33e1a226ee3dceb9e55dab23c` |
| fantasy.arke-extension | `1fced4d590ecd038211b228a8b1984efc7dd99b92d3417c74876661f1e76f437` |
| river.arke-extension | `75d4d55804f8b6bd0017104b1aa59dda50abe902ba6f5e4976fa5219d69d622d` |
| summer.arke-extension | `e48b0625c826219c0ee6c6903c83c873d7507240b4d4d05faa7cfaccfe013290` |
| ink.arke-extension | `f8daa0f845bcec6c80f15442be2be7c699f04f2aa0b47e80ada519afede4dbc6` |
| pencil.arke-extension | `38f3044d08fc6a7a2d67c27fea73c2b5f211c0808276662a9473a46d58043028` |
| sunrise.arke-extension | `6331b90d39db4dff166c5a59a020f053b237e8ad282cd49977abe66d0f9e9b8a` |
