import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { it } from "node:test";
import { checkPins } from "../scripts/catalogue-pins.mjs";

function pin(from, algorithm = "ed25519") {
  const { publicKey } = generateKeyPairSync(algorithm);
  return { from, spki: publicKey.export({ format: "der", type: "spki" }).toString("base64") };
}

it("accepts an unconfigured build and reports fingerprints in activation order", () => {
  assert.deepEqual(checkPins([]), []);
  const keys = [pin(2), pin(5)];
  assert.deepEqual(checkPins(keys), keys.map(({ from, spki }) => ({
    from, sha256: createHash("sha256").update(Buffer.from(spki, "base64")).digest("hex"),
  })));
});

it("rejects invalid key material and ambiguous rotations before packaging", () => {
  const first = pin(1);
  const extra = Buffer.concat([Buffer.from(first.spki, "base64"), Buffer.from([0])]);
  for (const input of [null, {}, [pin(0)], [pin(1.5)], [pin(Number.MAX_SAFE_INTEGER + 1)],
    [first, pin(1)], [pin(3), first], [first, { ...first, from: 2 }], [pin(1, "x25519")],
    [{ ...first, unexpected: true }], [{ from: 1, spki: "not a key" }], [{ from: 1, spki: "AAAA" }],
    [{ from: 1, spki: extra.toString("base64") }]]) {
    assert.throws(() => checkPins(input));
  }
});
