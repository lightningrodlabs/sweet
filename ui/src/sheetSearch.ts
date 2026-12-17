import { snippetAround } from '@theweave/api';
import type { SearchHit, SearchMatch, SearchOptions } from '@theweave/api';
import type { DnaHash, EntryHash } from '@holochain/client';
import type { BoardState, SpreadsheetCommand } from './board';

// Search over sheets, shared by the in-app search field and Moss's search.
//
// `state.spreadsheet` is a snapshot written once when a board is created; every
// later edit lives only in `state.commands` (Univer `sheet.mutation.*` commands,
// see CalcySpreadsheetPane.svelte). So cell text is rebuilt here by replaying
// the mutations that change cell values, sheet names, and row/column
// positions, following the semantics of the matching Univer mutation handlers.

type CellText = Map<number, Map<number, string>>   // row -> col -> text
type SheetText = { name: string, cells: CellText }

/** A board's document hash, its latest state, and when it last changed, in milliseconds. */
export type SheetBoard<H> = [hash: H, state: BoardState, lastModified?: number]

export type SheetSearchResult<H> = {
    hash: H,
    state: BoardState,
    lastModified?: number,
    inTitle: boolean,
    matches: Array<SearchMatch>,
    matchCount: number,
}

function cellToText(cell: any): string | undefined {
    if (!cell) return undefined
    const stream = cell.p?.body?.dataStream
    if (typeof stream === 'string') return stream.replace(/\r\n$/, '').replace(/[\r\n]+/g, ' ')
    if (cell.v === undefined || cell.v === null) return undefined
    return String(cell.v)
}

// Merges a set-range-values cell into the current text, like Univer's mergeCellData.
function mergeCellText(oldText: string | undefined, newCell: any): string | undefined {
    if (!newCell) return undefined
    if (newCell.p !== undefined) {
        if (newCell.p === null) return newCell.v !== undefined && newCell.v !== null ? String(newCell.v) : undefined
        return cellToText(newCell)
    }
    if ('v' in newCell && newCell.v !== undefined) {
        return newCell.v === null ? undefined : String(newCell.v)
    }
    return oldText
}

function setCell(cells: CellText, row: number, col: number, text: string | undefined) {
    let r = cells.get(row)
    if (text === undefined || text === '') {
        r?.delete(col)
        if (r && r.size == 0) cells.delete(row)
        return
    }
    if (!r) { r = new Map(); cells.set(row, r) }
    r.set(col, text)
}

function cellsFromMatrix(matrix: any): CellText {
    const cells: CellText = new Map()
    for (const [row, cols] of Object.entries(matrix ?? {})) {
        for (const [col, cell] of Object.entries(cols ?? {})) {
            setCell(cells, Number(row), Number(col), cellToText(cell))
        }
    }
    return cells
}

// Maps an index to its new place after a row/column operation; undefined = removed.
type IndexMap = (i: number) => number | undefined

const insertMap = (start: number, count: number): IndexMap => i => i >= start ? i + count : i
const removeMap = (start: number, count: number): IndexMap =>
    i => i < start ? i : i < start + count ? undefined : i - count
// Univer's moveMatrixArray.
const moveMap = (from: number, count: number, to: number): IndexMap => i => {
    if (from > to) {
        if (i >= from && i < from + count) return to + (i - from)
        if (i >= to && i < from) return i + count
        return i
    }
    if (i >= from && i < from + count) return to - count + (i - from)
    if (i >= from + count && i < to) return i - count
    return i
}

function remapRows(cells: CellText, map: IndexMap): CellText {
    const out: CellText = new Map()
    for (const [row, cols] of cells) {
        const r = map(row)
        if (r !== undefined) out.set(r, cols)
    }
    return out
}

function remapCols(cells: CellText, map: IndexMap): CellText {
    const out: CellText = new Map()
    for (const [row, cols] of cells) {
        const newCols = new Map<number, string>()
        for (const [col, text] of cols) {
            const c = map(col)
            if (c !== undefined) newCols.set(c, text)
        }
        if (newCols.size > 0) out.set(row, newCols)
    }
    return out
}

function applyCommand(sheets: Map<string, SheetText>, order: Array<string>, command: SpreadsheetCommand) {
    const p = command.params ?? {}
    const sheet = sheets.get(p.subUnitId)
    switch (command.id) {
        case 'sheet.mutation.set-range-values':
            if (!sheet) return
            for (const [row, cols] of Object.entries(p.cellValue ?? {})) {
                for (const [col, cell] of Object.entries(cols ?? {})) {
                    const r = Number(row), c = Number(col)
                    setCell(sheet.cells, r, c, mergeCellText(sheet.cells.get(r)?.get(c), cell))
                }
            }
            return
        case 'sheet.mutation.move-range':
            for (const side of [p.from, p.to]) {
                const s = sheets.get(side?.subUnitId)
                if (!s) continue
                for (const [row, cols] of Object.entries(side.value ?? {})) {
                    for (const [col, cell] of Object.entries(cols ?? {})) {
                        setCell(s.cells, Number(row), Number(col), cellToText(cell))
                    }
                }
            }
            return
        case 'sheet.mutation.insert-row':
            if (sheet) sheet.cells = remapRows(sheet.cells, insertMap(p.range.startRow, p.range.endRow - p.range.startRow + 1))
            return
        case 'sheet.mutation.remove-rows':
            if (sheet) sheet.cells = remapRows(sheet.cells, removeMap(p.range.startRow, p.range.endRow - p.range.startRow + 1))
            return
        case 'sheet.mutation.move-rows':
            if (sheet) sheet.cells = remapRows(sheet.cells, moveMap(p.sourceRange.startRow, p.sourceRange.endRow - p.sourceRange.startRow + 1, p.targetRange.startRow))
            return
        case 'sheet.mutation.insert-col':
            if (sheet) sheet.cells = remapCols(sheet.cells, insertMap(p.range.startColumn, p.range.endColumn - p.range.startColumn + 1))
            return
        case 'sheet.mutation.remove-col':
            if (sheet) sheet.cells = remapCols(sheet.cells, removeMap(p.range.startColumn, p.range.endColumn - p.range.startColumn + 1))
            return
        case 'sheet.mutation.move-cols':
            if (sheet) sheet.cells = remapCols(sheet.cells, moveMap(p.sourceRange.startColumn, p.sourceRange.endColumn - p.sourceRange.startColumn + 1, p.targetRange.startColumn))
            return
        case 'sheet.mutation.insert-sheet': {
            const data = p.sheet
            if (!data?.id) return
            sheets.set(data.id, { name: data.name ?? '', cells: cellsFromMatrix(data.cellData) })
            const i = order.indexOf(data.id)
            if (i >= 0) order.splice(i, 1)
            order.splice(Math.min(p.index ?? order.length, order.length), 0, data.id)
            return
        }
        case 'sheet.mutation.remove-sheet': {
            sheets.delete(p.subUnitId)
            const i = order.indexOf(p.subUnitId)
            if (i >= 0) order.splice(i, 1)
            return
        }
        case 'sheet.mutation.set-worksheet-name':
            if (sheet) sheet.name = p.name
            return
    }
}

