export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

export const withTimeout = <T>(
  operation: PromiseLike<T>,
  timeoutMs: number,
  message: string,
  onTimeout?: () => void
): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      try {
        onTimeout?.();
      } finally {
        reject(new TimeoutError(message));
      }
    }, timeoutMs);
  });

  return Promise.race([Promise.resolve(operation), timeout]).finally(() => {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  });
};

export const withRetryableTimeout = async <T>(
  operation: (signal: AbortSignal) => PromiseLike<T>,
  timeoutMs: number,
  message: string,
  maxAttempts = 2
): Promise<T> => {
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    try {
      return await withTimeout(
        operation(controller.signal),
        timeoutMs,
        message,
        () => controller.abort()
      );
    } catch (error) {
      lastError = error;
      if (!(error instanceof TimeoutError) || attempt === maxAttempts - 1) {
        throw error;
      }
    }
  }

  throw lastError;
};

// A fetch that gives up after `timeoutMs`, so a stalled connection fails (and
// can be retried) instead of hanging. The caller's own abort signal still works.
export const fetchWithTimeout = (fetchImpl: typeof fetch, timeoutMs: number): typeof fetch => (
  (input, init) => {
    const controller = new AbortController();
    const callerSignal = init?.signal;
    const abortFromCaller = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) {
      abortFromCaller();
    } else {
      callerSignal?.addEventListener('abort', abortFromCaller, { once: true });
    }
    const timeoutId = setTimeout(() => {
      controller.abort(new TimeoutError(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    return fetchImpl(input, { ...init, signal: controller.signal }).finally(() => {
      clearTimeout(timeoutId);
      callerSignal?.removeEventListener('abort', abortFromCaller);
    });
  }
);

export const getErrorMessage = (error: unknown, fallback: string) => {
  return error instanceof Error && error.message ? error.message : fallback;
};
