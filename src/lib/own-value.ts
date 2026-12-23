/**
 * `record[key]` for a key that comes from a file, such as a slot's file name: one like
 * `constructor` finds nothing, not what every object inherits.
 */
export const ownValue = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined
