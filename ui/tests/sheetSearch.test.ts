import { describe, expect, it } from 'vitest'
import { columnName, currentSheets, searchSheets } from '../src/sheetSearch'

const cmd = (id: string, params: any) => ({ syncId: '', id, params })

const board = (commands: Array<any>, name = 'Budget'): any => ({
  name,
  type: 'spreadsheet',
  spreadsheet: {
    sheetOrder: ['s1'],
    sheets: { s1: { id: 's1', name: 'Sheet1', cellData: { 0: { 0: { v: 'Header' } } } } },
  },
  commands,
})

const cells = (state: any) =>
  currentSheets(state).map(s => ({ name: s.name, cells: [...s.cells].map(([r, c]) => [r, [...c]]) }))

describe('currentSheets', () => {
  it('reads the creation snapshot', () => {
    expect(cells(board([]))).toEqual([{ name: 'Sheet1', cells: [[0, [[0, 'Header']]]] }])
  })

  it('keeps a value when only the style changes, and deletes on null', () => {
    const state = board([
      cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 1: { 0: { v: 42 } } } }),
      cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 1: { 0: { s: 'bold' } } } }),
      cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 0: { 0: null } } }),
    ])
    expect(cells(state)).toEqual([{ name: 'Sheet1', cells: [[1, [[0, '42']]]] }])
  })

  it('shifts cells for inserted, removed and moved rows and columns', () => {
    const state = board([
      cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 2: { 1: { v: 'apples' } }, 3: { 0: { v: 'x' } } } }),
      cmd('sheet.mutation.insert-row', { subUnitId: 's1', range: { startRow: 1, endRow: 1 } }),         // apples (3,1), x (4,0)
      cmd('sheet.mutation.insert-col', { subUnitId: 's1', range: { startColumn: 0, endColumn: 0 } }),   // apples (3,2), x (4,1), Header (0,1)
      cmd('sheet.mutation.remove-rows', { subUnitId: 's1', range: { startRow: 4, endRow: 4 } }),        // x removed
      cmd('sheet.mutation.move-rows', { subUnitId: 's1', sourceRange: { startRow: 3, endRow: 3 }, targetRange: { startRow: 0, endRow: 0 } }),
    ])
    expect(cells(state)).toEqual([{ name: 'Sheet1', cells: [[1, [[1, 'Header']]], [0, [[2, 'apples']]]] }])
  })

  it('tracks inserted, renamed and removed sheets and rich text', () => {
    const state = board([
      cmd('sheet.mutation.insert-sheet', { index: 1, unitId: 'u', sheet: { id: 's2', name: 'Other', cellData: {} } }),
      cmd('sheet.mutation.set-range-values', { subUnitId: 's2', cellValue: { 0: { 0: { p: { body: { dataStream: 'rich text\r\n' } } } } } }),
      cmd('sheet.mutation.set-worksheet-name', { subUnitId: 's2', name: 'Fruit' }),
      cmd('sheet.mutation.remove-sheet', { subUnitId: 's1', unitId: 'u', subUnitName: 'Sheet1' }),
    ])
    expect(cells(state)).toEqual([{ name: 'Fruit', cells: [[0, [[0, 'rich text']]]] }])
  })
})

describe('searchSheets', () => {
  const withApples = board([
    cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 2: { 1: { v: 'Green apples' } } } }),
  ], 'Groceries')
  const titled = board([], 'Apple budget')

  it('puts title matches first and labels cell matches', () => {
    const results = searchSheets([['a', withApples], ['b', titled]], 'APPLE', 5)
    expect(results.map(r => [r.hash, r.inTitle, r.matchCount])).toEqual([['b', true, 0], ['a', false, 1]])
    expect(results[1].matches[0]).toEqual({ label: 'Sheet1!B3', snippet: { before: 'Green ', match: 'apple', after: 's' } })
  })

  it('returns nothing for an empty filter', () => {
    expect(searchSheets([['a', withApples]], '  ', 5)).toEqual([])
  })

  it('caps matches but counts all of them', () => {
    const many = board([cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 1: { 0: { v: 'q1' }, 1: { v: 'q2' }, 2: { v: 'q3' } } } })])
    const [result] = searchSheets([['a', many]], 'q', 2)
    expect(result.matches.length).toBe(2)
    expect(result.matchCount).toBe(3)
  })
})

describe('columnName', () => {
  it('names columns like a spreadsheet', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA'])
  })
})
