import { useState } from "react";
import type { VendorIntegration, VendorSignIn, VendorAuthMethod } from "@arke-studio/contracts";
import { submitVendorKey, beginVendorSignIn, submitVendorSignInCode, cancelVendorSignIn, removeVendorConnection } from "../lib/store.js";
import { cx, Input, Select } from "../components/ui.js";

/**
 * One vendor: its state, its connections, and every method the harness reports, offered at
 * once (R-9). A method with form fields opens them inline; equality-gated fields follow the
 * answers, which is all the measured builds express.
 */
export function VendorSignInRow({
  vendor,
  signIn,
  linked,
  usedForAuthoring,
  setup = false,
  onBeginSignIn,
  onStopWaiting,
}: {
  vendor: VendorIntegration;
  signIn: VendorSignIn | null;
  linked: boolean;
  usedForAuthoring: boolean;
  setup?: boolean;
  onBeginSignIn?(): void;
  onStopWaiting?(): void;
}) {
  const [openMethod, setOpenMethod] = useState<VendorAuthMethod | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [keyDraft, setKeyDraft] = useState("");
  const [codeDraft, setCodeDraft] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const stored = vendor.connections.filter((c) => c.kind === "stored");
  const hasEnvKey = vendor.connections.some((c) => c.kind === "env");
  const active = signIn !== null && signIn.vendor === vendor.id ? signIn : null;
  const stateWord = vendor.needsSignIn ? "sign-in needed" : stored.length > 0 ? "connected" : "not signed in";
  const visibleFields = (method: VendorAuthMethod) =>
    method.fields.filter((f) => f.whenEquals.every((w) => (answers[w.key] ?? "") === w.value));
  const fieldsAnswered = (method: VendorAuthMethod) =>
    visibleFields(method).every((f) => !f.required || (answers[f.key] ?? "").trim().length > 0);
  const begin = (method: VendorAuthMethod) => {
    const fields = visibleFields(method);
    const filled: Record<string, string> = {};
    for (const field of fields) {
      const value = (answers[field.key] ?? "").trim();
      if (value.length > 0) filled[field.key] = value;
    }
    if (method.kind === "key") {
      if (keyDraft.trim().length === 0) return;
      submitVendorKey(vendor.id, keyDraft.trim(), Object.keys(filled).length > 0 ? filled : undefined);
      setKeyDraft("");
    } else if (method.id !== null) {
      onBeginSignIn?.();
      beginVendorSignIn(vendor.id, method.id, Object.keys(filled).length > 0 ? filled : undefined);
    }
    setOpenMethod(null);
    setAnswers({});
  };
  return (
    <>
      <div className="fy-set__row">
        <div className="fy-set__name fy-set__name--wide">
          <div className="fy-set__title">{vendor.name}</div>
        </div>
        <span className={cx("fy-set__dot", stored.length > 0 && !vendor.needsSignIn && "fy-set__dot--ok", vendor.needsSignIn && "fy-set__dot--warn")} />
        <span className="fy-set__state">{stateWord}</span>
      </div>
      {/* R-11: with both a connection and a Studio key, name the one in effect. */}
      {stored.length > 0 && hasEnvKey && (
        <div className="fy-set__why">
          <span className="fy-set__dot fy-set__dot--ok" />
          <span>uses this sign-in, not your key</span>
        </div>
      )}
      {usedForAuthoring && stored.length > 0 && (
        <div className="fy-set__why">
          <span className="fy-set__dot fy-set__dot--ok" />
          <span>used for authoring</span>
        </div>
      )}
      {active !== null ? (
        <div className="fy-prov__keyline">
          <div className="fy-prov__eyebrow">{active.method.toUpperCase()}</div>
          {active.phase === "waiting" ? (
            <div className="fy-set__field">
              {/* The harness's instructions verbatim — for a device flow they carry the code. */}
              <span style={{ flex: 1 }}>{active.instructions ?? "waiting for the vendor…"}</span>
              {active.codeEntry && (
                <>
                  <Input
                    value={codeDraft}
                    onChange={(e) => setCodeDraft(e.target.value)}
                    placeholder="code from the vendor"
                    aria-label={`code for ${vendor.name}`}
                  />
                  <button
                    type="button"
                    className="fy-set__link"
                    disabled={codeDraft.trim().length === 0}
                    onClick={() => {
                      submitVendorSignInCode(vendor.id, codeDraft.trim());
                      setCodeDraft("");
                    }}
                  >
                    Submit
                  </button>
                </>
              )}
              <button type="button" className="fy-set__link" onClick={onStopWaiting ?? cancelVendorSignIn}>
                Stop waiting
              </button>
            </div>
          ) : (
            <div className="fy-set__field">
              <span className="fy-set__dot fy-set__dot--warn" />
              <span style={{ flex: 1 }}>{active.detail ?? "the sign-in did not complete"}</span>
              <button type="button" className="fy-set__link" onClick={() => cancelVendorSignIn()}>
                Dismiss
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="fy-set__field">
          {/* Every method the harness reports, offered at once — no fallback detection (R-9). */}
          {vendor.methods.map((method) => (
            <button
              type="button"
              key={method.id ?? method.kind}
              className="fy-set__link"
              onClick={() => {
                if (method.fields.length > 0 || method.kind === "key") {
                  setOpenMethod(openMethod === method ? null : method);
                  setAnswers({});
                } else if (method.id !== null) {
                  onBeginSignIn?.();
                  beginVendorSignIn(vendor.id, method.id);
                }
              }}
            >
              {method.label}
            </button>
          ))}
          {!setup && stored.map((connection) =>
            confirmRemove === connection.id ? (
              <button
                type="button"
                key={connection.id}
                className="fy-set__link"
                onClick={() => {
                  setConfirmRemove(null);
                  removeVendorConnection(vendor.id, connection.id);
                }}
              >
                {/* Two clicks and no dialog: this second click is the consent, and the words say
                    where the sign-out reaches (R-9a). */}
                {linked ? "signs your own installation out too — Remove" : "signs this studio out — Remove"}
              </button>
            ) : (
              <button
                type="button"
                key={connection.id}
                className="fy-set__link"
                onClick={() => setConfirmRemove(connection.id)}
              >
                Remove{stored.length > 1 ? ` · ${connection.label}` : ""}
              </button>
            ),
          )}
        </div>
      )}
      {openMethod !== null && active === null && (
        <div className="fy-prov__keyline">
          <div className="fy-prov__eyebrow">{openMethod.label.toUpperCase()}</div>
          <div className="fy-set__field">
            {visibleFields(openMethod).map((field) =>
              field.options !== null ? (
                <Select
                  key={field.key}
                  label={field.title}
                  value={answers[field.key] ?? ""}
                  onChange={(e) => setAnswers({ ...answers, [field.key]: e.target.value })}
                >
                  <option value="">{field.title}</option>
                  {field.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  key={field.key}
                  value={answers[field.key] ?? ""}
                  onChange={(e) => setAnswers({ ...answers, [field.key]: e.target.value })}
                  placeholder={field.placeholder ?? field.title}
                  aria-label={field.title}
                />
              ),
            )}
            {openMethod.kind === "key" && (
              <Input
                type="password"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                placeholder="API key"
                aria-label={`API key for ${vendor.name}`}
              />
            )}
            <button
              type="button"
              className="fy-set__link"
              disabled={!fieldsAnswered(openMethod) || (openMethod.kind === "key" && keyDraft.trim().length === 0)}
              onClick={() => begin(openMethod)}
            >
              {openMethod.kind === "key" ? "Save" : "Continue"}
            </button>
            <button type="button" className="fy-set__link" onClick={() => setOpenMethod(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
