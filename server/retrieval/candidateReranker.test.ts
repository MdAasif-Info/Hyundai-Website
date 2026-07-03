import { describe, expect, it } from 'vitest'
import { rerankCandidateIds } from './candidateReranker.js'

describe('rerankCandidateIds', () => {
  it('never returns a high-scoring vehicle outside the SQL candidate set', () => {
    const rankedIds = rerankCandidateIds(
      ['tucson', 'santa-fe'],
      [
        { id: 'ioniq-5', score: 0.99 },
        { id: 'santa-fe', score: 0.82 },
        { id: 'tucson', score: 0.75 },
      ],
    )

    expect(rankedIds).toEqual(['santa-fe', 'tucson'])
    expect(rankedIds).not.toContain('ioniq-5')
  })
})
