import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { field, hasField, optionalField } from '../src/field.js'

type Traps = string[]

/** A proxy over `target` that logs each trap it is asked, and forwards it */
function logged(target: object, log: Traps, answers: { get?: (name: PropertyKey) => unknown } = {}): object {
  return new Proxy(target, {
    get(t, name, receiver) {
      log.push(`get ${String(name)}`)
      return answers.get !== undefined ? answers.get(name) : Reflect.get(t, name, receiver)
    },
    getOwnPropertyDescriptor(t, name) {
      log.push(`getOwnPropertyDescriptor ${String(name)}`)
      return Reflect.getOwnPropertyDescriptor(t, name)
    },
    getPrototypeOf(t) {
      log.push('getPrototypeOf')
      return Reflect.getPrototypeOf(t)
    },
    has(t, name) {
      log.push(`has ${String(name)}`)
      return Reflect.has(t, name)
    },
  })
}

/**
 * Run `read` while Object.prototype holds `name`, given as `descriptor`, and remove it in
 * finally, so nothing but the read runs while it is there
 */
function whileHeld<T>(name: string, descriptor: PropertyDescriptor, read: () => T): T {
  const prototype = Object.prototype as Record<string, unknown>
  // A descriptor of no prototype, so that a field Object.prototype already holds is not read as part of it
  Object.defineProperty(prototype, name, Object.assign(Object.create(null) as PropertyDescriptor, { configurable: true }, descriptor))
  try {
    return read()
  } finally {
    delete prototype[name]
  }
}

const NAME = 'heldName'
const VALUES: Array<[string, unknown]> = [['true', true], ['a number', 0], ['a string', 'held'], ['an object', { min: 0 }], ['a function', () => 1], ['false', false]]
const data = (value: unknown): PropertyDescriptor => ({ value, enumerable: true, writable: true })

describe('field, where Object.prototype holds no field by that name', () => {
  it('reads an own field', () => {
    expect(field({ [NAME]: 1 }, NAME)).toBe(1)
  })

  it('reads a field from the caller\'s own prototype', () => {
    expect(field(Object.create({ [NAME]: 2 }), NAME)).toBe(2)
  })

  it('calls a getter once, with the object read as its receiver', () => {
    const receivers: unknown[] = []
    const parent = { get [NAME]() { receivers.push(this); return 3 } }
    const child = Object.create(parent) as object

    expect(field(child, NAME)).toBe(3)
    expect(receivers).toEqual([child])
  })

  it('reads a field left out as undefined', () => {
    expect(field({}, NAME)).toBeUndefined()
    expect(field(Object.create(null) as object, NAME)).toBeUndefined()
  })

  it('reads a primitive as value[name] does', () => {
    expect(field('abc', 'length')).toBe(3)
    expect(field(5, NAME)).toBeUndefined()
  })

  it('throws on null and undefined, as value[name] does', () => {
    expect(() => field(null, NAME)).toThrow(TypeError)
    expect(() => field(undefined, NAME)).toThrow(TypeError)
  })

  it('asks a proxy exactly what value[name] asks it', () => {
    const viaField: Traps = []
    const viaRead: Traps = []
    const answers = { get: () => 'answer' }

    expect(field(logged({}, viaField, answers), NAME)).toBe('answer')
    expect((logged({}, viaRead, answers) as Record<string, unknown>)[NAME]).toBe('answer')
    expect(viaField).toEqual(viaRead)
  })
})

