import { AttemptExpirationWorker } from './attempt-expiration.worker';

describe('AttemptExpirationWorker', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  let service: { processExpiredAttempts: jest.Mock };
  let worker: AttemptExpirationWorker;

  beforeEach(() => {
    jest.restoreAllMocks();
    service = { processExpiredAttempts: jest.fn() };
    worker = new AttemptExpirationWorker(service as never);
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  it('does not start an interval in the test environment', () => {
    process.env.NODE_ENV = 'test';
    const setIntervalSpy = jest.spyOn(global, 'setInterval');

    worker.onModuleInit();

    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(service.processExpiredAttempts).not.toHaveBeenCalled();
  });

  it('skips overlapping polls and returns the in-flight result only once', async () => {
    let resolvePoll: (count: number) => void = () => undefined;
    service.processExpiredAttempts.mockReturnValueOnce(
      new Promise<number>((resolve) => {
        resolvePoll = resolve;
      }),
    );

    const firstPoll = worker.processExpiredAttempts();
    const overlappingPoll = await worker.processExpiredAttempts();

    expect(overlappingPoll).toBe(0);
    expect(service.processExpiredAttempts).toHaveBeenCalledTimes(1);

    resolvePoll(3);
    await expect(firstPoll).resolves.toBe(3);
  });

  it('waits for an in-flight poll before completing shutdown', async () => {
    let resolvePoll: (count: number) => void = () => undefined;
    service.processExpiredAttempts.mockReturnValueOnce(
      new Promise<number>((resolve) => {
        resolvePoll = resolve;
      }),
    );

    const poll = worker.processExpiredAttempts();
    let shutdownComplete = false;
    const shutdown = worker.onModuleDestroy().then(() => {
      shutdownComplete = true;
    });

    await Promise.resolve();
    expect(shutdownComplete).toBe(false);
    expect(await worker.processExpiredAttempts()).toBe(0);

    resolvePoll(2);
    await poll;
    await shutdown;
    expect(shutdownComplete).toBe(true);
  });

  it('logs only safe error metadata and allows a later poll after failure', async () => {
    service.processExpiredAttempts
      .mockRejectedValueOnce(new Error('answer content must not be logged'))
      .mockResolvedValueOnce(4);
    const logger = (worker as unknown as { logger: { warn: (message: string) => void } }).logger;
    const warnSpy = jest.spyOn(logger, 'warn');

    await expect(worker.processExpiredAttempts()).resolves.toBe(0);
    await expect(worker.processExpiredAttempts()).resolves.toBe(4);

    expect(service.processExpiredAttempts).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const warning = warnSpy.mock.calls[0]?.[0];
    expect(warning).toContain('attempt_expiration_poll_failed');
    expect(warning).not.toContain('answer content must not be logged');
  });
});
