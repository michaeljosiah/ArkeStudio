# Comic lettering measurement

## GPT Image on the ChatGPT subscription, December 2026

**Keep Panel by panel as the default.** Whole-page GPT Image cleared the proposed English
lettering targets in #2219 on this sample. Dense pages still need a reader to check who speaks
first. The test measures the presence and spelling of words. It cannot establish speaker
attribution, image quality or readiness for publication.

| Lettering items per page | Pages | First attempt | Within three | First attempts with order warnings |
| --- | ---: | ---: | ---: | ---: |
| 1 | 6 | 6 | 6 | 0 |
| 4 | 7 | 6 | 7 | 0 |
| 8 | 7 | 7 | 7 | 5 |
| **Target range** | **20** | **19 (95%)** | **20 (100%)** | **5** |
| 12, separate stress test | 4 | 4 | 4 | 4 |

The proposed thresholds are 85% on the first attempt and 95% within three. All 24 scripts
were frozen before generation. Only p12 needed a second attempt. The reader picked up two
visible “XII” marks on clock faces as extra text. That result counts as a failure even though
the four intended lines were present. All 25 attempts returned images. There were no overrides.

### What the images showed

A second AI reader transcribed the full PNGs without the scripts or Studio's results. It found
all 138 scripted blocks on the 24 first attempts after normalisation, counting incidental
clock markings separately. Reading order differed from the script on all seven eight-item
pages and all four stress pages. Studio uses estimated text boxes to flag order as a warning.
On p14 and p18, for instance, the higher balloon was on the right and the independent reader
read the left balloon first. Both pages passed without a warning.

### One sentence for dense panels

We ran all seven eight-item scripts again, once each, with this sentence before “Add no other
words” in the prompt.

> Within each panel, place the lettering in the order listed, from top to bottom.

Order warnings fell from five pages to zero. The independent read followed the script on
all seven new pages, up from zero. Both reads recovered all 56 intended blocks. The seven
new images are recorded under `topToBottom`, outside the baseline counts. This small paired
trial supports the prompt change for panels with multiple items. It does not predict the
result for another language, layout or model.

### Repeating the comparison

The [model measurement record](../../packages/providers/measurements/codex-image-en.jsonl)
contains one JSON object per synthetic page, with the exact baseline prompt, attempt results
and PNG SHA-256 digests. Order arrays use the one-based sequence of quoted lines in the
prompt. Extra text appears literally. The generated images and raw checks stay local.

- Baseline Studio commit `72e7ccf2`, route `codex-image`, ChatGPT sign-in, Codex CLI `0.160.0`.
  No reference images. The route does not expose an immutable image model revision.
- English, left to right, portrait 2:3. Six single-panel pages cover caption, speech, whisper,
  sound effect, thought and shout. The other pages use four equal panels. The corpus reuses
  seven settings and two characters, so the sample is small and related.
- Run the blind Studio page reader on each image, then `compareLettering` and `takePasses`
  with normalisation v1, exact 0.97, missing 0.75 and estimated boxes. Stop on a pass, an
  unavailable reader or the third attempt. This measures lettering before visual review.
- The reader was `harness-vision/1:openai/gpt-6.1-terra`. The first check recorded just
  version 1 with the harness default. The model was pinned for the rest. A separate read
  of that first PNG after #3641 confirmed the default model and verdict, without replacing
  the original result.

## Measuring retained takes

The development tool below records what existing page-check receipts establish. It makes no
model calls, opens no world store and writes nothing. Keep its output private because page,
take and artifact identifiers refer to the author's world.

```powershell
node --import tsx scripts/measure-comic-lettering.mts codex-image en "C:/path/to/world/productions/book-drawn" > output/comic-lettering.json
```

Supply more production folders to include them in one report. In a production with a `chapters/`
directory the tool matches scripts to active chapter IDs in Markdown frontmatter, excluding retired
and orphaned scripts as Studio does. A portable copy with no `chapters/` directory measures every
supplied script. The tool checks the chapter files, comic settings, included scripts and page records
for changes while reading. Missing page records remain in
the denominator. Only takes for the current script, requested model/language and baked mode are
counted, in retained order. Unavailable checks and author overrides never convert a failure into
a pass. Empty samples have no rate. Pages outside the proposed lettering range are reported as
excluded, and reader versions/comparison rules accompany the results.

The rates are **first retained take** and **within three retained takes**. Failed or removed
generations may be absent, a later read can replace a check, and model aliases can change. This
does not verify present image bytes, reader accuracy, speaker attribution or visual quality.
Consequently `qualification` remains `not-established`, even if the observed rates meet the
proposed targets. The report never changes model eligibility, defaults or acceptance policy.

A prospective qualification still needs a frozen corpus and pinned generation/reader identities,
every attempted generation including failures, independent checks of the images, and a retained
result for each attempt. Do not select only accepted pages or count an override as quality proof.

## Observed receipts, 1 November 2026

A read-only inspection of three existing private productions found 31 current pages, 15 within
the proposed lettering range. For the `codex-image` route in English, 8/15 (53.3%) passed on their
first retained take and 10/15 (66.7%) within three. The recorded reader was
`harness-vision/1:github-copilot/claude-opus-5.5`. These observations do not meet either proposed
target and do not establish that reader's accuracy. Source material and individual receipts remain
private; no unpublished words or images are included here.

The separate page-review stage already checks balloon speakers and treats speaker findings as
blocking (`graphic-novel-reviewer.ts`, `REVIEW_BLOCKING`). The lettering reader's `not-checked`
speaker field alone does not mean that stage is absent.

Validation: coordinator `test/productions/comic-lettering-measurement.test.ts` tests missing and
unavailable data, overrides, stale scripts/model/language, attempt order, empty samples and
read-only portable records. Fixtures establish report behavior, not generation quality.
