import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Check } from "../components/icons.js";
import { IllustratedChoice } from "../components/illustrated-choice.js";
import { Button } from "../components/ui.js";
import { isRemoteSession } from "../lib/remote-session.js";

const actions = [
  { image: "character.jpg", eyebrow: "CAST", label: "Add a character", body: "Describe someone in a sentence.",
    affordance: "Begin with a name", path: "cast/new" },
  { image: "write.webp", eyebrow: "WRITE", label: "Start writing", body: "Capture an idea or draft a scene in your world Bible.",
    affordance: "Open a blank page", path: "bible" },
  { image: "watch.webp", eyebrow: "MAKE", label: "Start a production", body: "Create a film, book, album or audio drama.",
    affordance: "Choose a format", path: "productions/new" },
];

/** Turn 304c. Show this once for a confirmed inline save, inside the open world's overview. */
export function FirstWorldActions({ worldId, folder }: { worldId: string; folder?: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const [visible, setVisible] = useState(() => !isRemoteSession() && location.state?.firstWorldId === worldId);
  useEffect(() => {
    if (!visible || location.state?.firstWorldId !== worldId) return;
    // Consume the receipt on arrival so Back, reload and reopening the library cannot replay it.
    const state = { ...location.state };
    delete state.firstWorldId;
    navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state });
    heading.current?.focus({ preventScroll: true });
  }, [visible, location, navigate, worldId]);
  if (!visible) return null;
  return <section className="fy-first-save" aria-labelledby="first-save-heading">
    <p role="status"><Check size={17} /> Saved on this computer{folder && ` · ${folder.replace(/[\\/]+$/, "")}${folder.includes("\\") ? "\\" : "/"}worlds`}</p>
    <h2 id="first-save-heading" ref={heading} tabIndex={-1}>Where would you like to begin?</h2>
    <div className="fy-production-doors">
      {actions.map(({ path, ...choice }, index) => <IllustratedChoice key={path} {...choice} index={index}
        onClick={() => navigate(`/w/${worldId}/${path}`)} />)}
    </div>
    <Button variant="ghost" onClick={() => setVisible(false)}>Explore on my own</Button>
  </section>;
}
