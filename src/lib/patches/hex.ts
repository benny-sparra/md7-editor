/** Parses a string of hex byte pairs, as the generated `factory-sources.ts` stores them. */
export function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16))
}
