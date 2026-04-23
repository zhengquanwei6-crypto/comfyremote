import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Queue, QueueEvents } from 'bullmq';

import { RedisService } from '../redis/redis.service';

export const JOB_QUEUE_NAME = 'comfy.jobs';

export interface JobQueuePayload {
  jobId: string;
}

@Injectable()
export class JobQueue implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobQueue.name);
  private queue!: Queue<JobQueuePayload>;
  private events!: QueueEvents;

  constructor(private readonly redis: RedisService) {}

  onModuleInit(): void {
    const connection = this.redis.duplicate();
    this.queue = new Queue<JobQueuePayload>(JOB_QUEUE_NAME, { connection });
    const eventsConn = this.redis.duplicate();
    this.events = new QueueEvents(JOB_QUEUE_NAME, { connection: eventsConn });
    this.events.on('failed', ({ jobId, failedReason }) => {
      this.logger.warn(`bull job ${jobId} failed: ${failedReason}`);
    });
    this.logger.log(`Queue ready: ${JOB_QUEUE_NAME}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.events?.close();
    await this.queue?.close();
  }

  async enqueue(jobId: string): Promise<void> {
    await this.queue.add(
      'process',
      { jobId },
      {
        jobId, // dedupe against duplicate enqueues of the same business job id
        attempts: 1,
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 500 },
      },
    );
  }

  /**
   * Remove a business job from the queue if it is still waiting. Returns
   * `true` if the job was actually removed (i.e. it had not yet started).
   * Returns `false` when the bull job is missing or already taken by a
   * worker (BullMQ refuses to remove an active job).
   */
  async removeJob(jobId: string): Promise<boolean> {
    const job = await this.queue.getJob(jobId);
    if (!job) return false;
    try {
      await job.remove();
      return true;
    } catch (err) {
      this.logger.warn(
        `failed to remove bull job ${jobId}: ${(err as Error).message}`,
      );
      return false;
    }
  }

  async getCounts(): Promise<{
    waiting: number;
    active: number;
    delayed: number;
    completed: number;
    failed: number;
  }> {
    const counts = await this.queue.getJobCounts(
      'waiting',
      'active',
      'delayed',
      'completed',
      'failed',
    );
    return {
      waiting: counts.waiting ?? 0,
      active: counts.active ?? 0,
      delayed: counts.delayed ?? 0,
      completed: counts.completed ?? 0,
      failed: counts.failed ?? 0,
    };
  }
}
