/** Finds a number whose SHA-256 with the server's token starts with `difficulty` zero bits. */
export async function solveChallenge(token: string, difficulty: number): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Open the shop over HTTPS to sign in.');
  if (!(difficulty >= 1 && difficulty <= 24)) throw new Error('Could not verify this sign-in. Please try again.');
  const encoder = new TextEncoder(), batch = 512;
  for (let start = 0; start < 2 ** 28; start += batch) {
    const digests = await Promise.all(Array.from({ length: batch }, (_, index) =>
      crypto.subtle.digest('SHA-256', encoder.encode(token + ':' + (start + index)))));
    const found = digests.findIndex(digest => new DataView(digest).getUint32(0) >>> (32 - difficulty) === 0);
    if (found >= 0) return String(start + found);
  }
  throw new Error('Could not verify this sign-in. Please try again.');
}
