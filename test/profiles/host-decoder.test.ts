import { describe, expect, it } from 'vitest'
import { decodePunycode } from '../../src/profiles/host.js'

describe('the name an xn-- label stands for', () => {
  // The sample strings of RFC 3492, section 7.1, and two names of the use-case pages
  it.each([
    ['egbpdaj6bu4bxfgehfvwxn', 'ليهمابتكلموشعربي؟'],
    ['ihqwcrb4cv8a8dqg056pqjye', '他们为什么不说中文'],
    ['Proprostnemluvesky-uyb24dma41a', 'Pročprostěnemluvíčesky'],
    ['4dbcagdahymbxekheh6e0a7fei0b', 'למההםפשוטלאמדבריםעברית'],
    ['n8jok5ay5dzabd5bym9f0cm5685rrjetr6pdxa', 'なぜみんな日本語を話してくれないのか'],
    ['3B-ww4c5e180e575a65lsy2b', '3年B組金八先生'],
    ['bcher-kva', 'bücher'],
    ['fa-hia', 'faß'],
    ['a-b-', 'a-b'],
  ])('decodes %s', (input, expected) => {
    expect(decodePunycode(input)).toBe(expected)
  })

  it.each(['-', '-a', 'aaaaaa?', 'zzzzzzzzzzzzzzzzzzzz', '99999999'])('does not decode %s', input => {
    expect(decodePunycode(input)).toBeUndefined()
  })
})
