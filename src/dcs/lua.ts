export type LuaValue = string | number | boolean | LuaTable
export type LuaTable = Map<string | number, LuaValue>

export class LuaProblem extends Error {}

const MAX_DEPTH = 50
const escapes: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', "'": "'", '\n': '\n' }

/**
 * Reads `local name = { ... } return name` or `return { ... }` as data.
 * Only literal values are accepted. Nothing in the file is ever executed.
 */
export function parseLuaData(source: string): LuaTable {
  let position = 0

  function fail(message: string): never {
    throw new LuaProblem(`Line ${source.slice(0, position).split('\n').length}: ${message}`)
  }
  function skipSpace() {
    for (;;) {
      const space = /^(?:\s+|--(?!\[=*\[)[^\n]*)/.exec(source.slice(position, position + 2000))
      if (!space) return
      position += space[0].length
    }
  }
  function take(text: string): boolean {
    skipSpace()
    if (!source.startsWith(text, position)) return false
    position += text.length
    return true
  }
  function expect(text: string) {
    if (!take(text)) fail(`expected ${text}`)
  }
  function match(pattern: RegExp): string | undefined {
    skipSpace()
    pattern.lastIndex = position
    const found = pattern.exec(source)?.[0]
    if (found !== undefined) position += found.length
    return found
  }
  const word = () => match(/[A-Za-z_]\w*/y)

  function string(): string {
    const quote = source[position++]
    let text = ''
    for (;;) {
      const char = source[position++]
      if (char === undefined || char === '\n') fail('a text value is not closed')
      if (char === quote) return text
      if (char !== '\\') {
        text += char
        continue
      }
      const digits = /^\d{1,3}/.exec(source.slice(position, position + 3))?.[0]
      // Numeric escapes are bytes, which only map directly to characters in ASCII.
      if (digits && Number(digits) < 128) {
        text += String.fromCharCode(Number(digits))
        position += digits.length
      } else {
        const escape = escapes[source[position++] ?? '']
        if (escape === undefined) fail('a text value uses an unsupported escape')
        text += escape
      }
    }
  }

  function value(depth: number): LuaValue {
    skipSpace()
    const char = source[position]
    if (char === '{') return table(depth + 1)
    if (char === '"' || char === "'") return string()
    const number = match(/-?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(?![\w.])/y)
    if (number !== undefined) return Number(number)
    const name = word()
    if (name === 'true') return true
    if (name === 'false') return false
    return fail('only plain values are supported here')
  }

  function table(depth: number): LuaTable {
    if (depth > MAX_DEPTH) fail('the data is nested too deeply')
    expect('{')
    const result: LuaTable = new Map()
    let next = 1
    while (!take('}')) {
      let key: string | number
      const start = position
      if (take('[')) {
        const found = value(depth)
        if (typeof found !== 'string' && typeof found !== 'number') fail('a key must be text or a number')
        key = found
        expect(']')
        expect('=')
      } else {
        const name = word()
        if (name !== undefined && take('=')) key = name
        else {
          position = start
          key = next++
        }
      }
      if (result.has(key)) fail(`${key} is defined twice`)
      result.set(key, value(depth))
      if (!take(',') && !take(';')) {
        expect('}')
        break
      }
    }
    return result
  }

  let first = word()
  let result: LuaTable | undefined
  let variable: string | undefined
  if (first === 'local') {
    variable = word() ?? fail('expected a name')
    expect('=')
    result = table(1)
    take(';')
    first = word()
  }
  if (first !== 'return') fail('this is not a DCS profile')
  if (variable === undefined) result = table(1)
  else if (word() !== variable) fail(`expected return ${variable}`)
  take(';')
  skipSpace()
  if (position < source.length) fail('there is unexpected content after the data')
  return result!
}
