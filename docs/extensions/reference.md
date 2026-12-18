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
