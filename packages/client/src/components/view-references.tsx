import {
  MAX_VIEW_REFERENCES,
  viewCarries,
  viewReferencePictures,
  type ManifestModel,
  type ViewCarry,
  type ViewReference,
  type WorldBundle,
} from "@arke-studio/contracts";
import { Button } from "./ui.js";
import { Plus } from "./icons.js";
import { Portrait } from "./portrait.js";
import { ReferencePickerBody } from "./reference-picker.js";

/**
 * What a new view of a place is drawn from, on the Add a view dialog (issue 3456).
 *
 * The dialog said "anchored to the establishing view" and offered one optional picture with no
 * way to say what it was for, so a car parked beside a creek could not be asked for: the car's own
 * pictures for the car alone, the creek's for what is outside the glass and for the light. Here
 * each picture is a row with the few words for what it gives, in the order the request sends
 * them, read off `viewCarries` as the coordinator's request is. A picture the model has no room
 * for is dimmed and named in one line before the press.
 *
 * The host keeps the draft, because it already keeps the angle and its name and sends them all in
 * one request; these are the pieces it places: the rows among the dialog's own controls, and the
 * picker in the dialog's frame.
 */
export interface ViewReferenceDraft {
  /** What the place's own establishing view gives. Empty keeps it whole, as it always was. */
  own: string;
  /** The other pictures, in the order they were added. */
  named: ViewReference[];
}

export const NO_VIEW_REFERENCES: ViewReferenceDraft = { own: "", named: [] };

/** The coordinator's `referenceBudgetFor`, read on this side so the dialog can say what stays behind. */
function referenceBudget(model: ManifestModel | null): number {
  return model === null || model.unverified === true ? 0 : model.accepts.referenceImages;
}

const carriesLine = (model: ManifestModel, budget: number): string => `${model.displayName} carries ${budget} image${budget === 1 ? "" : "s"}.`;

/**
 * The draft as the request carries it, and what the dialog owes before the press. `anchorFile` is
 * the establishing view within the kit, absent when this view is the establishing one; `staged`
 * the dialog's one optional picture, which rides last in whatever room is left.
 */
export function viewReferenceAsk(draft: ViewReferenceDraft, sheetId: string, anchorFile: string | undefined, model: ManifestModel | null, staged: string | null): {
  carries: ViewCarry[];
  /** For the request: absent when nothing is named, so the frame is the one it always was. */
  references: ViewReference[] | undefined;
  /** A named picture still has no words for what it gives. */
  incomplete: boolean;
  /** How many pictures ride, for the estimate. */
  carried: number;
  /** Why the staged picture will not ride, when it will not. */
  stagedDropped: string | undefined;
} {
  const budget = referenceBudget(model);
  const anchor = anchorFile === undefined ? undefined : `references/${sheetId}/${anchorFile}`;
  const asked = [...(anchor !== undefined && draft.own.trim() !== "" ? [{ file: anchor, gives: draft.own.trim() }] : []), ...draft.named.map((reference) => ({ file: reference.file, gives: reference.gives.trim() }))];
  const carries = viewCarries(sheetId, anchorFile, asked, budget);
  const riding = carries.filter((carry) => carry.rides).length;
  const stagedRides = staged !== null && riding < budget && !carries.some((carry) => carry.file === staged);
  const incomplete = draft.named.some((reference) => reference.gives.trim() === "");
  return {
    carries,
    references: asked.length > 0 && !incomplete ? asked : undefined,
    incomplete,
    carried: riding + (stagedRides ? 1 : 0),
    stagedDropped: staged !== null && !stagedRides && model !== null && !carries.some((carry) => carry.file === staged) ? `${carriesLine(model, budget)} This one is not sent.` : undefined,
  };
}

