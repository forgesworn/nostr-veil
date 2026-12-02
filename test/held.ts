// Shared by the tests of fields left out: runs a call while Object.prototype holds a field,
// and finds any read in src/ that reaches Object.prototype.
import ts from 'typescript'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))

/** What a call gives, as JSON, or the error it throws */
export type Outcome = { gives: string } | { throws: string }

function named(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : `throws ${String(error)}`
}

function written(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v)) ?? 'undefined'
}

export function outcome(run: () => unknown): Outcome {
  try {
    return { gives: written(run()) }
  } catch (error) {
    return { throws: named(error) }
  }
}

export async function outcomeAsync(run: () => Promise<unknown>): Promise<Outcome> {
  try {
    return { gives: written(await run()) }
  } catch (error) {
    return { throws: named(error) }
  }
}

const prototype = Object.prototype as Record<string, unknown>

function hold(name: string, value: unknown): void {
  if (Object.hasOwn(prototype, name)) throw new Error(`Object.prototype already holds ${name}`)
  // As an ordinary assignment makes it, which a merge of parsed JSON does
  Object.defineProperty(prototype, name, { value, enumerable: true, writable: true, configurable: true })
}

function release(name: string): void {
  delete prototype[name]
  if (Object.hasOwn(prototype, name)) throw new Error(`Object.prototype still holds ${name}`)
}

/**
 * What a call gives while Object.prototype holds `name` = `value`. The inputs are made
 * before, and the outcome is read after the field is gone, so the call alone runs while it is there.
 */
export function outcomeWhileHeld(name: string, value: unknown, run: () => unknown): Outcome {
  hold(name, value)
  let result: unknown
  let thrown: { error: unknown } | undefined
  try {
    result = run()
  } catch (error) {
    thrown = { error }
  } finally {
    release(name)
  }
  return thrown === undefined ? { gives: written(result) } : { throws: named(thrown.error) }
}

export async function outcomeWhileHeldAsync(name: string, value: unknown, run: () => Promise<unknown>): Promise<Outcome> {
  hold(name, value)
  let result: unknown
  let thrown: { error: unknown } | undefined
  try {
    result = await run()
  } catch (error) {
    thrown = { error }
  } finally {
    release(name)
  }
  return thrown === undefined ? { gives: written(result) } : { throws: named(thrown.error) }
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : entry.name.endsWith('.ts') ? [join(dir, entry.name)] : [])
}

// Fields of a property descriptor, which defineProperty reads through the prototype, and
// names a promise or a constructor is read through
const UNHELD = new Set(['configurable', 'enumerable', 'get', 'set', 'value', 'writable', 'then', 'prototype'])

/** Every name src/ reads by name: x.name, x?.name, x['name'], { name } = x and 'name' in x */
export const SOURCE_NAMES: readonly string[] = (() => {
  const names = new Set<string>()
  for (const file of sourceFiles(SRC)) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, true)
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && !(ts.isCallExpression(node.parent) && node.parent.expression === node)) names.add(node.name.text)
      else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) names.add(node.argumentExpression.text)
      else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) names.add((node.propertyName ?? node.name).getText(source))
      else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword && ts.isStringLiteralLike(node.left)) names.add(node.left.text)
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return [...names].filter(name => !UNHELD.has(name) && !Object.hasOwn(prototype, name) && !name.startsWith('#')).sort()
})()

/** The first frame below the accessor, as file:line, where it is in src/ */
function sourceFrame(stack: string): string | undefined {
  for (const line of stack.split('\n').slice(2)) {
    const at = /\(?(?:file:\/\/)?(\/[^():]+):(\d+):\d+\)?\s*$/.exec(line)
    if (at === null) continue
    return at[1].startsWith(SRC) ? `${at[1].slice(SRC.length)}:${at[2]}` : undefined
  }
  return undefined
}

/**
 * Every read in src/ that reaches Object.prototype while `run` runs, as `name at file:line`.
 * Object.prototype holds an accessor for each name in SOURCE_NAMES, which reads as undefined,
 * as a field left out does, and whose setter puts the field on the object it is set on.
 */
export async function readsThroughPrototype(run: () => unknown): Promise<string[]> {
  const found = new Set<string>()
  let recording = true
  const limit = Error.stackTraceLimit
  for (const name of SOURCE_NAMES) {
    Object.defineProperty(prototype, name, {
      configurable: true,
      enumerable: false,
      get() {
        if (!recording) return undefined
        recording = false
        try {
          Error.stackTraceLimit = 50
          const at = sourceFrame(new Error().stack ?? '')
          if (at !== undefined) found.add(`${name} at ${at}`)
        } finally {
          Error.stackTraceLimit = limit
          recording = true
        }
        return undefined
      },
      set(this: object, value: unknown) {
        Object.defineProperty(this, name, { value, writable: true, enumerable: true, configurable: true })
      },
    })
  }
  try {
    await run()
  } catch {
    // What it gives is not the question here
  } finally {
    recording = false
    for (const name of SOURCE_NAMES) delete prototype[name]
  }
  for (const name of SOURCE_NAMES) if (Object.hasOwn(prototype, name)) throw new Error(`Object.prototype still holds ${name}`)
  return [...found].sort()
}
