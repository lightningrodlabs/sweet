import { describe, expect, it } from 'vitest'
import { columnName, currentSheets, searchSheets, sheetSearchHits } from '../src/sheetSearch'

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

describe('sheetSearchHits', () => {
  const dna = new Uint8Array([1])
  const icons = { spreadsheet: 'sheet-icon', document: 'doc-icon' }
  const options = { limit: 10, maxMatchesPerHit: 5 }
  const hash = (n: number) => new Uint8Array([n])
  const withCell = (name: string, text: string) =>
    board([cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 1: { 1: { v: text } } } })], name)
  const names = (hits: Array<any>) => hits.map(h => h.assetInfo.name)

  it('returns nothing for an empty query', () => {
    expect(sheetSearchHits([[hash(1), withCell('A', 'kiwi'), 1000]], ' ', options, dna, icons)).toEqual([])
  })

  it('gives a hit with no matches when only the title matches', () => {
    const [hit] = sheetSearchHits([[hash(1), board([], 'Kiwi plan'), 1000]], 'kiwi', options, dna, icons)
    expect(hit).toEqual({
      wal: { hrl: [dna, hash(1)], context: JSON.stringify({ docType: 'spreadsheet' }) },
      assetInfo: { icon_src: 'sheet-icon', name: 'Kiwi plan' },
      lastModified: 1000,
    })
  })

  it('lists cell matches, cut to maxMatchesPerHit, with matchCount', () => {
    const many = board([cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 1: { 0: { v: 'kiwi 1' }, 1: { v: 'kiwi 2' }, 2: { v: 'kiwi 3' } } } })])
    const [hit] = sheetSearchHits([[hash(1), many, 1000]], 'kiwi', { ...options, maxMatchesPerHit: 2 }, dna, icons)
    expect(hit.matches!.map(m => m.label)).toEqual(['Sheet1!A2', 'Sheet1!B2'])
    expect(hit.matchCount).toBe(3)
    const [all] = sheetSearchHits([[hash(1), many, 1000]], 'kiwi', options, dna, icons)
    expect(all.matches!.length).toBe(3)
    expect(all).not.toHaveProperty('matchCount')
    const [none] = sheetSearchHits([[hash(1), many, 1000]], 'kiwi', { ...options, maxMatchesPerHit: 0 }, dna, icons)
    expect(none).not.toHaveProperty('matches')
    expect(none.matchCount).toBe(3)
  })

  it('sorts by lastModified, most recent first, hits without a time last, then cuts to limit', () => {
    const boards: Array<any> = [
      [hash(1), withCell('Old', 'kiwi'), 1000],
      [hash(2), withCell('No time', 'kiwi'), undefined],
      [hash(3), withCell('New', 'kiwi'), 3000],
      [hash(4), withCell('Middle', 'kiwi'), 2000],
    ]
    const hits = sheetSearchHits(boards, 'kiwi', options, dna, icons)
    expect(hits.map(h => [h.assetInfo.name, h.lastModified])).toEqual([['New', 3000], ['Middle', 2000], ['Old', 1000], ['No time', undefined]])
    expect(hits[3]).not.toHaveProperty('lastModified')
    expect(names(sheetSearchHits(boards, 'kiwi', { ...options, limit: 2 }, dna, icons))).toEqual(['New', 'Middle'])
    expect(sheetSearchHits(boards, 'kiwi', { ...options, limit: 0 }, dna, icons)).toEqual([])
  })

  it('puts title matches first among hits with the same time', () => {
    const boards: Array<any> = [[hash(1), withCell('Cells', 'kiwi'), 1000], [hash(2), board([], 'Kiwi'), 1000]]
    expect(names(sheetSearchHits(boards, 'kiwi', options, dna, icons))).toEqual(['Kiwi', 'Cells'])
  })

  it('uses the document icon for document boards', () => {
    const doc = { ...board([], 'Kiwi notes'), type: 'document' }
    const [hit] = sheetSearchHits([[hash(1), doc, 1000]], 'kiwi', options, dna, icons)
    expect(hit.assetInfo.icon_src).toBe('doc-icon')
  })

  it('finds a match in a cell that a later edit wrote, not in one it overwrote', () => {
    const edited = board([
      cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 1: { 1: { v: 'kiwi' } } } }),
      cmd('sheet.mutation.set-range-values', { subUnitId: 's1', cellValue: { 1: { 1: { v: 'plum' } } } }),
    ])
    expect(sheetSearchHits([[hash(1), edited, 1000]], 'kiwi', options, dna, icons)).toEqual([])
    expect(sheetSearchHits([[hash(1), edited, 1000]], 'plum', options, dna, icons).length).toBe(1)
  })
})

describe('columnName', () => {
  it('names columns like a spreadsheet', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA'])
  })
})
