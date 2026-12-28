# Developer orientation

Start with the root [AGENTS.md](../../AGENTS.md) and shared [operational rules](../../CLAUDE.md). Then read only the code-map area and capability spec relevant to the change.

| Question | Read |
|---|---|
| How do I describe and test an extension pack? | [Extension guide](../extensions/README.md) · [Build three samples](../extensions/workshop.md) · [Release checks](../extensions/qualification.md) |
| How do installed packages reach a writer? | [Registration and host support](extensions.md) |
| How do I build an extension outside this repository? | [Extension SDK](../../packages/extension-sdk/README.md) |
| How do we review and release a catalogue? | [Publisher handbook](../extensions/publishing.md) · [Launch record](../extensions/qualification.md#public-catalogue-launch-record) |
| Where does this feature live, and what else changes with it? | [Code map and workflow traces](code-map.md) |
| Should the remaining large production screens be split? | [Module boundary decisions](production-module-boundaries.md) |
| How can another Node host use the engine? | [Engine services and host contracts](engine.md) |
| How does a host generate page artwork and narration? | [Story media API](story-media-engine.md) |
| How are retail chapter MP3 files mastered and checked? | [Retail chapter audio](audiobook-retail.md) |
| Where are the portable publication contracts and file services? | [Publication contracts and implementation boundaries](publications.md) |
| How do I run Studio without Electron? | [Standalone Node server](standalone-server.md) |
| How do I open Studio from a phone or another computer? | [Opening Studio from another device](remote-access.md) |
| How do programmatic sheet edits preserve unchanged sections? | [Saving sheet sections](sheet-editing.md) |
| How does chapter review delegate and preserve evidence? | [Chapter review](chapter-review.md) |
| How does a whole-manuscript review retain reading coverage and reports? | [Manuscript review](manuscript-review.md) |
| How are lifetime production spend and candidate counts derived? | [Production spend](production-spend.md) |
| How do I run and validate it? | [Contributor setup](../../CONTRIBUTING.md#getting-set-up), [testing](testing.md) |
| What generates this file or ships this asset? | [Maintenance map](maintenance.md) |
| How do I add or replace a local generation recipe? | [ComfyUI recipe procedure](comfyui-recipes.md) |
| How do I check a generated take against the approved dialogue? | [Film route evidence and review steps](film-route-qualification.md) |
| How are local Pika H3 Flex presets configured and tested? | [Pika setup and qualification](pika-h3-flex.md) |
| How do local Llama and Gemma models run? | [Local language models](local-language-models.md) |
| Who owns local Python/CUDA and engine processes? | [Managed local runtimes](managed-local-runtimes.md) |
| How do I install and use Ming's optional local readers? | [Ming setup, voice recordings and limits](managed-local-runtimes.md#ming-qualification-and-delivery-boundary) |
| How is Ming local speech evaluated before integration? | [Ming local auditions](ming-tts-audition.md) |
| How can I generate and audition background music against a scene? | [ACE Music in the Cut](ace-scene-score.md) |
| What is implemented versus planned? | [Bounded implementation status](status.md), then the relevant spec |
| Which recovery guardrails can an operator adjust? | [Advanced recovery settings](recovery-settings.md) |
| How do I test recovery as a user, and what remains unqualified? | [Recovery acceptance and user journeys](recovery-acceptance.md) |
| What do saved comic lettering checks establish? | [Comic lettering measurement](comic-lettering-measurement.md) |
| Why is the product structured this way? | [Architecture guide](../architecture/index.html); for requirements, the master specification in the private document set (see below) |
| Which disk writes does an operation perform? | [Filesystem operations](../filesystem-operations.md) |

## How to interpret the documents

Some of these are **not published with the code** — they are the design record rather than an
explanation of the built product, and they live in the private document set, a sibling git
repository beside the main checkout. Nothing links it into a checkout: the paths below are where
they used to be and are simply absent now; the documents are read from that repository and cited
by id. See [CLAUDE.md](../../CLAUDE.md#the-specs-are-not-in-this-repository).

| Collection | Role |
|---|---|
| `specification.md`, `specifications/` (private repository) | *Private.* Product intent, requirements and capability-specific decisions. Check implementation/status notes before assuming a requirement is delivered. |
| `decisions/` (private repository) | *Private.* Decisions spanning capabilities. Accepted, Proposed and Superseded matter; a decision can accept only a bounded part of a design. |
| `docs/architecture/` | Explanations derived from source for a broad audience, including persistence, acceptance and generation. Public — it describes what is built. The one exception is `character-audio-foundation.md`, integration and recovery notes for a half-built subsystem, which is private. |
| `docs/development/` | Current implementation entry points, test selection and maintenance instructions. |
| `docs/system/`, `docs/features/`, `design-system/` | Product explanations, feature briefs and design references. A prototype affordance does not establish implementation. |
| `docs/code-analysis/` | Dated reviews and audits. Recommendations and measurements describe their stated baseline; check subsequent code and decisions. |
| `docs/issues/` | Issue context; verify the corresponding implementation before treating it as current behavior. |

Source and tests establish what is implemented; specifications establish intended behavior. A disagreement needs reconciliation, not a silent assumption that one universally overrides the other. Tests referenced here are navigation evidence, not a claim that they passed in your session.

When changing a boundary or entry point, update the relevant code-map row and trace. When changing a command, dependency requirement or generation script, update the testing/maintenance guide. Keep historical audits dated; link their follow-up rather than rewriting their original observations.
