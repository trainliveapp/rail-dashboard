import test from 'node:test'
import assert from 'node:assert/strict'
import { getChatMentionQuery, getChatMentionSegments } from '../src/lib/chatMentions.js'

const participants = [
  { handle: 'RailFox42', colorToken: 'blue' },
  { handle: 'MetroOwl19', colorToken: 'violet' },
]

test('mention search matches a partial handle at the caret only', () => {
  assert.deepEqual(getChatMentionQuery('hello @rail', 11), { query: 'rail', start: 6 })
  assert.deepEqual(getChatMentionQuery('hello, @rail', 12), { query: 'rail', start: 7 })
  assert.deepEqual(getChatMentionQuery('@', 1), { query: '', start: 0 })
  assert.equal(getChatMentionQuery('email@example.com', 17), null)
  assert.equal(getChatMentionQuery('hello @rail extra', 17), null)
})

test('mentions resolve current participants case-insensitively and preserve unmatched text', () => {
  assert.deepEqual(
    getChatMentionSegments('Hi @railfox42, @nobody and <img src=x>', participants),
    [
      { type: 'text', value: 'Hi ' },
      { type: 'mention', value: '@railfox42', handle: 'RailFox42', colorToken: 'blue' },
      { type: 'text', value: ', @nobody and <img src=x>' },
    ]
  )
})

test('mention parser leaves email addresses and partial handles as plain text', () => {
  assert.deepEqual(
    getChatMentionSegments('mail me@RailFox42 or @RailFox', participants),
    [{ type: 'text', value: 'mail me@RailFox42 or @RailFox' }]
  )
})
