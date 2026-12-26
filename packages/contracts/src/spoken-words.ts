/** Words as compared: one case, apostrophes kept inside a word, everything that is not a letter or a digit dropped. */
export function spokenWords(text: string): string[] {
  return text.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").split(/[^\p{L}\p{N}']+/u)
    .map(word => word.replace(/^'+|'+$/g, "")).filter(Boolean);
}

/** The longest in-order run of the line's words in what was heard, as pairs of indices (line, heard). */
export function matchedHeard(line: readonly string[], heard: readonly string[]): Array<{ line: number; heard: number }> {
  const width = heard.length + 1, dp = new Uint16Array((line.length + 1) * width);
  for (let i = line.length - 1; i >= 0; i--) for (let j = heard.length - 1; j >= 0; j--) {
    dp[i * width + j] = line[i] === heard[j] ? 1 + dp[(i + 1) * width + j + 1]! : Math.max(dp[(i + 1) * width + j]!, dp[i * width + j + 1]!);
  }
  const used: Array<{ line: number; heard: number }> = [];
  for (let i = 0, j = 0; i < line.length && j < heard.length;) {
    if (line[i] === heard[j]) { used.push({ line: i, heard: j }); i++; j++; }
    else if (dp[(i + 1) * width + j]! >= dp[i * width + j + 1]!) i++;
    else j++;
  }
  return used;
}
