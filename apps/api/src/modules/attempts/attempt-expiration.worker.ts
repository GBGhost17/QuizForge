import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AttemptsService } from './attempts.service';

@Injectable()
export class AttemptExpirationWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AttemptExpirationWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | null = null;
  private isShuttingDown = false;

  constructor(private readonly attemptsService: AttemptsService) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.processExpiredAttempts(), 10_000);
    this.timer.unref();
    void this.processExpiredAttempts();
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    if (this.timer) clearInterval(this.timer);
    await this.inFlight;
  }

  async processExpiredAttempts(): Promise<number> {
    if (this.isShuttingDown || this.inFlight) return 0;

    let processedCount = 0;
    const poll = this.attemptsService
      .processExpiredAttempts()
      .then((count) => {
        processedCount = count;
      })
      .catch((error: unknown) => {
        const errorType = error instanceof Error ? error.constructor.name : typeof error;
        this.logger.warn(JSON.stringify({ event: 'attempt_expiration_poll_failed', errorType }));
      });
    this.inFlight = poll.finally(() => {
      this.inFlight = null;
    });
    await this.inFlight;
    return processedCount;
  }
}
