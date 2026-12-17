import { LazyHoloHashMap } from '@holochain/client';
import type { AppClient, EntryHash } from '@holochain/client';
import { alwaysSubscribed, asyncDerived, joinAsync, pipe, sliceAndJoin, toPromise, type AsyncReadable } from '@holochain-open-dev/stores';
import { SynClient, SynStore, WorkspaceStore } from '@holochain-syn/core';
import { BoardType, type BoardList } from './boardList';
import type { SheetBoard } from './sheetSearch';

// Where search reads the boards: active and archived, the same set the in-app
// search field searches, each with the time of its workspace tip.
export interface BoardSource {
    allBoards(): Promise<Array<SheetBoard<EntryHash>>>
}

const ROLE_NAME = 'calcy'
const ZOME_NAME = 'syn'

// The main view's board list in this window, if there is one. Its states stay
// subscribed, so search does not load every board again.
let mainBoardList: BoardList | undefined

export function setMainBoardList(boardList: BoardList | undefined) {
    mainBoardList = boardList
}

function mainSource(boardList: BoardList): BoardSource {
    return {
        async allBoards() {
            const all = await toPromise(boardList.allBoards)
            return Array.from(all.entries())
                .filter(([_, b]) => !!b.latestState)
                .map(([hash, b]) => [hash, b.latestState, b.lastModified])
        },
    }
}

// A source of its own, for a window without the main view. Kept per client so
// the states stay loaded between searches.
function ownSource(appletClient: AppClient): BoardSource {
    const synStore = new SynStore(new SynClient(appletClient, ROLE_NAME, ZOME_NAME), true)
    const boardHashes = alwaysSubscribed(asyncDerived(
        joinAsync([synStore.documentsByTag.get(BoardType.active), synStore.documentsByTag.get(BoardType.archived)]),
        ([active, archived]) => [...Array.from(active.keys()), ...Array.from(archived.keys())] as EntryHash[]))
    const boards = new LazyHoloHashMap<EntryHash, AsyncReadable<SheetBoard<EntryHash>>>(documentHash => {
        const docStore = synStore.documents.get(documentHash)
        const workspace = pipe(docStore.allWorkspaces,
            workspaces => new WorkspaceStore(docStore, Array.from(workspaces.keys())[0]))
        return alwaysSubscribed(pipe(workspace,
            w => joinAsync([w.tip, w.latestState]),
            // EntryRecord converts the action's timestamp to milliseconds.
            ([tip, state]) => [documentHash, state, tip?.action.header.timestamp] as SheetBoard<EntryHash>))
    })
    return {
        async allBoards() {
            const hashes = await toPromise(boardHashes)
            const found = await toPromise(sliceAndJoin(boards, hashes, { errors: 'filter_out' }))
            return Array.from(found.values()).filter(([_, state]) => !!state)
        },
    }
}

const ownSources = new WeakMap<AppClient, BoardSource>()

export function boardSource(appletClient: AppClient): BoardSource {
    if (mainBoardList) return mainSource(mainBoardList)
    let source = ownSources.get(appletClient)
    if (!source) {
        source = ownSource(appletClient)
        ownSources.set(appletClient, source)
    }
    return source
}
