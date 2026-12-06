import { bodyReferenceLook, mainPhotoFor, type ReferenceKit } from "@arke-studio/contracts";
import { Portrait } from "./portrait.js";

/**
 * Compare (issue 3474): the picture being judged beside the ones it has to match, each whole and
 * all at one height.
 *
 * A look was accepted from its tile, with the main photo on another tab at another size, so the
 * comparison was made from memory: Ife's first drawing was accepted as her look and reached a
 * take's storyboard before anybody set it beside her photo. The row shows; a person decides. The
 * body reference is the third picture when the kit names one (issue 3473) and it is not already one
 * of the other two. Without a main photo there is nothing to compare with, and the row is absent
 * rather than empty.
 */
export function LookCompare({ worldSlug, kit, picture }: {
  worldSlug: string | undefined;
  kit: ReferenceKit | null | undefined;
  /** The picture being judged, world-relative, and the word the row calls it. */
  picture: { path: string; label: string };
}) {
  const photo = kit ? mainPhotoFor(kit) : null;
  if (!kit || photo === null) return null;
  const at = (file: string) => `references/${kit.sheetId}/${file}`;
  const body = bodyReferenceLook(kit);
  const shown = [
    { path: at(photo.file), label: "Main photo" },
    picture,
    ...(body !== null && body.file !== photo.file && at(body.file) !== picture.path ? [{ path: at(body.file), label: "Body reference" }] : []),
  ];
  return (
    <section className="fy-lookcompare" aria-label="Compare">
      <h3>Compare</h3>
      <div className="fy-lookcompare__row">
        {shown.map((entry) => (
          <figure key={entry.label}>
            <Portrait worldSlug={worldSlug} path={entry.path} label={entry.label} radius={8} />
            <figcaption>{entry.label}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