// The current text of every non-empty cell, sheet by sheet in tab order.
export function currentSheets(state: BoardState): Array<SheetText> {
    const sheets = new Map<string, SheetText>()
    const snapshot: any = state.spreadsheet
    for (const [id, s] of Object.entries<any>(snapshot?.sheets ?? {})) {
        sheets.set(id, { name: s?.name ?? '', cells: cellsFromMatrix(s?.cellData) })
    }
    const order: Array<string> = [...(snapshot?.sheetOrder ?? Array.from(sheets.keys()))]
    for (const command of state.commands ?? []) {
        try {
            applyCommand(sheets, order, command)
        } catch (e) {
            console.warn('sheetSearch: skipping command', command?.id, e)
        }
    }
    return order.map(id => sheets.get(id)).filter((s): s is SheetText => !!s)
}

export function columnName(col: number): string {
    let name = ''
    for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
        name = String.fromCharCode(65 + ((n - 1) % 26)) + name
    }
    return name
}

function cellMatches(state: BoardState, searchText: string, max: number) {
    const matches: Array<SearchMatch> = []
    let matchCount = 0
    for (const sheet of currentSheets(state)) {
        const rows = Array.from(sheet.cells.keys()).sort((a, b) => a - b)
        for (const row of rows) {
            const cols = sheet.cells.get(row)!
            for (const col of Array.from(cols.keys()).sort((a, b) => a - b)) {
                const text = cols.get(col)!
                if (!text.toLowerCase().includes(searchText)) continue
                matchCount++
                if (matches.length < max) {
                    const snippet = snippetAround(text, searchText)
                    if (snippet) matches.push({ snippet, label: `${sheet.name}!${columnName(col)}${row + 1}` })
                }
            }
        }
    }
    return { matches, matchCount }
}

const usableTime = (t: number | undefined) => Number.isFinite(t) && t! > 0 ? t : undefined

// Boards whose title or cell text contains `searchFilter`, ignoring case.
// The most recently changed first, boards without a time last; for equal
// times, title matches first.
export function searchSheets<H>(boards: Iterable<SheetBoard<H>>, searchFilter: string, maxMatchesPerHit: number): Array<SheetSearchResult<H>> {
    const searchText = searchFilter.trim().toLowerCase()
    if (!searchText) return []
    const found: Array<SheetSearchResult<H> & { order: number }> = []
    for (const [hash, state, time] of boards) {
        if (!state) continue
        const inTitle = (state.name ?? '').toLowerCase().includes(searchText)
        const { matches, matchCount } = cellMatches(state, searchText, maxMatchesPerHit)
        if (!inTitle && matchCount == 0) continue
        found.push({ hash, state, lastModified: usableTime(time), inTitle, matches, matchCount, order: found.length })
    }
    return found
        .sort((a, b) =>
            (b.lastModified ?? 0) - (a.lastModified ?? 0)
            || Number(b.inTitle) - Number(a.inTitle)
            || a.order - b.order)
        .map(({ order, ...result }) => result)
}

export type SheetIcons = { spreadsheet: string, document: string }

// The Moss search hits for `searchFilter`: one per board, the most recent
// first, cut to `options.limit`. Cell matches go into `matches`; a match only
// in the title gives a hit without `matches`.
export function sheetSearchHits(
    boards: Iterable<SheetBoard<EntryHash>>,
    searchFilter: string,
    options: SearchOptions,
    dnaHash: DnaHash,
    icons: SheetIcons,
): Array<SearchHit> {
    return searchSheets(boards, searchFilter, Math.max(0, options.maxMatchesPerHit))
        .slice(0, Math.max(0, options.limit))
        .map(({ hash, state, lastModified, matches, matchCount }) => {
            const hit: SearchHit = {
                wal: { hrl: [dnaHash, hash], context: JSON.stringify({ docType: state.type }) },
                assetInfo: {
                    icon_src: state.type == 'document' ? icons.document : icons.spreadsheet,
                    name: state.name,
                },
            }
            if (lastModified !== undefined) hit.lastModified = lastModified
            if (matches.length > 0) hit.matches = matches
            if (matchCount > matches.length) hit.matchCount = matchCount
            return hit
        })
}