describe('field, while Object.prototype holds a field by that name', () => {
  it.each(VALUES)('reads a field left out as undefined, when it holds %s', (_what, value) => {
    expect(whileHeld(NAME, data(value), () => field({}, NAME))).toBeUndefined()
  })

  it.each(VALUES)('reads an own field, when it holds %s', (_what, value) => {
    expect(whileHeld(NAME, data(value), () => field({ [NAME]: 'own' }, NAME))).toBe('own')
  })

  it('reads an own field holding the same value as Object.prototype', () => {
    const shared = { min: 0 }

    expect(whileHeld(NAME, data(shared), () => field({ [NAME]: shared }, NAME))).toBe(shared)
  })

  it('reads an own field holding undefined as undefined', () => {
    expect(whileHeld(NAME, data('held'), () => field({ [NAME]: undefined }, NAME))).toBeUndefined()
  })

  it('reads a field from the caller\'s own prototype', () => {
    expect(whileHeld(NAME, data('held'), () => field(Object.create({ [NAME]: 'defaults' }), NAME))).toBe('defaults')
  })

  it('reads a field left out of a deeper chain as undefined', () => {
    const chain = Object.create(Object.create({ other: 1 })) as object

    expect(whileHeld(NAME, data('held'), () => field(chain, NAME))).toBeUndefined()
  })

  it('calls a getter in the caller\'s chain once, with the object read as its receiver', () => {
    const receivers: unknown[] = []
    const parent = { get [NAME]() { receivers.push(this); return 'got' } }
    const child = Object.create(parent) as object

    expect(whileHeld(NAME, data('held'), () => field(child, NAME))).toBe('got')
    expect(receivers).toEqual([child])
  })

  it('never calls an accessor Object.prototype holds, and reads the field as left out', () => {
    let calls = 0
    const accessor: PropertyDescriptor = { get() { calls++; return 'from the accessor' }, enumerable: false }

    expect(whileHeld(NAME, accessor, () => field({}, NAME))).toBeUndefined()
    expect(calls).toBe(0)
  })

  it('never calls an accessor Object.prototype holds while it also holds a field named value', () => {
    let calls = 0
    const accessor: PropertyDescriptor = { get() { calls++; return 'from the accessor' }, enumerable: false }

    expect(whileHeld('value', data('held'), () => whileHeld(NAME, accessor, () => field({}, NAME)))).toBeUndefined()
    expect(calls).toBe(0)
  })

  it('keeps the answer of a proxy that answers through get alone', () => {
    const log: Traps = []

    expect(whileHeld(NAME, data('held'), () => field(logged({}, log, { get: () => 'answer' }), NAME))).toBe('answer')
  })

  it('reads a proxy that forwards to an object without the field as leaving it out', () => {
    const log: Traps = []

    expect(whileHeld(NAME, data('held'), () => field(logged({}, log), NAME))).toBeUndefined()
  })

  it('reads a proxy whose target holds the field as that field', () => {
    const log: Traps = []

    expect(whileHeld(NAME, data('held'), () => field(logged({ [NAME]: 'target' }, log), NAME))).toBe('target')
  })

  it('reads a primitive\'s field left out as undefined', () => {
    expect(whileHeld(NAME, data('held'), () => field('abc', NAME))).toBeUndefined()
    expect(whileHeld(NAME, data('held'), () => field(5, NAME))).toBeUndefined()
  })

  it('reads an object from another realm, whose chain ends at that realm\'s Object.prototype', () => {
    const foreign = runInNewContext('({ own: 1 })') as object

    expect(whileHeld(NAME, data('held'), () => field(foreign, NAME))).toBeUndefined()
    expect(whileHeld(NAME, data('held'), () => field(foreign, 'own'))).toBe(1)
  })

  it('still throws on null and undefined', () => {
    expect(() => whileHeld(NAME, data('held'), () => field(null, NAME))).toThrow(TypeError)
    expect(() => whileHeld(NAME, data('held'), () => field(undefined, NAME))).toThrow(TypeError)
  })

  it('leaves Object.prototype as it was', () => {
    whileHeld(NAME, data('held'), () => field({}, NAME))

    expect(Object.hasOwn(Object.prototype, NAME)).toBe(false)
  })
})

