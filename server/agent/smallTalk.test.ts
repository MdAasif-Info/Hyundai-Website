import { describe, expect, it } from 'vitest'
import { buildSmallTalkResponse, detectSmallTalk } from './smallTalk.ts'

describe('detectSmallTalk', () => {
  it.each([
    ['hi', 'greeting'],
    ['Hello there!', 'greeting'],
    ['hey HeyHyundai', 'greeting'],
    ['Good morning', 'greeting'],
    ['hi, how are you?', 'wellbeing'],
    ['thank you so much', 'thanks'],
    ['ok thanks', 'thanks'],
    ['bye!', 'farewell'],
    ['what can you do?', 'capabilities'],
    ['okay', 'acknowledgement'],
  ])('recognises "%s" as %s', (prompt, kind) => {
    expect(detectSmallTalk(prompt)).toBe(kind)
  })

  it.each(['hi, show me SUVs', 'hello can you compare tucson and santa fe', 'which cars have 7 seats', 'help me choose a trim', 'history of hyundai'])(
    'leaves vehicle requests to the planner: "%s"',
    (prompt) => {
      expect(detectSmallTalk(prompt)).toBeNull()
    },
  )

  it('answers a greeting with no UI action and starter suggestions', () => {
    const response = buildSmallTalkResponse('greeting', 'hi', 'conversation-1')

    expect(response.response).toMatch(/^Hello! How can I help you with your vehicle search today\?/)
    expect(response.ui_action).toBeNull()
    expect(response.intent).toEqual({ type: 'small_talk', query: 'hi' })
    expect(response.suggestions.length).toBeGreaterThan(2)
  })
})
