import { expect, test } from 'vitest'
import { formatCombo, parseCombos, sameCombos, shortDeviceName } from '../../src/dcs/combos.ts'
import { parseLuaData } from '../../src/dcs/lua.ts'
import { findMismatches } from '../../src/dcs/match.ts'
import { parseProfile } from '../../src/dcs/profile.ts'
import { parseReport } from '../../src/dcs/report.ts'
import { ids, keyboardReport, report, stick, stickProfile, stickReport, throttleReport } from '../support/dcs-samples.ts'

test.each([
  ['', []],
  ['JOY_BTN12', ['JOY_BTN12']],
  ['LShift - 1; V', ['LShift + 1', 'V']],
  ['RAlt - RCtrl - RShift - Num-', ['RAlt + RCtrl + RShift + Num-']],
  ['RShift - -', ['RShift + -']],
  ['-', ['-']],
  [';', [';']],
  ['LAlt - ;; V; ;', ['LAlt + ;', 'V', ';']],
])('reads the combinations in "%s"', (cell, expected) => {
  expect(parseCombos(cell).map(formatCombo)).toEqual(expected)
})

test('modifier order does not matter, but modifiers do', () => {
  const both = { key: 'A', modifiers: ['LShift', 'LCtrl'] }
  expect(sameCombos([both], [{ key: 'A', modifiers: ['LCtrl', 'LShift'] }])).toBe(true)
  expect(sameCombos([both], [{ key: 'A', modifiers: ['LCtrl'] }])).toBe(false)
})

test('shortens device headings without losing plain names', () => {
  expect(shortDeviceName(stick)).toBe('Example Stick')
  expect(shortDeviceName('Keyboard')).toBe('Keyboard')
})

test('reads a report literally', () => {
  const { device, rows, warnings } = parseReport(stickReport())
  expect(device).toBe(stick)
  expect(warnings).toEqual([])
  expect(rows).toHaveLength(6)
  expect(rows.find((row) => row.id === ids.lights)).toEqual({
    id: ids.lights, name: 'Lights & Signals ', kind: 'command', categories: ['Example Systems'], combos: [],
  })
  expect(rows.find((row) => row.id === ids.radio)?.categories).toEqual(['Example Radio', 'Example Radio 1'])
  expect(rows.find((row) => row.id === ids.pitch)).toMatchObject({ kind: 'axis', categories: [] })
})

test('refuses incomplete reports instead of dropping rows', () => {
  expect(() => parseReport(stickReport().replace(`<td>${ids.beacon}</td>`, ''))).toThrow('1 of 6 rows')
  expect(() => parseReport(stickReport().replace(stick, ''))).toThrow('does not name its device')
  expect(() => parseReport(report('Example', {}, []))).toThrow('no commands')
})

test('reads Lua values as data', () => {
  const data = parseLuaData('-- note\nlocal d = { a = -1.5e2, ["b\\\\\\"c"] = \'x\', [3] = true, "first", { }, } return d')
  expect([...data]).toEqual([['a', -150], ['b\\"c', 'x'], [3, true], [1, 'first'], [2, new Map()]])
  expect(parseLuaData('return {}').size).toBe(0)
})

test.each([
  ['os.execute("x") return {}', 'not a DCS profile'],
  ['local d = { a = os.time() } return d', 'only plain values'],
  ['local d = { a = 1 .. 2 } return d', 'expected }'],
  ['local d = {} return other', 'expected return d'],
  ['return {} print("x")', 'unexpected content'],
  ['return { a = 1, a = 2 }', 'defined twice'],
  ['return { "open }', 'not closed'],
  [`return ${'{'.repeat(60)}${'}'.repeat(60)}`, 'nested too deeply'],
])('refuses %s', (source, message) => {
  expect(() => parseLuaData(source)).toThrow(message)
})

test('reads changes, removals and tuning, keeping unspecified settings unspecified', () => {
  const { entries, unsupported } = parseProfile(stickProfile)
  expect(unsupported).toEqual([])
  expect(entries.find((entry) => entry.action === ids.flaps)).toEqual({
    action: ids.flaps, name: 'Flaps Toggle', kind: 'command',
    added: [{ key: 'JOY_BTN1' }, { key: 'JOY_BTN2' }], changed: [], removed: [{ key: 'JOY_BTN3' }],
  })
  expect(entries.find((entry) => entry.action === ids.pitch)?.changed[0]?.filter).toMatchObject({ curvature: [0.25], exampleFutureField: 3 })
})

test('lists unknown parts and refuses modifiers it cannot read', () => {
  const profile = (item: string) => `return { extra = 1, keyDiffs = { d1 = { name = "Example", odd = 2, added = { { ${item} } } } } }`
  expect(parseProfile(profile('key = "A", hold = true')).unsupported).toEqual(['extra', 'Example · odd', 'Example · A · hold'])
  expect(parseProfile(profile('key = "A", reformers = { "Example Shift" }')).entries[0]?.added).toEqual([{ key: 'A', modifiers: ['Example Shift'] }])
  expect(() => parseProfile(profile('key = "A", reformers = { { 1 } }'))).toThrow('modifier')
  expect(() => parseProfile(profile('reformers = {}'))).toThrow('without a key')
})

test('finds contradictions but accepts inherited bindings', () => {
  const rows = (text: string) => new Map(parseReport(text).rows.map((row) => [row.id, row]))
  const { entries } = parseProfile(stickProfile)
  expect(findMismatches(entries, rows(stickReport()))).toEqual([])
  expect(findMismatches(entries, rows(throttleReport())).join()).toContain('JOY_BTN1 in the profile but not in the report')
  expect(findMismatches(entries, rows(keyboardReport()))).not.toEqual([])
  const stillBound = rows(stickReport().replace('JOY_BTN1; JOY_BTN2', 'JOY_BTN1; JOY_BTN2; JOY_BTN3'))
  expect(findMismatches(entries, stillBound)).toEqual([expect.stringContaining('no longer uses JOY_BTN3')])
})
