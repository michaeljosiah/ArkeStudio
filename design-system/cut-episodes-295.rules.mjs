// Turn 295's rules, numbered from Review status, and its closing line. Plain text: the generator
// escapes it, except <b>, <i>, <code> and [tNNN] links. `commit` is the app commit the screens were taken at.
export const rules = commit => [
  ['Review status', `17 December 2026. Drafted at the owner’s request, for approval. The owner: “From a ux perspective, can I edit just a particular episode in the timeline / cut editor?”, and, asked whether to finish the Cut by scene and add episodes to its picker: “Yes finish it”. The screens are the app’s own at ${commit}, taken from the draft that builds them; the draft waits for this turn’s approval.`],
  ['A season on one timeline', 'A series keeps its episodes on the film’s one timeline. An episode is the stretch from the first of its scenes on the timeline to the last, as a scene is the stretch of its shots [t293]. Opening one copies nothing: an edit there is the film’s, with one Undo.'],
  ['The picker', '295a. Whole film, then each episode: its first picture, <b>Episode N</b> and its title, its length and its scenes; its scenes set in under it; then any scene no episode lists. A film that is not a series lists its scenes as 293b drew them.'],
  ['An episode open', '295b. Its address is <code>?episode=</code>. The title is <b>Episode N</b>; under it, The cut (the way back), its title, its length, its scenes and where it starts. The film’s lanes are widened to its stretch and its scenes stay bands to open. <b>Watch episode</b> plays it from its top to its last frame; a trim inside it moves the scenes after it, as inside a scene (293d); Locate and Show on a clip outside it open the whole film.'],
  ['Its panel', '295b. EPISODE N and its title over the film’s settings: Length and where it starts, Scenes laid out, Shots placed, and Range: one stretch of the film, or another episode inside it. Range reads the episode as Export episode reads it, so the picker, the panel and the export agree. <b>Export episode</b> opens the Export sheet; it is off while the episode is not one stretch.'],
  ['A scene of an episode', '295c. Its episode is a second way back under the title: The cut › Episode 2.'],
  ['One episode a scene', 'A scene listed in two episodes is refused for both, with a dot on each in the picker, as Export episode refuses it today.'],
  ['The phone', 'As 293: a phone keeps the whole film, and its scene bands are labels. Reviewing an episode on a phone is a later turn.'],
  ['Copy', 'Labels, in these words: Whole film · Episode N · Watch episode · Export episode · Length · Scenes · Shots · Range · laid out · placed · one stretch of the film · another episode inside it. Nothing carries a sentence under it.'],
  ['Order and boundary', 'Rests on the Cut by scene [t293] and on Export episode finding an episode cut from takes. Built as drawn once approved; nothing is merged before.'],
];
export const next = '“an episode not yet laid out” · “two episodes interleaved” · “Export with an episode open”';
