import { currentTakeChecks, takeChecksCount, takeChecksUnchecked, takeIsCheckable, TAKE_CHECK_NAMES, type ProductionBundle, type Take } from "@arke-studio/contracts";
import { useEffect, useState } from "react";
import { checkTake, recutBoard, subscribeCommandFailures } from "../lib/store.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { usePopover } from "./menu.js";
import { Button } from "./ui.js";

/** Takes this window has already asked to check unprompted, so a refusal is never asked again on its own. */
const checkedOnSight = new Set<string>();

/**
 * A take's checks (design turns 287 and 288c): the count beside its verdicts, drawn as the shot
 * chips are, and the list it opens over the take. A take with none, or with checks of other media,
 * is checked the first time it is shown, and has Check if that did not come back. The list labels
 * and gives its figure; it explains nothing.
 */
export function TakeChecks({ worldId, production, take }: { worldId: string; production: ProductionBundle; take: Take }) {
  const record = currentTakeChecks(production, take);
  // The toolbar's popover: open on the count, closed by Escape or a press outside both.
  const { open, setOpen, press, panel } = usePopover();
  const [checking, setChecking] = useState(false);
  const [recutting, setRecutting] = useState(false);
  // A new record ends the wait, and so does this command's refusal (which the toaster says).
  useEffect(() => setChecking(false), [record?.ts]);
  // A board cut again ends its wait with new segments among the takes, or with a refusal saying why not.
  useEffect(() => setRecutting(false), [production.takes.length]);
  useEffect(() => subscribeCommandFailures((failure) => {
    if (failure.command === "check-take") setChecking(false);
    if (failure.command === "recut-board") setRecutting(false);
  }), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setOpen(false); setChecking(false); setRecutting(false); }, [take.id]);
  const checkable = takeIsCheckable(production.takes, take);
  // A segment of a board (issue 3410): the board can be cut again where its picture cuts.
  const board = take.segment === undefined ? undefined : production.takes.find((candidate) => candidate.id === take.segment!.passTakeId);
  const recuttable = board !== undefined && board.kind === "clip" && board.segment === undefined && board.coversShots.length > 1;
  /*
   * Only clips that land are checked by themselves; the takes a film already has were made before
   * the checks, and on Gold on Gold that meant pressing Check on each of seventy-five. So a take with
   * no checks is checked the first time the bench shows it, once a window. Not from a browser on
   * another device, where the press is the desktop's (a refusal there would say so on every take).
   */
  const unchecked = checkable && record === null;
  useEffect(() => {
    if (!unchecked || isRemoteSession() || checkedOnSight.has(take.id)) return;
    checkedOnSight.add(take.id);
    setChecking(checkTake(worldId, production.meta.id, take.id));
  }, [unchecked, take.id, worldId, production.meta.id]);
  if (!checkable) return null;
  const check = () => setChecking(checkTake(worldId, production.meta.id, take.id));
  if (!record) {
    return <Button variant="ghost" disabled={checking} onClick={check}>{checking ? "Checking…" : "Check"}</Button>;
  }
  const count = takeChecksCount(record);
  // What could not be measured is listed with what was: left out, the list read as all passed.
  const notChecked = takeChecksUnchecked(record), rows = record.items.length + notChecked.length;
  return (
    <span className="fy-takechecks">
      <button ref={press} type="button" className={`fy-takechip fy-takechecks__count${open ? " fy-takechip--on" : ""}`} aria-expanded={open}
        onClick={() => setOpen((was) => !was)}>
        <span className={`fy-dot fy-dot--${count.passed === count.of ? "ok" : "warn"}`} />
        {`Checks · ${count.passed} of ${count.of}`}
      </button>
      {open && (
        <div ref={panel} className="fy-takechecks__panel" role="group" aria-label="After the take">
          <div className="fy-takechecks__head">After the take</div>
          <div className={`fy-takechecks__list${rows > 3 ? " fy-takechecks__list--two" : ""}`}>
            {record.items.map((item) => (
              <div key={item.id} className="fy-takechecks__row" data-result={item.result}>
                <span className={`fy-dot fy-dot--${item.result === "pass" ? "ok" : "warn"}`} />
                <span className="fy-takechecks__label">{TAKE_CHECK_NAMES[item.id]}</span>
                <span className="fy-takechecks__result">{item.says}</span>
              </div>
            ))}
            {notChecked.map((id) => (
              <div key={id} className="fy-takechecks__row" data-result="fix">
                <span className="fy-dot fy-dot--warn" />
                <span className="fy-takechecks__label">{TAKE_CHECK_NAMES[id]}</span>
                <span className="fy-takechecks__result">not checked</span>
              </div>
            ))}
          </div>
          <div className="fy-takechecks__foot">
            {recuttable && (
              <Button variant="ghost" size="sm" disabled={recutting}
                onClick={() => setRecutting(recutBoard(worldId, production.meta.id, take.id))}>
                {recutting ? "Re-cutting…" : "Re-cut board"}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={checking} onClick={check}>{checking ? "Checking…" : "Check again"}</Button>
          </div>
        </div>
      )}
    </span>
  );
}
