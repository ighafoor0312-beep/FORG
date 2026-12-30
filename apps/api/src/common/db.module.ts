import { Global, Inject, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { createDb, type DbHandle } from '@foroz/db';
import { CONFIG, type AppConfig } from '../config.js';
import { FieldCipher } from './field-cipher.js';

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
    { provide: FieldCipher, inject: [CONFIG], useFactory: (c: AppConfig) => new FieldCipher(c.FIELD_ENCRYPTION_KEY) },
    DbLifecycle,
  ],
  exports: [DB, FieldCipher],
})
export class DbModule {}
