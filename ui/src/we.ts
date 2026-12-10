import { DocumentStore, SynClient, SynStore, WorkspaceStore } from '@holochain-syn/core';
import type { BoardEphemeralState, BoardState } from './board';
import { asyncDerived, joinAsync, pipe, sliceAndJoin, toPromise } from '@holochain-open-dev/stores';
import { BoardType } from './boardList';
import { searchSheets } from './sheetSearch';
import type { AppletHash, AppletServices, AssetInfo, RecordInfo, SearchHit, SearchOptions, WAL, WeaveServices } from '@theweave/api';
import { getMyDna } from './util';
import { HoloHashMap, LazyHoloHashMap } from '@holochain/client';
import type { AppClient, DnaHash, EntryHash, RoleName } from '@holochain/client';


const ROLE_NAME = "calcy"
const ZOME_NAME = "syn"

const SHEET_ICON_SRC = `data:image/svg+xml;utf8,
<svg fill="black" version="1.1" id="Capa_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" 
	 width="800px" height="800px" viewBox="0 0 482.81 482.81"
	 xml:space="preserve">
<g>
	<path d="M464.764,25.771H18.037C8.086,25.771,0,33.869,0,43.808v395.196c0,6.106,3.068,11.491,7.729,14.76v2.843h6.469
		c1.241,0.272,2.518,0.432,3.839,0.432h446.738c1.318,0,2.595-0.159,3.83-0.432h0.887v-0.271
		c7.654-2.093,13.317-9.032,13.317-17.331V43.813C482.81,33.869,474.717,25.771,464.764,25.771z M467.347,43.813v51.979H348.363
		v-54.56h116.4C466.194,41.233,467.347,42.392,467.347,43.813z M466.105,441.145H348.363V392.18h118.983v46.824
		C467.347,439.92,466.832,440.695,466.105,441.145z M15.457,439.004V392.18h55.842v48.965H16.698
		C15.971,440.695,15.457,439.92,15.457,439.004z M201.448,256.87v53.61H86.758v-53.61H201.448z M86.758,241.407v-57.99h114.689
		v57.99H86.758z M201.448,325.943v50.773H86.758v-50.773H201.448z M201.448,392.18v48.965H86.758V392.18H201.448z M216.913,392.18
		H332.9v48.965H216.913V392.18z M216.913,376.717v-50.779H332.9v50.779H216.913z M216.913,310.48v-53.61H332.9v53.61H216.913z
		 M216.913,241.407v-57.99H332.9v57.99H216.913z M216.913,167.954v-56.702H332.9v56.702H216.913z M216.913,95.787v-54.56H332.9
		v54.56H216.913z M201.448,95.787H86.758v-54.56h114.689V95.787z M201.448,111.252v56.702H86.758v-56.702H201.448z M71.299,167.954
		H15.457v-56.702h55.842V167.954z M71.299,183.417v57.99H15.457v-57.99H71.299z M71.299,256.87v53.61H15.457v-53.61H71.299z
		 M71.299,325.943v50.773H15.457v-50.773H71.299z M348.363,376.717v-50.779h118.983v50.779H348.363z M348.363,310.48v-53.61h118.983
		v53.61H348.363z M348.363,241.407v-57.99h118.983v57.99H348.363z M348.363,167.954v-56.702h118.983v56.702H348.363z"/>
</g>
</svg>`

const textDocumentIcon = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 384 512"><!--!Font Awesome Free 6.5.2 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2024 Fonticons, Inc.--><path d="M64 0C28.7 0 0 28.7 0 64V448c0 35.3 28.7 64 64 64H320c35.3 0 64-28.7 64-64V160H256c-17.7 0-32-14.3-32-32V0H64zM256 0V128H384L256 0zM112 256H272c8.8 0 16 7.2 16 16s-7.2 16-16 16H112c-8.8 0-16-7.2-16-16s7.2-16 16-16zm0 64H272c8.8 0 16 7.2 16 16s-7.2 16-16 16H112c-8.8 0-16-7.2-16-16s7.2-16 16-16zm0 64H272c8.8 0 16 7.2 16 16s-7.2 16-16 16H112c-8.8 0-16-7.2-16-16s7.2-16 16-16z" fill="%234A559D"/></svg>`
const spreadsheetIcon = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 384 512"><path d="M32 32C14.3 32 0 46.3 0 64v384c0 17.7 14.3 32 32 32h320c17.7 0 32-14.3 32-32V64c0-17.7-14.3-32-32-32H32zm32 64h64v64H64V96zm0 96h64v64H64v-64zm0 96h64v64H64v-64zm96-192h128v64H160V96zm0 96h128v64H160v-64zm0 96h128v64H160v-64zm0 96h128v64H160v-64z" fill="%238e31ebe6"/></svg>`

