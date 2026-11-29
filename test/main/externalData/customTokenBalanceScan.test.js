import log from 'electron-log'

jest.mock('@framelabs/pylon-client', () => jest.fn())
jest.mock('../../../main/externalData/inventory', () =>
  jest.fn(() => ({ start: jest.fn(), stop: jest.fn(), setAddresses: jest.fn() }))
)
jest.mock('../../../main/externalData/assets', () =>
  jest.fn(() => ({ start: jest.fn(), stop: jest.fn(), updateSubscription: jest.fn() }))
)
jest.mock('../../../main/externalData/assets/cmcKey', () => ({ onCmcKeyChange: () => () => {} }))
jest.mock('../../../main/externalData/balances/controller')
jest.mock('../../../main/store', () => {
  const Restore = require('react-restore')
  const actions = require('../../../main/store/actions')
  const account = '0x95222290dd7278aa3ddd389cc1e1d165cc4bafe5'

  return Restore.create(
    {
      tray: { open: false },
      selected: { current: '', minimized: true, open: false, view: 'default' },
      windows: { panel: { nav: [] } },
      main: {
        accounts: { [account]: { id: account, address: account, balances: {} } },
        balances: {},
        tokens: { custom: [], known: {} },
        networks: {
          ethereum: {
            1: { id: 1, connection: { primary: { connected: true } } }
          }
        },
        networksMeta: { ethereum: { 1: { nativeCurrency: { symbol: 'ETH' } } } }
      }
    },
    actions
  )
})

import store from '../../../main/store'
import externalData from '../../../main/externalData'
import * as ctl from '../../../main/externalData/balances/controller'
import { toTokenId } from '../../../resources/domain/balance'

const address = '0x95222290dd7278aa3ddd389cc1e1d165cc4bafe5'

const token = (symbol, tokenAddress) => ({
  chainId: 1,
  address: tokenAddress,
  name: symbol,
  symbol,
  decimals: 18
})

const customToken = token('TKN', '0x1111111111111111111111111111111111111111')
const knownToken = token('KN', '0x3333333333333333333333333333333333333333')

let scanner

beforeAll(() => {
  log.transports.console.level = false
})

beforeEach(() => {
  ctl.isRunning.mockReturnValue(true)
  store.trayOpen(true)
  flush(20)
  scanner = externalData()
  // Let a startup refresh throttle expire before each case.
  flush(5000)
  jest.clearAllMocks()
  ctl.isRunning.mockReturnValue(true)
})

afterEach(() => {
  const custom = store('main.tokens.custom') || []
  if (custom.length) store.removeCustomTokens(custom)

  const known = store('main.tokens.known', address) || []
  if (known.length) store.removeKnownTokens(address, new Set(known.map(toTokenId)))

  flush(20)
  scanner.close()
  flush(1000)
})

const flush = (ms) => jest.advanceTimersByTime(ms)

function openAccount() {
  store.setAccount({ id: address })
  flush(1000)
  jest.clearAllMocks()
  ctl.isRunning.mockReturnValue(true)
}

function scannedSymbols() {
  return ctl.updateKnownTokenBalances.mock.calls.flatMap((call) => call[1].map((entry) => entry.symbol))
}

it('scans a custom token as soon as it is added', () => {
  openAccount()

  store.addCustomTokens([customToken])
  flush(20)

  expect(ctl.updateKnownTokenBalances).toHaveBeenCalledWith(
    address,
    expect.arrayContaining([expect.objectContaining({ symbol: 'TKN', chainId: 1 })])
  )
})

it('still scans a custom token when known tokens change in the same moment', () => {
  openAccount()

  store.addCustomTokens([customToken])
  flush(50)
  store.addKnownTokens(address, [knownToken])
  flush(50)

  expect(scannedSymbols()).toEqual(expect.arrayContaining(['TKN']))

  flush(400)

  expect(scannedSymbols()).toEqual(expect.arrayContaining(['TKN', 'KN']))
})

it('scans a custom token for the last opened account when the card is collapsed', () => {
  openAccount()
  store.unsetAccount()
  flush(400)

  expect(store('selected.current')).toBe('')
  expect(store('selected.last')).toBe(address)

  jest.clearAllMocks()
  ctl.isRunning.mockReturnValue(true)

  store.addCustomTokens([customToken])
  flush(20)

  expect(ctl.updateKnownTokenBalances).toHaveBeenCalledWith(
    address,
    expect.arrayContaining([expect.objectContaining({ symbol: 'TKN' })])
  )
})

it('scans balances, including custom tokens, when the tray is shown after a short hide', () => {
  openAccount()
  store.addCustomTokens([customToken])
  flush(20)
  jest.clearAllMocks()
  ctl.isRunning.mockReturnValue(true)

  store.trayOpen(false)
  flush(300)

  expect(ctl.updateChainBalances).not.toHaveBeenCalled()

  store.trayOpen(true)
  flush(20)

  expect(ctl.updateChainBalances).toHaveBeenCalledWith(address, expect.arrayContaining([1]))
  expect(ctl.scanForTokenBalances.mock.calls[0][1].map((entry) => entry.symbol)).toEqual(
    expect.arrayContaining(['TKN'])
  )
})

it('scans balances when the tray is shown after scanning was paused', () => {
  openAccount()
  store.addCustomTokens([customToken])
  flush(20)
  jest.clearAllMocks()
  ctl.isRunning.mockReturnValue(true)

  store.trayOpen(false)
  flush(5000)
  store.trayOpen(true)
  flush(20)

  expect(ctl.updateChainBalances).toHaveBeenCalledWith(address, expect.arrayContaining([1]))
  expect(scannedSymbols()).toEqual(expect.arrayContaining(['TKN']))
})

it('does not scan again when the tray is shown twice within 5 seconds', () => {
  openAccount()

  store.trayOpen(false)
  flush(300)
  store.trayOpen(true)
  flush(20)

  expect(ctl.updateChainBalances).toHaveBeenCalledTimes(1)

  store.trayOpen(false)
  flush(300)
  store.trayOpen(true)
  flush(20)

  expect(ctl.updateChainBalances).toHaveBeenCalledTimes(1)
})