/** The rows: the place's own view first, then each named picture with what it gives. */
export function ViewReferenceRows({ world, sheetId, anchorFile, model, staged, draft, onDraft, onAdd }: {
  world: WorldBundle;
  sheetId: string;
  anchorFile: string | undefined;
  model: ManifestModel | null;
  staged: string | null;
  draft: ViewReferenceDraft;
  onDraft: (draft: ViewReferenceDraft) => void;
  /** Open the picker; the host shows it in the dialog's frame. */
  onAdd: () => void;
}) {
  const anchor = anchorFile === undefined ? undefined : `references/${sheetId}/${anchorFile}`;
  const { carries } = viewReferenceAsk(draft, sheetId, anchorFile, model, staged);
  const pictures = viewReferencePictures(world);
  const nameOf = (file: string): string => pictures.find((picture) => picture.file === file)?.name ?? file.split("/").at(-1) ?? file;
  const left = carries.filter((carry) => !carry.rides);
  // One of the request's places is kept for the place's own view, so saying what it gives never
  // costs a picture already chosen.
  const room = MAX_VIEW_REFERENCES - (anchor === undefined ? 0 : 1);
  return (
    <>
      <div className="fy-gendialog__label">Drawn from</div>
      <div className="fy-viewrefs">
        {carries.map((carry) => {
          const own = carry.file === anchor;
          const name = nameOf(carry.file);
          const gives = own ? draft.own : draft.named.find((reference) => reference.file === carry.file)?.gives ?? "";
          return (
            <div key={carry.file} className="fy-viewrefs__row" data-left-behind={carry.rides ? undefined : true}>
              <Portrait worldSlug={world.meta.slug} path={carry.file} label={name} radius={6} />
              <label className="fy-viewrefs__what">
                <span>{name}</span>
                <input
                  type="text"
                  value={gives}
                  maxLength={120}
                  placeholder={own ? "The whole place" : "What it gives"}
                  aria-label={`What ${name} gives`}
                  onChange={(event) => onDraft(own
                    ? { ...draft, own: event.target.value }
                    : { ...draft, named: draft.named.map((reference) => (reference.file === carry.file ? { ...reference, gives: event.target.value } : reference)) })}
                />
              </label>
              {!own && (
                <button type="button" className="fy-gendialog__remove" aria-label={`Remove ${name}`}
                  onClick={() => onDraft({ ...draft, named: draft.named.filter((reference) => reference.file !== carry.file) })}>
                  Remove
                </button>
              )}
            </div>
          );
        })}
        {draft.named.length < room && (
          <Button variant="outline" size="sm" onClick={onAdd}>
            <Plus size={14} />
            Add a picture
          </Button>
        )}
      </div>
      {left.length > 0 && model !== null && (
        <p className="fy-gendialog__dropped" role="status">
          {carriesLine(model, referenceBudget(model))} {left.map((carry) => nameOf(carry.file)).join(", ")} {left.length === 1 ? "is" : "are"} not sent.
        </p>
      )}
    </>
  );
}

/** The picker, for the dialog's own frame: every picture a view may name that it does not hold already. */
export function ViewReferencePicker({ world, sheetId, anchorFile, draft, onChoose, onClose }: {
  world: WorldBundle;
  sheetId: string;
  anchorFile: string | undefined;
  draft: ViewReferenceDraft;
  onChoose: (file: string) => void;
  onClose: () => void;
}) {
  const anchor = anchorFile === undefined ? undefined : `references/${sheetId}/${anchorFile}`;
  const offered = viewReferencePictures(world).filter((picture) => picture.file !== anchor && !draft.named.some((reference) => reference.file === picture.file));
  return (
    <ReferencePickerBody
      mode="slot"
      only="image"
      budget="none"
      title="Choose a picture"
      worldSlug={world.meta.slug}
      model={null}
      carried={[]}
      session={[]}
      world={offered.map((source) => ({
        key: source.file, kind: "image", name: source.name, imagePath: source.file,
        meta: source.role, group: source.group, durationSec: 0,
        pick: { source: "world-file", path: source.file },
      }))}
      // The picker's own line says one picture rides with the brief, which here is one of several.
      note={offered.length === 0 ? "No pictures in this world" : "One picture at a time"}
      onChoose={(pick) => { if (pick.source === "world-file") onChoose(pick.path); }}
      onClose={onClose}
    />
  );
}
