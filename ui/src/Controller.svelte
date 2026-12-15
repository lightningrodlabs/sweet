<script lang="ts">
    import Toolbar from './Toolbar.svelte'
    import CalcySpreadsheetPane from './CalcySpreadsheetPane.svelte';
    import { CalcyStore } from './store'
    import { setContext } from 'svelte';
    import type { AppClient } from '@holochain/client';
    import type { SynStore } from '@holochain-syn/core';
    import type { ProfilesStore } from "@holochain-open-dev/profiles";
    import BoardMenu from "./BoardMenu.svelte";
    import type { WeaveClient } from "@theweave/api";;
    import { get } from 'svelte/store';
    import { onDestroy } from 'svelte';
    import { setMainBoardList } from './boardSource';

    export let roleName = ""
    export let client : AppClient
    export let weClient : WeaveClient
    export let profilesStore : ProfilesStore

    let store: CalcyStore = new CalcyStore (
      weClient,
      profilesStore,
      client,
      roleName,
    );
    let synStore: SynStore = store.synStore
    // Search in this window reads the boards this view already keeps loaded.
    setMainBoardList(store.boardList)
    onDestroy(() => setMainBoardList(undefined))
    let resetVar = true;

    $: activeBoardHash = store.boardList.activeBoardHash
    $: boardData = $activeBoardHash ? store.boardList.boardData2.get($activeBoardHash) : null
    $: activeBoard = store.boardList.activeBoard
    $: participants = $activeBoard ? $activeBoard.sessionParticipants() : undefined
    $: profiles = $participants ? profilesStore.allProfiles : undefined

    $: profile = profilesStore.profiles.get(client.myPubKey)

    setContext('synStore', {
      getStore: () => synStore,
    });

    setContext('store', {
      getStore: () => store,
    });

    function resetPane() {
      resetVar = false
      setTimeout(() => {
        resetVar = true
      }, 10)
    }

    const DEFAULT_KD_BG_IMG = "none"
    //const DEFAULT_KD_BG_IMG = "https://img.freepik.com/free-photo/studio-background-concept-abstract-empty-light-gradient-purple-studio-room-background-product-plain-studio-background_1258-54461.jpg"
    const NO_BOARD_IMG = "none"
    $: uiProps = store.uiProps
    $: boardCount = store.boardList.boardCount

    $: bgUrl = DEFAULT_KD_BG_IMG  // FIXME$activeBoard ?   ($activeBoard.state.props && $boardState.props.bgUrl) ? $boardState.props.bgUrl : DEFAULT_KD_BG_IMG
    $: bgImage = `background-image: url("`+ bgUrl+`");`
    let menuVisible = false
  </script>
  <div class="flex-scrollable-parent">
    <div class="flex-scrollable-container">
      <div class='app'>

      <div class="wrapper">

      <div class="header">
        <Toolbar
          profilesStore={profilesStore}/>
      </div>
      <div class="workspace" style="display:flex; flex:1 1 auto; min-height:0">
      {#if $uiProps.showMenu && $boardCount.status == "complete"}
        {#if $activeBoardHash === undefined}
         <div class="board-menu" >
            <BoardMenu wide={true}></BoardMenu>
          </div>
        {:else}
          <div class="board-menu">
            <BoardMenu wide={false}></BoardMenu>
          </div>
        {/if}
      {:else}
        <div class="board-menu slideOut">
          <BoardMenu wide={false}></BoardMenu>
        </div>
      {/if}


        {#if $participants?.status == "complete"}
          {#if $profile?.status == "complete"}
            {#if $profiles?.status == "complete"}
              {#if $activeBoardHash !== undefined && profiles}
                {#if $boardData.status == "complete"}
                {#if resetVar}
                    {#if $boardData.value.latestState.type === "spreadsheet"}
                      <CalcySpreadsheetPane on:reset={() => resetPane()} activeBoard={$activeBoard}/>
                      <!-- <SpreadsheetPane activeBoard={$activeBoard} participants={$participants.value} profiles={profiles.value} myProfile={$profile.value} tabView={true}/> -->
                    {:else if $boardData.value.latestState.type === "document"}
                      <!-- <CalcyPane on:reset={() => resetPane()} activeBoard={$activeBoard} myProfile={$profile.value} participants={$participants.value} profiles={profiles.value}/> -->
                       <div class="unsupported">Calcy cannot open text documents yet.</div>
                    {/if}
                  {/if}
                {/if}
              {/if}
            {/if}
          {/if}
        {/if}
        </div>
      </div>
    </div>
  </div>
</div>
<style>
  .app {
    margin: 0;
    background-size: cover;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background-color: #fff;
    /* was padding-bottom: 10px -- with the global `* { box-sizing: border-box }`
       that came out of the content box, leaving a 10px dead strip under the
       sheet footer in every view. */
    /* 100% of .flex-scrollable-container (inset: 0), not of the viewport.
       100vh overflowed its own box by however much the container fell short,
       which is the couple of stray pixels of scrollbar in the main view. */
    height: 100%;
    position: relative;
  }

  .board-menu {
      animation-duration: .3s;
      animation-name: slideIn;
      animation-iteration-count: 1;
      animation-timing-function: cubic-bezier(0.42, 0, 0.58, 1.1);
      z-index: 199;
      --margin-end-position: 0px;
      --margin-start-position: -330px;
      margin-left: 0;

    }

    .board-menu.slideOut {
      animation-duration: .3s;
      animation-name: slideIn;
      --margin-end-position: -330px;
      animation-timing-function: cubic-bezier(0.42, 0, 0.58, 1.1);
      --margin-start-position: 0px;
      margin-left: -330px;
    }

    @keyframes slideIn {
        from {
            margin-left: var(--margin-start-position);
            backdrop-filter: blur(10px);
        }

        to {
            margin-left: var(--margin-end-position);
            backdrop-filter: blur(0px);
        }
    }



  :global(:root) {
    --resizeable-height: 200px;
    --tab-width: 60px;
  }

  @media (min-width: 640px) {
    .app {
      max-width: none;
    }
  }

  .loading {
    text-align: center;
    padding-top: 100px;
  }
  .loader {
    border: 8px solid #f3f3f3;
    border-radius: 50%;
    border-top: 8px solid #3498db;
    width: 50px;
    height: 50px;
    -webkit-animation: spin 2s linear infinite; /* Safari */
    animation: spin 2s linear infinite;
    display: inline-block;
  }
  @-webkit-keyframes spin {
    0% { -webkit-transform: rotate(0deg); }
    100% { -webkit-transform: rotate(360deg); }
  }
  @keyframes spin {
    0% { transform: rotate(0deg); }
    100% { transform: rotate(360deg); }
  }
  .flex-scrollable-parent {
    position: relative;
    display: flex;
    flex: 1;
  }
  .flex-scrollable-container {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
  }

  .wrapper {
    position: relative;
    z-index: 10;
    /* .wrapper sits between .app and .workspace and was a plain block with no
       height and no flex, so the flex chain died here: .workspace could not
       fill, .board had no height to take, and the Univer container collapsed to
       nothing -- leaving only its content-sized footer in the embed view. */
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
  }

  /* .my-boards {
    display: flex;
  }
  .my-board {
    border-radius: 5px;
    border: 1px solid #222;
    background-color: lightcyan;
    cursor: pointer;
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100px;
    width: 100px;
    margin: 5px;
  } */
</style>
