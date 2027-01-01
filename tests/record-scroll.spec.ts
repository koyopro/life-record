import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { itemRecordPath, scrollToAndHold } from '~/utils/record-scroll'

/** 日記から、その日の作業記録へ移る（docs/03-functional-spec.md 3.3）。 */

describe('itemRecordPath', () => {
  it('どの日の記録を見たいのかを URL で渡す', () => {
    expect(itemRecordPath('abc', '2026-08-18')).toBe('/items/abc?date=2026-08-18')
  })
})

describe('scrollToAndHold', () => {
  let resize: () => void
  const disconnect = vi.fn()
  const scrollIntoView = vi.fn()
  const listeners = new Map<string, () => void>()
  const target = { scrollIntoView } as unknown as HTMLElement
  const container = {} as HTMLElement

  beforeEach(() => {
    vi.useFakeTimers()
    disconnect.mockClear()
    scrollIntoView.mockClear()
    listeners.clear()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback
        }
        observe() {}
        disconnect = disconnect
      },
    )
    vi.stubGlobal('window', {
      addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
      removeEventListener: (name: string) => listeners.delete(name),
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('すぐに送り、高さが変わったら送り直す', () => {
    scrollToAndHold(target, container)
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    resize()
    expect(scrollIntoView).toHaveBeenCalledTimes(2)
  })

  it('利用者が動かし始めたら手を引く', () => {
    scrollToAndHold(target, container)
    listeners.get('wheel')?.()
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(listeners.size).toBe(0)
  })

  it('しばらくしたら自分でやめる', () => {
    scrollToAndHold(target, container)
    vi.advanceTimersByTime(3000)
    expect(disconnect).toHaveBeenCalledTimes(1)
  })
})
