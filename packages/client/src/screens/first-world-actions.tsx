import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Check } from "../components/icons.js";
import { Button } from "../components/ui.js";
import { isRemoteSession } from "../lib/remote-session.js";

const actions = [
  { image: "character.jpg", label: "Add a character", body: "Describe someone in a sentence.", action: "Add", path: "cast/new", donePath: "cast" },
  { image: "write.webp", label: "Start writing", body: "Capture an idea in your world Bible.", action: "Write", path: "bible", donePath: "bible" },
  { image: "watch.webp", label: "Start a production", body: "Create a film, book, album or audio drama.", action: "Choose", path: "productions/new", donePath: "productions" },
] as const;

/** Turn 305c: retain a confirmed first-save receipt for the current WorldLayout visit only. */
export function useFirstWorldGuidance(worldId: string | undefined, worldAvailable = true) {
  const location = useLocation();
  const navigate = useNavigate();
  const receipt = !!worldId && !isRemoteSession() && location.state?.firstWorldId === worldId;
  const [activeWorld, setActiveWorld] = useState<string | undefined>(() => receipt ? worldId : undefined);
  useEffect(() => {
    if (receipt && worldAvailable) {
      setActiveWorld(worldId);
      // Consume once, so a new library visit or reload never replays the guide.
      const state = { ...location.state };
      delete state.firstWorldId;
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state });
    } else if (activeWorld !== worldId) setActiveWorld(undefined);
  }, [receipt, activeWorld, worldAvailable, worldId, location, navigate]);
  return { visible: receipt || (!!worldId && activeWorld === worldId), focusOnArrival: receipt,
    dismiss: () => setActiveWorld(undefined) };
}

export type FirstWorldGuidance = ReturnType<typeof useFirstWorldGuidance>;

/** Progress is derived from acknowledged world contents, not navigation or a mocked completion. */
export function FirstWorldActions({ worldId, folder, guidance, completed }: {
  worldId: string; folder?: string; guidance: FirstWorldGuidance; completed: readonly boolean[];
}) {
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const allDone = actions.every((_, index) => completed[index]);
  useEffect(() => {
    if (guidance.visible && allDone) guidance.dismiss();
  }, [guidance, allDone]);
  useEffect(() => {
    if (guidance.focusOnArrival && !allDone) heading.current?.focus({ preventScroll: true });
  }, [guidance.focusOnArrival, allDone]);
  if (!guidance.visible || allDone) return null;
  return <section className="fy-first-save" aria-labelledby="first-save-heading">
    <p role="status"><Check size={17} /> Saved on this computer{folder && ` · ${folder.replace(/[\\/]+$/, "")}${folder.includes("\\") ? "\\" : "/"}worlds`}</p>
    <h2 id="first-save-heading" ref={heading} tabIndex={-1}>Where would you like to begin?</h2>
    <div className="fy-first-save__steps">
      {actions.map(({ image, label, body, action, path, donePath }, index) => <div className="fy-first-save__step" key={path}>
        <img src={`./doors/${image}`} alt="" aria-hidden="true" />
        <div className="fy-first-save__copy"><strong>{label}</strong><span>{completed[index] ? <><Check size={14} /> Completed</> : body}</span></div>
        <Button variant="secondary" aria-label={completed[index] ? `Open: ${label}` : label} onClick={() => navigate(`/w/${worldId}/${completed[index] ? donePath : path}`)}>{completed[index] ? "Open" : action}</Button>
      </div>)}
    </div>
    <Button variant="ghost" onClick={guidance.dismiss}>Explore on my own</Button>
  </section>;
}
