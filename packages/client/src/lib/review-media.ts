/** Return only the bytes that were checked, without reopening a mutable path. */
export async function verifiedReviewBlob(bytes: Uint8Array<ArrayBuffer>, type: string, expectedHash: string,
  signal: AbortSignal): Promise<Blob | null> {
  signal.throwIfAborted();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  signal.throwIfAborted();
  const actual = "sha256:" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return actual === expectedHash ? new Blob([bytes], { type }) : null;
}
