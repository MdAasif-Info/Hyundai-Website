export type SemanticResult = {
  id: string
  score: number
}

export const rerankCandidateIds = (sqlResults: string[], semanticResults: SemanticResult[]) => {
  const allowedIds = new Set(sqlResults)
  const seenIds = new Set<string>()

  return semanticResults
    .filter((result) => allowedIds.has(result.id))
    .sort((left, right) => right.score - left.score)
    .flatMap((result) => {
      if (seenIds.has(result.id)) {
        return []
      }

      seenIds.add(result.id)
      return [result.id]
    })
}
