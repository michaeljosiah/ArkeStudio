/** SPEC-069 §3.1. The ids also address the original two-speaker timing test. */
export function supperScene(cut: 72 | 66) {
  return {
    fps: 24, lengths: [cut, 120 - cut, 36, 72],
    cues: [["ade", 12, 108], ["click", 144, 145], ["ife", 162, 222]] as const,
    shots: [
      ["Supper", "A lamp between two bowls. Mira leans forward. Niko rests his hand on the open letter box."],
      ["The listener", "Stay on Niko while Mira finishes. His gaze drops to the box. Hold the silence."],
      ["The latch", "Only his hand and the red letter box. His fingers press the brass latch shut."],
      ["The answer", "Niko looks up to his left. Wait six frames before his answer. Hold the look."],
    ],
    lines: [
      { speaker: "mira", name: "Mira", voice: "af_bella", shot: 0, cue: 0, text: "Niko, did my letter arrive this morning?" },
      { speaker: "niko", name: "Niko", voice: "am_michael", shot: 3, cue: 2, text: "It came just before supper." },
    ],
  };
}
