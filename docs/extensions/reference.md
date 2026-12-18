# Extension API 1 field reference

Generated from the [editor schema](extension.schema.json). Required fields apply when their parent is present.
Include at least one contribution and one control per effect. The [format guide](README.md) covers names and file checks.

| Field | Required | Type or limit |
| --- | --- | --- |
| `id` | Yes | Up to 100 characters |
| `name` | Yes | Up to 100 characters |
| `version` | Yes | Up to 80 characters |
| `apiVersion` | Yes | 1 |
| `permissions` | Yes | Empty array (`[]`) |
| `contributes` | Yes | object |
| `contributes.starter` | No | object |
| `contributes.starter.sheets` | Yes | 1 to 16 items |
| `contributes.starter.sheets[].id` | Yes | Up to 48 characters |
| `contributes.starter.sheets[].kind` | Yes | character, location, faction |
| `contributes.starter.sheets[].name` | Yes | Up to 100 characters |
| `contributes.starter.sheets[].sections` | Yes | 1 to 8 items |
| `contributes.starter.sheets[].sections[].heading` | Yes | Up to 80 characters |
| `contributes.starter.sheets[].sections[].body` | Yes | Up to 8000 characters |
| `contributes.starter.sheets[].links` | No | 0 to 16 items |
| `contributes.starter.proseStyle` | No | object |
| `contributes.starter.proseStyle.pov` | Yes | Up to 100 characters |
| `contributes.starter.proseStyle.tense` | Yes | Up to 100 characters |
| `contributes.starter.proseStyle.voice` | Yes | Up to 1000 characters |
| `contributes.skills` | No | 0 to 32 items |
| `contributes.skills[].id` | Yes | Up to 64 characters |
| `contributes.skills[].title` | Yes | Up to 100 characters |
| `contributes.skills[].when` | Yes | Up to 240 characters |
| `contributes.skills[].version` | Yes | 1 to 2147483647 |
| `contributes.skills[].bodyPath` | Yes | Up to 100 characters |
| `contributes.effects` | No | 1 to 8 items |
| `contributes.effects[].id` | Yes | Up to 64 characters |
| `contributes.effects[].label` | Yes | Up to 100 characters |
| `contributes.effects[].base` | Yes | object |
| `contributes.effects[].base.id` | Yes | dust, embers, snow, lights, rain, smoke, air-particles |
| `contributes.effects[].base.version` | Yes | 1 |
| `contributes.effects[].controls` | Yes | object |
| `contributes.effects[].controls.amount` | No | 0 to 1 |
| `contributes.effects[].controls.size` | No | 0 to 1 |
| `contributes.effects[].controls.opacity` | No | 0 to 1 |
| `contributes.effects[].controls.colour` | No | string |
| `contributes.models` | No | 1 to 8 items |
| `contributes.models[].id` | Yes | Up to 64 characters |
| `contributes.models[].displayName` | Yes | Up to 100 characters |
| `contributes.models[].provider` | Yes | fal |
| `contributes.models[].capability` | Yes | image |
| `contributes.models[].profile` | Yes | fal-image-v1 |
| `contributes.models[].vendorModel` | Yes | Up to 128 characters |
| `contributes.models[].limits` | Yes | object |
| `contributes.models[].limits.maxPromptChars` | Yes | 1 to 32000 |
| `contributes.models[].limits.referenceImages` | Yes | 0 |
| `contributes.models[].pricing` | Yes | object |
| `contributes.models[].pricing.kind` | Yes | perImage |
| `contributes.models[].pricing.microUsdPerImage` | Yes | undefined to 1000000000 |
| `contributes.models[].pricing.source` | Yes | Up to 100 characters |
| `contributes.models[].pricing.asOf` | Yes | string |
| `contributes.recipes` | No | 1 to 4 items |
| `contributes.recipes[].id` | Yes | Up to 64 characters |
| `contributes.recipes[].displayName` | Yes | Up to 80 characters |
| `contributes.recipes[].profile` | Yes | sdxl-core-v1 |
| `contributes.recipes[].revision` | Yes | undefined to 2147483647 |
| `contributes.recipes[].engine` | Yes | object |
| `contributes.recipes[].engine.minVersion` | Yes | 0.3.45 |
| `contributes.recipes[].engine.exercisedThroughVersion` | Yes | 0.38.1 |
| `contributes.recipes[].checkpoint` | Yes | object |
| `contributes.recipes[].checkpoint.file` | Yes | sd_xl_base_1.0.safetensors |
| `contributes.recipes[].checkpoint.sizeBytes` | Yes | 6938078334 |
| `contributes.recipes[].checkpoint.sha256` | Yes | 31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b |
| `contributes.recipes[].params` | Yes | object |
| `contributes.recipes[].params.prompt` | Yes | object |
| `contributes.recipes[].params.prompt.kind` | Yes | string |
| `contributes.recipes[].params.prompt.required` | Yes | true |
| `contributes.recipes[].params.prompt.maxChars` | Yes | 1 to 2000 |
| `contributes.recipes[].params.prompt.bind` | Yes | 1 to 1 items |
| `contributes.recipes[].graph` | Yes | object |
| `contributes.recipes[].graph.3` | Yes | object |
| `contributes.recipes[].graph.3.class_type` | Yes | KSampler |
| `contributes.recipes[].graph.3.inputs` | Yes | object |
| `contributes.recipes[].graph.3.inputs.seed` | Yes | 0 |
| `contributes.recipes[].graph.3.inputs.steps` | Yes | 1 to 25 |
| `contributes.recipes[].graph.3.inputs.cfg` | Yes | 1 to 10 |
| `contributes.recipes[].graph.3.inputs.sampler_name` | Yes | euler |
| `contributes.recipes[].graph.3.inputs.scheduler` | Yes | normal |
| `contributes.recipes[].graph.3.inputs.denoise` | Yes | 1 |
| `contributes.recipes[].graph.3.inputs.model` | Yes | 2 to 2 items |
| `contributes.recipes[].graph.3.inputs.positive` | Yes | 2 to 2 items |
| `contributes.recipes[].graph.3.inputs.negative` | Yes | 2 to 2 items |
| `contributes.recipes[].graph.3.inputs.latent_image` | Yes | 2 to 2 items |
| `contributes.recipes[].graph.4` | Yes | object |
| `contributes.recipes[].graph.4.class_type` | Yes | CheckpointLoaderSimple |
| `contributes.recipes[].graph.4.inputs` | Yes | object |
| `contributes.recipes[].graph.4.inputs.ckpt_name` | Yes | sd_xl_base_1.0.safetensors |
| `contributes.recipes[].graph.5` | Yes | object |
| `contributes.recipes[].graph.5.class_type` | Yes | EmptyLatentImage |
| `contributes.recipes[].graph.5.inputs` | Yes | object |
| `contributes.recipes[].graph.5.inputs.width` | Yes | 1024 |
| `contributes.recipes[].graph.5.inputs.height` | Yes | 1024 |
| `contributes.recipes[].graph.5.inputs.batch_size` | Yes | 1 |
| `contributes.recipes[].graph.6` | Yes | object |
| `contributes.recipes[].graph.6.class_type` | Yes | CLIPTextEncode |
| `contributes.recipes[].graph.6.inputs` | Yes | object |
| `contributes.recipes[].graph.6.inputs.text` | Yes |  |
| `contributes.recipes[].graph.6.inputs.clip` | Yes | 2 to 2 items |
| `contributes.recipes[].graph.7` | Yes | object |
| `contributes.recipes[].graph.7.class_type` | Yes | CLIPTextEncode |
| `contributes.recipes[].graph.7.inputs` | Yes | object |
| `contributes.recipes[].graph.7.inputs.text` | Yes | Up to 500 characters |
| `contributes.recipes[].graph.7.inputs.clip` | Yes | 2 to 2 items |
| `contributes.recipes[].graph.8` | Yes | object |
| `contributes.recipes[].graph.8.class_type` | Yes | VAEDecode |
| `contributes.recipes[].graph.8.inputs` | Yes | object |
| `contributes.recipes[].graph.8.inputs.samples` | Yes | 2 to 2 items |
| `contributes.recipes[].graph.8.inputs.vae` | Yes | 2 to 2 items |
| `contributes.recipes[].graph.9` | Yes | object |
| `contributes.recipes[].graph.9.class_type` | Yes | SaveImage |
| `contributes.recipes[].graph.9.inputs` | Yes | object |
| `contributes.recipes[].graph.9.inputs.images` | Yes | 2 to 2 items |
| `contributes.recipes[].graph.9.inputs.filename_prefix` | Yes | arke |
| `contributes.recipes[].outputNode` | Yes | 9 |
| `contributes.providers` | No | 1 to 4 items |
| `contributes.providers[].id` | Yes | Up to 64 characters |
| `contributes.providers[].displayName` | Yes | Up to 100 characters |
| `contributes.providers[].capability` | Yes | image |
| `contributes.providers[].limits` | Yes | object |
| `contributes.providers[].limits.maxPromptChars` | Yes | 1 to 32000 |
| `contributes.providers[].limits.referenceImages` | Yes | 0 |
| `contributes.providers[].pricing` | Yes | object |
| `contributes.providers[].pricing.kind` | Yes | perImage |
| `contributes.providers[].pricing.microUsdPerImage` | Yes | undefined to 1000000000 |
| `contributes.providers[].pricing.source` | Yes | Up to 100 characters |
| `contributes.providers[].pricing.asOf` | Yes | string |
| `contributes.providers[].protocol` | Yes | image-jobs-v1 |
| `contributes.providers[].authentication` | Yes | bearer |
| `contributes.providers[].origin` | Yes | Up to 255 characters |
| `contributes.writing` | No | object |
| `contributes.writing.id` | Yes | Up to 64 characters |
| `contributes.writing.label` | Yes | Up to 60 characters |
| `contributes.writing.protocol` | Yes | arke-writing |
| `contributes.writing.version` | Yes | 1 |
| `contributes.writing.role` | Yes | chapter-review |
| `contributes.writing.model` | Yes | Up to 64 characters |
| `contributes.workflows` | No | 1 to 1 items |
| `contributes.workflows[].id` | Yes | Up to 64 characters |
| `contributes.workflows[].label` | Yes | Up to 60 characters |
| `contributes.workflows[].input` | Yes | saved-chapter |
| `contributes.workflows[].steps` | Yes | 3 to 3 items |
| `contributes.sheets` | No | 1 to 4 items |
| `contributes.sheets[].id` | Yes | Up to 64 characters |
| `contributes.sheets[].label` | Yes | Up to 64 characters |
| `contributes.sheets[].dataVersion` | Yes | 1 |
| `contributes.sheets[].sections` | Yes | 1 to 4 items |
| `contributes.sheets[].sections[].label` | Yes | Up to 64 characters |
| `contributes.sheets[].sections[].fields` | Yes | 1 to 6 items |
| `contributes.panels` | No | 1 to 4 items |
| `contributes.panels[].id` | Yes | Up to 64 characters |
| `contributes.panels[].version` | Yes | 1 |
| `contributes.panels[].slot` | Yes | chapter.inspector |
| `contributes.panels[].title` | Yes | Up to 60 characters |
| `contributes.panels[].controls` | Yes | 2 to 5 items |
| `contributes.tools` | No | 1 to 4 items |
| `contributes.tools[].id` | Yes | Up to 64 characters |
| `contributes.tools[].access` | Yes | read |
| `contributes.tools[].target` | Yes | continuity-pair-v1 |
| `contributes.tools[].when` | Yes | Up to 48 characters |
| `contributes.tools[].expect` | Yes | Up to 48 characters |
| `contributes.formats` | No | 1 to 8 items |
| `contributes.reports` | No | 1 to 4 items |
| `contributes.reports[].id` | Yes | Up to 64 characters |
| `contributes.reports[].title` | Yes | Up to 80 characters |
| `contributes.reports[].target` | Yes | selection-wasm-v1 |
| `contributes.reports[].chapter` | No | manual, ask-after-save |
| `contributes.reports[].program` | Yes | Up to 21848 characters |
