import log from 'electron-log'
import Pylon from '@framelabs/pylon-client'

import store from '../store'
import Inventory from './inventory'
import Rates from './assets'
import Balances from './balances'
import { onCmcKeyChange } from './assets/cmcKey'
import { arraysMatch, debounce } from '../../resources/utils'
import { toTokenId } from '../../resources/domain/balance'

import type { Chain, Token } from '../store/state'

export interface DataScanner {
  close: () => void
}

// Expanded account card, or the last card that was open. The card is cleared
// shortly after it collapses, and a custom token added in that state still
// needs an account to scan.
const scanAddress = () => (store('selected.current') || store('selected.last') || '') as Address

const storeApi = {
  getActiveAddress: scanAddress,
  getCustomTokens: () => (store('main.tokens.custom') || []) as Token[],
  getKnownTokens: (address?: Address) => ((address && store('main.tokens.known', address)) || []) as Token[],
  getConnectedNetworks: () => {
    const networks = Object.values(store('main.networks.ethereum') || {}) as Chain[]
    return networks.filter(
      (n) => (n.connection.primary || {}).connected || (n.connection.secondary || {}).connected
    )
  }
}

export default function () {
  const pylon = new Pylon('wss://data.pylon.link')

  const inventory = Inventory(pylon, store)
  const rates = Rates(pylon, store)
  const balances = Balances(store)

  let connectedChains: number[] = [],
    activeAccount: Address = ''
  let pauseScanningDelay: NodeJS.Timeout | undefined
  let trayWasOpen = false
  let seenCustomTokenIds = new Set(storeApi.getCustomTokens().map((token) => toTokenId(token)))
  let pendingCustomTokens: Token[] = []
  let customTokenTimer: NodeJS.Timeout | undefined

  inventory.start()
  rates.start()
  balances.start()

  const stopWatchingCmcKey = onCmcKeyChange(() => {
    rates.applyResolvedKey?.()
  })

  let cmcToggleTimer: NodeJS.Timeout | undefined
  const cmcToggleObserver = store.observer(() => {
    store('main.cmcPriceApiEnabled')
    // Apply outside the observer so token/store reads inside applyResolvedKey
    // are not tracked as extra dependencies.
    clearTimeout(cmcToggleTimer)
    cmcToggleTimer = setTimeout(() => {
      rates.applyResolvedKey?.()
    }, 0)
  }, 'externalData:cmcPriceApi')

  const handleNetworkUpdate = debounce((newlyConnected: number[]) => {
    log.verbose('updating external data due to network update(s)', { connectedChains, newlyConnected })

    rates.updateSubscription(connectedChains, activeAccount)

    if (newlyConnected.length > 0 && activeAccount) {
      balances.addNetworks(activeAccount, newlyConnected)
    }
  }, 500)

  const handleAddressUpdate = debounce(() => {
    log.verbose('updating external data due to address update(s)', { activeAccount })

    balances.setAddress(activeAccount)
    inventory.setAddresses([activeAccount])
    rates.updateSubscription(connectedChains, activeAccount)
  }, 800)

  const handleKnownTokensUpdate = debounce((tokens: Token[]) => {
    log.verbose('updating external data due to token update(s)', { activeAccount })

    if (activeAccount) {
      balances.addTokens(activeAccount, tokens)
    }

    rates.updateSubscription(connectedChains, activeAccount)
  })

  const queueCustomTokenScan = (added: Token[]) => {
    pendingCustomTokens = pendingCustomTokens.concat(added)
    // Outside the observer so this read is not tracked, and off the shared
    // known-token debounce so a later token-list update cannot drop the add.
    clearTimeout(customTokenTimer)
    customTokenTimer = setTimeout(() => {
      const address = storeApi.getActiveAddress()
      const connected = new Set(connectedChains)
      const tokens = pendingCustomTokens.filter((token) => connected.has(token.chainId))
      pendingCustomTokens = []
      customTokenTimer = undefined

      log.verbose('updating external data due to custom token update(s)', {
        activeAccount: address,
        tokens: tokens.map((token) => token.address)
      })

      if (address && tokens.length > 0) {
        balances.addTokens(address, tokens)
      }

      rates.updateSubscription(connectedChains, address)
    }, 0)
  }

  const allNetworksObserver = store.observer(() => {
    const connectedNetworkIds = storeApi
      .getConnectedNetworks()
      .map((n) => n.id)
      .sort()

    if (!arraysMatch(connectedChains, connectedNetworkIds)) {
      const newlyConnectedNetworks = connectedNetworkIds.filter((c) => !connectedChains.includes(c))
      connectedChains = connectedNetworkIds

      handleNetworkUpdate(newlyConnectedNetworks)
    }
  }, 'externalData:networks')

  const activeAddressObserver = store.observer(() => {
    const activeAddress = storeApi.getActiveAddress()
    const knownTokens = storeApi.getKnownTokens(activeAddress)

    if (activeAddress !== activeAccount) {
      activeAccount = activeAddress
      handleAddressUpdate()
    } else {
      handleKnownTokensUpdate(knownTokens)
    }
  }, 'externalData:activeAccount')

  const customTokensObserver = store.observer(() => {
    const customTokens = storeApi.getCustomTokens()
    const nextIds = new Set(customTokens.map((token) => toTokenId(token)))
    const added = customTokens.filter((token) => !seenCustomTokenIds.has(toTokenId(token)))
    seenCustomTokenIds = nextIds

    if (added.length > 0) queueCustomTokenScan(added)
  }, 'externalData:customTokens')

  const trayObserver = store.observer(() => {
    const open = !!store('tray.open')

    if (!open) {
      // Pause scanning after the tray has been hidden for one second.
      if (!pauseScanningDelay) {
        pauseScanningDelay = setTimeout(balances.pause, 1000)
      }
    } else if (!trayWasOpen) {
      if (pauseScanningDelay) {
        clearTimeout(pauseScanningDelay)
        pauseScanningDelay = undefined

        // Restart a paused scan now. resume() refreshes when nothing was paused.
        balances.resume()
      }

      balances.refresh()
    }

    trayWasOpen = open
  }, 'externalData:tray')

  return {
    close: () => {
      allNetworksObserver.remove()
      activeAddressObserver.remove()
      customTokensObserver.remove()
      trayObserver.remove()

      stopWatchingCmcKey()
      cmcToggleObserver.remove()
      if (cmcToggleTimer) clearTimeout(cmcToggleTimer)
      if (customTokenTimer) clearTimeout(customTokenTimer)
      inventory.stop()
      rates.stop()
      balances.stop()

      if (pauseScanningDelay) {
        clearTimeout(pauseScanningDelay)
      }
    }
  } as DataScanner
}
