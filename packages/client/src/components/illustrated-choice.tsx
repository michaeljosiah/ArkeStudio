/** Production picker and the first-save prompt share the same print, caption and action. */
export function IllustratedChoice({ index, image, eyebrow, label, body, affordance, onClick }: {
  index: number; image: string; eyebrow: string; label: string; body: string; affordance: string; onClick(): void;
}) {
  return <button type="button" className={`fy-door fy-door--${index}`} onClick={onClick}>
    {/* Keep the tilt on the print, outside the card's entrance animation. Packaged paths are relative. */}
    <span className="fy-door__print"><img src={`./doors/${image}`} alt="" aria-hidden="true" /></span>
    <span className="fy-door__pad">
      <span className="fy-mono" style={{ letterSpacing: "0.14em" }}>{eyebrow}</span>
      <span className="fy-door__name">{label}</span>
      <span className="fy-door__body">{body}</span>
      <span className="fy-door__go">{affordance} →</span>
    </span>
  </button>;
}
