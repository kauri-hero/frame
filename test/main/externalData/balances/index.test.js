import BalancesScanner from '../../../../main/externalData/balances'
import * as balancesController from '../../../../main/externalData/balances/controller'
import store from '../../../../main/store'
import log from 'electron-log'

jest.mock('../../../../main/store')
jest.mock('../../../../main/externalData/balances/controller')

const address = '0x95222290DD7278Aa3Ddd389Cc1E1d165CC4BAfe5'

const knownTokens = [
  {
    chainId: 10,
    address: '0x4200000000000000000000000000000000000042',
    symbol: 'OP'
  }
]

const customToken = {
  chainId: 10,
  address: '0x1111111111111111111111111111111111111111',
  name: 'Token',
  symbol: 'TKN',
  decimals: 18
}

let balances

beforeAll(() => {
  log.transports.console.level = false
})

beforeEach(() => {
  store.set('main.tokens.known', address, knownTokens)
  store.set('main.networks.ethereum.10', { id: 10, connection: { primary: { connected: true } } })

  balances = BalancesScanner(store)
  balances.start()
})

afterEach(() => {
  balances.stop()
  store.set('selected.current', '')
  store.set('selected.last', '')
  store.set('main.tokens.custom', [])
})

it('scans for balances when setting an address if the controller is ready', () => {
  balancesController.isRunning.mockReturnValue(true)
  balances.setAddress(address)

  jest.advanceTimersByTime(0)

  expect(balancesController.updateKnownTokenBalances).toHaveBeenCalled()
})

it('scans for balances as soon as the controller is ready', () => {
  balancesController.isRunning.mockReturnValue(false)
  balances.setAddress(address)

  expect(balancesController.updateKnownTokenBalances).not.toHaveBeenCalled()

  balancesController.emit('ready')
  jest.advanceTimersByTime(0)

  expect(balancesController.updateKnownTokenBalances).toHaveBeenCalled()
})

it('scans for balances every 10 minutes when paused', () => {
  balancesController.isRunning.mockReturnValue(true)
  balances.setAddress(address)

  balances.pause()

  jest.advanceTimersByTime(10 * 60 * 1000)

  expect(balancesController.updateKnownTokenBalances).toHaveBeenCalledTimes(1)
})

it('refresh scans the active account immediately and ignores a second call within 5 seconds', () => {
  balancesController.isRunning.mockReturnValue(true)
  store.set('selected.current', address)
  store.set('main.tokens.custom', [customToken])

  balances.refresh()
  jest.advanceTimersByTime(1)

  expect(balancesController.updateChainBalances).toHaveBeenCalledWith(address, expect.arrayContaining([10]))
  expect(balancesController.updateKnownTokenBalances).toHaveBeenCalledWith(
    address,
    expect.arrayContaining([expect.objectContaining({ symbol: 'TKN' })])
  )

  balancesController.updateChainBalances.mockClear()
  balancesController.updateKnownTokenBalances.mockClear()

  balances.refresh()
  jest.advanceTimersByTime(1)

  expect(balancesController.updateChainBalances).not.toHaveBeenCalled()

  jest.advanceTimersByTime(5000)
  balances.refresh()
  jest.advanceTimersByTime(1)

  expect(balancesController.updateKnownTokenBalances).toHaveBeenCalledWith(
    address,
    expect.arrayContaining([expect.objectContaining({ symbol: 'TKN' })])
  )
})

it('uses the last opened account when the current card is collapsed', () => {
  balancesController.isRunning.mockReturnValue(true)
  store.set('selected.current', '')
  store.set('selected.last', address)

  balances.refresh()
  jest.advanceTimersByTime(1)

  expect(balancesController.updateChainBalances).toHaveBeenCalledWith(address, expect.arrayContaining([10]))
})

it('does not scan when refresh has no account', () => {
  balancesController.isRunning.mockReturnValue(true)
  store.set('selected.current', '')
  store.set('selected.last', '')

  balances.refresh()
  jest.advanceTimersByTime(1)

  expect(balancesController.updateChainBalances).not.toHaveBeenCalled()
})

it('resume without a paused scan refreshes balances', () => {
  balancesController.isRunning.mockReturnValue(true)
  store.set('selected.current', '')
  store.set('selected.last', address)
  store.set('main.tokens.custom', [customToken])

  balances.resume()
  jest.advanceTimersByTime(1)

  expect(balancesController.updateKnownTokenBalances).toHaveBeenCalledWith(
    address,
    expect.arrayContaining([expect.objectContaining({ symbol: 'TKN' })])
  )
})

it('restarts a paused scan even if a refresh just happened', () => {
  balancesController.isRunning.mockReturnValue(true)
  store.set('selected.current', address)

  balances.refresh()
  jest.advanceTimersByTime(1)
  balances.pause()

  balancesController.updateChainBalances.mockClear()
  balances.resume()
  jest.advanceTimersByTime(1)

  expect(balancesController.updateChainBalances).toHaveBeenCalledWith(address, expect.arrayContaining([10]))
})
