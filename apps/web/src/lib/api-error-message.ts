import { isAxiosError } from 'axios';

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (!isAxiosError<{ message?: unknown }>(error) || !error.response) return fallback;

  const { status, data } = error.response;
  if (status < 400 || status >= 500) return fallback;

  const message = data?.message;
  if (typeof message === 'string') return message.trim() || fallback;
  if (Array.isArray(message) && message.every((item) => typeof item === 'string')) {
    return (
      message
        .map((item) => item.trim())
        .filter(Boolean)
        .join(' ') || fallback
    );
  }
  return fallback;
}
