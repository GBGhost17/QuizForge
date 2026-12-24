import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getRemainingSeconds, useAttemptCountdown } from './useAttemptCountdown';

describe('useAttemptCountdown', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('ticks from the deadline and clamps at zero', () => {
    vi.setSystemTime(new Date('2026-12-24T12:00:00.000Z'));
    const { result } = renderHook(() =>
      useAttemptCountdown('2026-12-24T12:01:00.000Z', '2026-12-24T12:00:00.000Z'),
    );
    expect(result.current).toBe(60);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe(59);
    act(() => vi.advanceTimersByTime(59000));
    expect(result.current).toBe(0);
  });

  it('derives time after a background pause rather than decrementing missed ticks', () => {
    vi.setSystemTime(new Date('2026-12-24T12:00:00.000Z'));
    const { result } = renderHook(() =>
      useAttemptCountdown('2026-12-24T12:01:00.000Z', '2026-12-24T12:00:00.000Z'),
    );
    act(() => {
      vi.setSystemTime(new Date('2026-12-24T12:00:45.000Z'));
      vi.advanceTimersByTime(1000);
    });
    expect(result.current).toBe(14);
  });

  it('returns null without an expiry and applies the server clock offset', () => {
    expect(getRemainingSeconds(null, null, Date.now())).toBeNull();
    expect(
      getRemainingSeconds(
        '2026-12-24T12:01:00.000Z',
        '2026-12-24T12:00:10.000Z',
        new Date('2026-12-24T12:00:00.000Z').getTime(),
      ),
    ).toBe(50);
  });

  it('clears its interval on unmount', () => {
    const clear = vi.spyOn(window, 'clearInterval');
    const { unmount } = renderHook(() => useAttemptCountdown('2026-12-24T12:01:00.000Z', null));
    unmount();
    expect(clear).toHaveBeenCalled();
  });
});