describe('field, while Object.prototype holds a field it can take off for the read', () => {
  it('keeps the answer of a proxy that answers through get alone, even where it is the held value', () => {
    const log: Traps = []

    expect(whileHeld(NAME, data(true), () => field(logged({}, log, { get: () => true }), NAME))).toBe(true)
  })

  it('reads a held object as left out through a proxy that wraps what it returns', () => {
    const held = { min: 0 }
    const wraps = (target: object): object => new Proxy(target, {
      get(t, name, receiver) {
        const found: unknown = Reflect.get(t, name, receiver)
        return typeof found === 'object' && found !== null ? wraps(found) : found
      },
    })

    expect(whileHeld(NAME, data(held), () => field(wraps({}), NAME))).toBeUndefined()
    expect(whileHeld(NAME, data(held), () => field(wraps({ [NAME]: { min: 1 } }), NAME))).toEqual({ min: 1 })
  })

  it('asks a proxy exactly what value[name] asks it with nothing held', () => {
    const held: Traps = []
    const clean: Traps = []
    const answers = { get: () => 'answer' }

    whileHeld(NAME, data('held'), () => field(logged({}, held, answers), NAME))
    void (logged({}, clean, answers) as Record<string, unknown>)[NAME]
    expect(held).toEqual(clean)
  })

  it('runs a getter of the caller\'s while Object.prototype does not hold the field', () => {
    const seen: boolean[] = []
    const value = { get [NAME]() { seen.push(Object.hasOwn(Object.prototype, NAME)); return 'own' } }

    expect(whileHeld(NAME, data('held'), () => field(value, NAME))).toBe('own')
    expect(seen).toEqual([false])
  })

  it('puts the held field back as it was, after a read that throws', () => {
    const getter = () => 'from the accessor'
    const prototype = Object.prototype as Record<string, unknown>
    const throwing = { get [NAME]() { throw new Error('the read throws') } }
    for (const descriptor of [data('held'), { value: 'read only', enumerable: false, writable: false }, { get: getter, enumerable: true }]) {
      // Read while held, and asserted once the field is gone
      const seen = whileHeld(NAME, descriptor, () => {
        const before = Object.getOwnPropertyDescriptor(prototype, NAME)
        let thrown: unknown
        try {
          field(throwing, NAME)
        } catch (error) {
          thrown = error
        }
        return { before, thrown, after: Object.getOwnPropertyDescriptor(prototype, NAME), leftOut: field({}, NAME) }
      })
      expect((seen.thrown as Error).message).toBe('the read throws')
      expect(seen.leftOut).toBeUndefined()
      expect(seen.after).toEqual(seen.before)
    }
  })

  it('puts an accessor back as it was while Object.prototype also holds a field named value', () => {
    const getter = () => 'from the accessor'
    const prototype = Object.prototype as Record<string, unknown>
    const seen = whileHeld('value', data('held'), () => whileHeld(NAME, { get: getter, enumerable: false }, () => {
      const before = Object.getOwnPropertyDescriptor(prototype, NAME)
      const read = field({}, NAME)
      return { before, read, after: Object.getOwnPropertyDescriptor(prototype, NAME) }
    }))

    expect(seen.read).toBeUndefined()
    expect(seen.after).toEqual(seen.before)
  })

  it('finds a field through a has trap, as name in value does', () => {
    const answering = new Proxy({}, { has: (_t, name) => name === NAME })

    expect(whileHeld(NAME, data('held'), () => hasField(answering, NAME))).toBe(true)
  })
})

describe('field, on a built-in field of Object.prototype', () => {
  /** Run `read` while Object.prototype's own `name` is `descriptor`, and put the original back after */
  function whileReplaced<T>(name: string, descriptor: PropertyDescriptor, read: () => T): T {
    const original = Object.getOwnPropertyDescriptor(Object.prototype, name)!
    Object.defineProperty(Object.prototype, name, Object.assign(Object.create(null) as PropertyDescriptor, { configurable: true }, descriptor))
    try {
      return read()
    } finally {
      Object.defineProperty(Object.prototype, name, original)
    }
  }

  it('reads one the platform holds as value[name] and name in value do', () => {
    expect(field({}, 'toString')).toBe(Object.prototype.toString)
    expect(field({}, '__proto__')).toBe(Object.prototype)
    expect(field(Object.create(null) as object, 'toString')).toBeUndefined()
    expect(hasField({}, 'valueOf')).toBe(true)
  })

  it('reads one replaced by a value that is not a function as a field held there', () => {
    expect(whileReplaced('toString', data('held'), () => field({}, 'toString'))).toBeUndefined()
    expect(whileReplaced('toString', data('held'), () => field({ toString: 1 }, 'toString'))).toBe(1)
    expect(whileReplaced('valueOf', data('held'), () => hasField({}, 'valueOf'))).toBe(false)
    expect(Object.prototype.toString.call([])).toBe('[object Array]')
  })
})

// These fields cannot be taken off Object.prototype, so they stay on it for the rest of this file:
// no other test reads these names
describe('field, while Object.prototype holds a field it cannot take off', () => {
  const FIXED = 'heldFieldNotConfigurable'
  const FIXED_NAN = 'heldNaNNotConfigurable'
  Object.defineProperty(Object.prototype, FIXED, { value: 'held', configurable: false, enumerable: false, writable: false })
  Object.defineProperty(Object.prototype, FIXED_NAN, { value: Number.NaN, configurable: false, enumerable: false, writable: false })

  it('reads past it to the first object in the value\'s own chain that holds the field', () => {
    expect(field({}, FIXED)).toBeUndefined()
    expect(field({ [FIXED]: 'own' }, FIXED)).toBe('own')
    expect(field(Object.create({ [FIXED]: 'defaults' }), FIXED)).toBe('defaults')
    expect(hasField({}, FIXED)).toBe(false)
  })

  it('keeps the answer of a proxy that answers through get alone, unless it is the held value', () => {
    expect(field(new Proxy({}, { get: () => 'other' }), FIXED)).toBe('other')
    expect(field(new Proxy({}, { get: () => 'held' }), FIXED)).toBeUndefined()
    expect(field(new Proxy({}, { get: () => Number.NaN }), FIXED_NAN)).toBeUndefined()
  })

  it('stops at a chain a proxy reports as coming back on itself', () => {
    // It gives up after a thousand steps, so a walk that does not stop fails here rather than hang
    let steps = 0
    const looping: object = new Proxy({}, {
      getPrototypeOf: () => {
        if (++steps > 1_000) throw new Error('the walk did not stop')
        return looping
      },
    })

    expect(() => field(looping, FIXED)).not.toThrow()
    expect(() => hasField(looping, FIXED)).not.toThrow()
    expect(field(looping, FIXED)).toBeUndefined()
  })
})