export const appletServices: AppletServices = {
    // Types of attachment that this Applet offers for other Applets to be created
    creatables: {
      'spreadsheet': {
        label: "Spreadsheet",
        icon_src: spreadsheetIcon,
      },
      // 'document': {
      //   label: "Document",
      //   icon_src: textDocumentIcon,
      // }
    },
    // NOTE (Holochain 0.7 / @theweave/api 0.7): `blockTypes` was removed from
    // AppletServices.
    // The 'active_boards' block this applet used to offer no longer exists as a
    // Moss surface; ControllerBlockActiveBoards.svelte is therefore unreachable.
    // The component and the RenderType.BlockActiveBoards enum member are kept so
    // enum ordinals do not shift and the code can be revived if blocks return.
    // bindAsset: async (appletClient: AppClient,
    //   srcWal: WAL, dstWal: WAL): Promise<void> => {
    //   console.log("Bind requested.  Src:", srcWal, "  Dst:", dstWal)
    // },
    getAssetInfo: async (
      appletClient: AppClient,
      wal: WAL,
      recordInfo: RecordInfo,
    ): Promise<AssetInfo | undefined> => {
      let entryType = recordInfo.entryType;
      let roleName = recordInfo.roleName;
      if (entryType == "document") {
        const synClient = new SynClient(appletClient, roleName, ZOME_NAME);
        const synStore = new SynStore(synClient, true);
        const documentHash = wal.hrl[1]
        const docStore = new DocumentStore<BoardState, BoardEphemeralState> (synStore, documentHash)
        const workspaces = await toPromise(docStore.allWorkspaces)
        const workspace = new WorkspaceStore(docStore, Array.from(workspaces.keys())[0])
        const latestState = await toPromise(workspace.latestState)
        // A WAL's context is a hint, not a guarantee. search() emitted
        // `context: undefined`, and JSON.parse(undefined) threw right here, so
        // every search result failed to render and search looked dead. The
        // document knows its own type; use the context only to override it.
        let docType = latestState.type
        try {
          if (wal.context) docType = JSON.parse(wal.context).docType ?? docType
        } catch (e) {
          console.warn("sweet: ignoring unparseable WAL context", wal.context, e)
        }

        return {
          icon_src: docType == "document" ? textDocumentIcon : spreadsheetIcon,
          name: latestState.name,
        };
      } else {
        throw new Error("unknown entry type:"+ entryType)
      }
    },
    search: async (
      appletClient: AppClient,
      appletHash: AppletHash,
      weaveServices: WeaveServices,
      searchFilter: string
    ): Promise<Array<WAL>> => {
        const { dnaHash, boards } = await loadAllBoards(appletClient)
        return searchSheets(boards, searchFilter, 0)
            .map(({ hash, state }) => ({ hrl: [dnaHash, hash], context: JSON.stringify({docType: state.type}) }))
    },
    searchAssets: async (
      appletClient: AppClient,
      appletHash: AppletHash,
      weaveServices: WeaveServices,
      searchFilter: string,
      options: SearchOptions,
    ): Promise<Array<SearchHit>> => {
        const { dnaHash, boards } = await loadAllBoards(appletClient)
        return searchSheets(boards, searchFilter, options.maxMatchesPerHit)
            .slice(0, options.limit)
            .map(({ hash, state, matches, matchCount }) => {
                const hit: SearchHit = {
                    wal: { hrl: [dnaHash, hash], context: JSON.stringify({docType: state.type}) },
                    assetInfo: {
                        icon_src: state.type == "document" ? textDocumentIcon : spreadsheetIcon,
                        name: state.name,
                    },
                }
                if (matchCount > 0) hit.matches = matches
                if (matchCount > matches.length) hit.matchCount = matchCount
                return hit
            })
    },
};

// Active and archived boards, the same set the in-app search field searches.
async function loadAllBoards(appletClient: AppClient): Promise<{ dnaHash: DnaHash, boards: Array<[EntryHash, BoardState]> }> {
    const synClient = new SynClient(appletClient, ROLE_NAME, ZOME_NAME);
    const synStore = new SynStore(synClient, true);
    const boardHashes = asyncDerived(
        joinAsync([synStore.documentsByTag.get(BoardType.active), synStore.documentsByTag.get(BoardType.archived)]),
        ([active, archived]) => [...Array.from(active.keys()), ...Array.from(archived.keys())])

    const boardData = new LazyHoloHashMap( documentHash => {
        const docStore = synStore.documents.get(documentHash)
        const workspace = pipe(docStore.allWorkspaces,
            workspaces => new WorkspaceStore(docStore, Array.from(workspaces.keys())[0])
        )
        return pipe(workspace, w => w.latestState)
    })

    const allBoardsAsync = pipe(boardHashes,
        docHashes => sliceAndJoin(boardData, docHashes, {errors: "filter_out"})
    )

    const boardMap: HoloHashMap<EntryHash, BoardState> = await toPromise(allBoardsAsync)
    const boards = Array.from(boardMap.entries()).filter(([_, state]) => !!state)
    const dnaHash = await getMyDna(ROLE_NAME, appletClient)
    return { dnaHash, boards }
}
