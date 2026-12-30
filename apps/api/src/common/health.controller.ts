import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import type { DbHandle } from '@foroz/db';
import { DB } from './db.module.js';

/** For the platform's uptime checks and load balancer: is the API up and can it reach the database? */
@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(@Inject(DB) private readonly handle: DbHandle) {}

  @Get()
  async check() {
    try {
      await this.handle.db.execute(sql`select 1`);
    } catch {
      throw new ServiceUnavailableException({ detail: 'Database unreachable.' });
    }
    return { status: 'ok' };
  }
}
