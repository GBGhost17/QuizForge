import { useEffect, useState } from 'react';

export function getRemainingSeconds(
  expiresAt: string | null,
  serverTime: string | null,
  clientNow: number,
): number | null {
  if (!expiresAt) return null;

  const expiry = new Date(expiresAt).getTime();
  const server = serverTime ? new Date(serverTime).getTime() : Number.NaN;
  if (!Number.isFinite(expiry)) return null;

  const offset = Number.isFinite(server) ? server - clientNow : 0;
  return Math.max(0, Math.floor((expiry - (clientNow + offset)) / 1000));
}

export function useAttemptCountdown(expiresAt: string | null, serverTime: string | null) {
  const [remaining, setRemaining] = useState<number | null>(() =>
    getRemainingSeconds(expiresAt, serverTime, Date.now()),
  );

  useEffect(() => {
    if (!expiresAt) {
      setRemaining(null);
      return;
    }

    const expiry = new Date(expiresAt).getTime();
    const server = serverTime ? new Date(serverTime).getTime() : Number.NaN;
    const clientAtSync = Date.now();
    const offset = Number.isFinite(server) ? server - clientAtSync : 0;
    const update = () => {
      setRemaining(
        Number.isFinite(expiry)
          ? Math.max(0, Math.floor((expiry - (Date.now() + offset)) / 1000))
          : null,
      );
    };
    update();

    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [expiresAt, serverTime]);

  return remaining;
}
