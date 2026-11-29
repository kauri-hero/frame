import externalData from '../../../main/externalData'
import store from '../../../main/store'

jest.mock('@framelabs/pylon-client', () => jest.fn())
jest.mock('../../../main/store')
jest.mock('../../../main/externalData/inventory', () =>
  jest.fn(() => ({ start: jest.fn(), stop: jest.fn() }))
)
jest.mock('../../../main/externalData/assets', () => jest.fn(() => ({ start: jest.fn(), stop: jest.fn() })))
jest.mock('../../../main/externalData/balances', () => jest.fn(() => mockBalances))

let dataManager, mockBalances

beforeEach(() => {
  store.set('tray.open', true)

  mockBalances = {
    start: jest.fn(),
    stop: jest.fn(),
    pause: jest.fn(),
    resume: jest.fn(),
    refresh: jest.fn()
  }
  dataManager = externalData()
})

afterEach(() => {
  dataManager.close()
})

describe('hiding and showing the tray', () => {
  it('pauses the balances scanner if the tray is hidden for 1 second', () => {
    store.set('tray.open', false)
    store.getObserver('externalData:tray').fire()

    jest.advanceTimersByTime(999)
    expect(mockBalances.pause).not.toHaveBeenCalled()

    jest.advanceTimersByTime(1)
    expect(mockBalances.pause).toHaveBeenCalledTimes(1)
  })

  it('does not pause the balances scanner if the tray was already hidden', () => {
    setTrayShown(false)
    setTrayShown(false)

    expect(mockBalances.pause).toHaveBeenCalledTimes(1)
  })

  it('scans balances the first time the tray is shown', () => {
    setTrayShown(true)

    expect(mockBalances.refresh).toHaveBeenCalledTimes(1)
    expect(mockBalances.resume).not.toHaveBeenCalled()
  })

  it('refreshes balances when the tray is shown before the pause timer fires', () => {
    store.set('tray.open', false)
    store.getObserver('externalData:tray').fire()

    jest.advanceTimersByTime(300)
    expect(mockBalances.pause).not.toHaveBeenCalled()

    store.set('tray.open', true)
    store.getObserver('externalData:tray').fire()

    expect(mockBalances.resume).toHaveBeenCalledTimes(1)
    expect(mockBalances.refresh).toHaveBeenCalledTimes(1)
    expect(mockBalances.pause).not.toHaveBeenCalled()
  })

  it('resumes and refreshes balances when the tray is shown after being hidden', () => {
    setTrayShown(false)
    setTrayShown(true)

    expect(mockBalances.resume).toHaveBeenCalledTimes(1)
    expect(mockBalances.refresh).toHaveBeenCalledTimes(1)
  })
})

function setTrayShown(shown) {
  store.set('tray.open', shown)
  store.getObserver('externalData:tray').fire()

  jest.advanceTimersByTime(1000 * 60)
}
