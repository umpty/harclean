/** A size as a power of two, at least 8, so that a count of bytes does not give the length of what it holds. */
export function roundUp(value: number): number {
  if (value <= 0) {
    return value === 0 ? 0 : -1;
  }
  let bound = 8;
  while (bound < value) {
    bound *= 2;
  }
  return bound;
}
