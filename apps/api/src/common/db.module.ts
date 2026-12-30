import { Global, Inject, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { createDb, type DbHandle } from '@foroz/db';
import { CONFIG, type AppConfig } from '../config.js';

export const DB = Symbol('DB');

@Injectable()
class DbLifecycle implements OnModuleDestroy {
  constructor(@Inject(DB) private readonly handle: DbHandle) {}
  async onModuleDestroy() {
    await this.handle.close();
  }
}

@Global()
@Module({
  providers: [
    { provide: DB, inject: [CONFIG], useFactory: (c: AppConfig) => createDb(c.DATABASE_URL) },
    DbLifecycle,
  ],
  exports: [DB],
})
export class DbModule {}
