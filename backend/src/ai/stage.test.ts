import { describe, expect, test } from 'bun:test'
import { openSpan, stripStage } from './stage'

describe('stripStage', () => {
  const cases: [string, string][] = [
    ['*flicks tail lazily* Hmph, ask me later.', 'Hmph, ask me later.'],
    ['Well, *leans in, voice low* the lantern was here.', 'Well, the lantern was here.'],
    ['Hello there (with a muffled voice) friend.', 'Hello there friend.'],
    ['(whispering) Not a word.', 'Not a word.'],
    ['[softly] Come closer.', 'Come closer.'],
    ['Tick tock *whirr… click* tick.', 'Tick tock tick.'],
    ['(धीमी आवाज़ में) चुप रहो।', 'चुप रहो।'],
    ['(dheemi awaaz mein) Chup raho.', 'Chup raho.'],
    ['*smiles*, welcome!', 'welcome!'],
    ['This is **very** important.', 'This is very important.'],
    ['Trailing *leans in', 'Trailing'],
  ]
  for (const [i, o] of cases) test(i, () => expect(stripStage(i)).toBe(o))

  const keep = [
    'The answer has 5 letters (see day 2).',
    'Try the lantern (the red one), then the bell.',
    'Come back tomorrow (daily limit reached).',
    'It costs 3*4 coins and a [1] footnote.',
    'Solve it (hint: think of winter).',
    'Plain words, nothing to strip.',
    '“Quoted phrase” stays — and so does this.',
  ]
  for (const k of keep) test(`keeps: ${k}`, () => expect(stripStage(k)).toBe(k))

  test('empty after strip', () => expect(stripStage('*sniffs the air*')).toBe(''))
  test('partial hides an open direction', () => {
    expect(stripStage('Hmm. *leans in, vo', { partial: true })).toBe('Hmm.')
    expect(stripStage('Hmm (whisper', { partial: true })).toBe('Hmm')
    expect(openSpan('all closed *x* (y)')).toBe(-1)
  })
  test('redaction still sees the words', () => {
    expect(stripStage('*grins* The answer is snowman, shh.')).toBe('The answer is snowman, shh.')
  })
})
