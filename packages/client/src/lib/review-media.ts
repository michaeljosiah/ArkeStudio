export async function reviewMediaHash(bytes: Uint8Array<ArrayBuffer>, signal: AbortSignal) {
  signal.throwIfAborted();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  signal.throwIfAborted();
  return "sha256:" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Return only the bytes that were checked, without reopening a mutable path. */
export async function verifiedReviewBlob(bytes: Uint8Array<ArrayBuffer>, type: string, expectedHash: string,
  signal: AbortSignal): Promise<Blob | null> {
  const actual = await reviewMediaHash(bytes, signal);
  return actual === expectedHash ? new Blob([bytes], { type }) : null;
}