// Object.prototype cannot be made extensible again, so these run in a process of their own,
// where Node strips the types from src/field.ts itself (from 22.18 and 23.6)
const FIELD_URL = pathToFileURL(new URL('../src/field.ts', import.meta.url).pathname).href
const inOwnProcess = (body: string): unknown => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
  import { field, hasField } from ${JSON.stringify(FIELD_URL)}
  Object.defineProperty(Object.prototype, 'held', { value: 'held', configurable: true, writable: true, enumerable: true })
  ${body}
`], { encoding: 'utf8' })) as unknown

describe.runIf((process.features as { typescript?: unknown }).typescript !== undefined)('field, where Object.prototype cannot be extended', () => {
  it('reads past a field Object.prototype holds', () => {
    expect(inOwnProcess(`
      Object.preventExtensions(Object.prototype)
      process.stdout.write(JSON.stringify([field({}, 'held') === undefined, field({ held: 'own' }, 'held'), hasField({}, 'held'), Object.hasOwn(Object.prototype, 'held')]))
    `)).toEqual([true, 'own', false, true])
  })

  it('leaves the field off where the read itself makes Object.prototype fixed', () => {
    expect(inOwnProcess(`
      const read = field({ get held() { Object.preventExtensions(Object.prototype); return 'own' } }, 'held')
      process.stdout.write(JSON.stringify([read, Object.hasOwn(Object.prototype, 'held')]))
    `)).toEqual(['own', false])
  })
})

describe('optionalField', () => {
  it('reads null and undefined as undefined, as value?.[name] does', () => {
    expect(() => optionalField(null, NAME)).not.toThrow()
    expect(() => optionalField(undefined, NAME)).not.toThrow()
    expect(optionalField(null, NAME)).toBeUndefined()
    expect(optionalField(undefined, NAME)).toBeUndefined()
    expect(whileHeld(NAME, data('held'), () => optionalField(undefined, NAME))).toBeUndefined()
  })

  it('asks a proxy exactly what value?.[name] asks it', () => {
    const viaField: Traps = []
    const viaRead: Traps = []
    const answers = { get: () => 'answer' }

    expect(optionalField(logged({}, viaField, answers), NAME)).toBe('answer')
    expect((logged({}, viaRead, answers) as Record<string, unknown> | undefined)?.[NAME]).toBe('answer')
    expect(viaField).toEqual(viaRead)
  })

  it('reads anything else as field does', () => {
    expect(optionalField({ [NAME]: 1 }, NAME)).toBe(1)
    expect(whileHeld(NAME, data('held'), () => optionalField({}, NAME))).toBeUndefined()
    expect(whileHeld(NAME, data('held'), () => optionalField(Object.create({ [NAME]: 2 }), NAME))).toBe(2)
  })
})

describe('hasField', () => {
  it('finds an own field, one holding undefined, and one in the caller\'s own prototype', () => {
    expect(hasField({ [NAME]: 1 }, NAME)).toBe(true)
    expect(hasField({ [NAME]: undefined }, NAME)).toBe(true)
    expect(hasField(Object.create({ [NAME]: 1 }) as object, NAME)).toBe(true)
    expect(hasField({}, NAME)).toBe(false)
  })

  it('asks a proxy exactly what `in` asks it', () => {
    const viaField: Traps = []
    const viaIn: Traps = []

    expect(hasField(logged({ [NAME]: 1 }, viaField), NAME)).toBe(true)
    expect(NAME in logged({ [NAME]: 1 }, viaIn)).toBe(true)
    expect(viaField).toEqual(viaIn)
  })

  it.each(VALUES)('does not find a field Object.prototype holds as %s', (_what, value) => {
    expect(whileHeld(NAME, data(value), () => hasField({}, NAME))).toBe(false)
  })

  it('finds own and inherited fields while Object.prototype holds one by that name', () => {
    expect(whileHeld(NAME, data('held'), () => hasField({ [NAME]: undefined }, NAME))).toBe(true)
    expect(whileHeld(NAME, data('held'), () => hasField(Object.create({ [NAME]: 1 }) as object, NAME))).toBe(true)
  })
})
