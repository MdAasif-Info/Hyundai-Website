/**
 * Change detection. Pure function: compares freshly scraped rows with what is in
 * the database (by id + content_hash) and decides what to write.
 */

export type ExistingRow = { contentHash: string | null; isActive: boolean }

export type SyncPlan<T> = {
  /** Not in the DB yet. Needs an embedding. */
  insert: T[]
  /** Content changed. Needs a new embedding. */
  update: T[]
  /** Same content but was inactive: flip is_active back on (embedding is still valid). */
  reactivate: T[]
  /** Same hash, already active: not touched. */
  unchanged: T[]
  /** Active in DB, not seen this run, inside a fully-scraped scope. */
  deactivate: string[]
}

export const planSync = <T extends { id: string; contentHash: string }>(
  incoming: T[],
  existing: Map<string, ExistingRow>,
  options: {
    /** Only ids for which this returns true may be deactivated. */
    canDeactivate: (id: string) => boolean
    /** Seen on the site but not scraped successfully; never deactivated. */
    protectedIds?: Iterable<string>
  },
): SyncPlan<T> => {
  const plan: SyncPlan<T> = { insert: [], update: [], reactivate: [], unchanged: [], deactivate: [] }
  const seen = new Set<string>(options.protectedIds ?? [])

  for (const row of incoming) {
    seen.add(row.id)
    const current = existing.get(row.id)
    if (!current) plan.insert.push(row)
    else if (current.contentHash !== row.contentHash) plan.update.push(row)
    else if (!current.isActive) plan.reactivate.push(row)
    else plan.unchanged.push(row)
  }

  for (const [id, row] of existing) {
    if (row.isActive && !seen.has(id) && options.canDeactivate(id)) {
      plan.deactivate.push(id)
    }
  }

  return plan
}
