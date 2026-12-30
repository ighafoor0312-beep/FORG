import { type DynamicModule, Module, type Provider } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CONFIG, type AppConfig } from './config.js';
import { DbModule } from './common/db.module.js';
import { OriginGuard } from './common/origin.guard.js';
import { IdentityModule } from './identity/index.js';
import { MeController } from './me/index.js';
import { TenancyModule } from './tenancy/index.js';
import { ProgramsModule } from './programs/index.js';
import { ApplicationsModule } from './applications/index.js';
import { ConsentsModule } from './consents/index.js';
import { EnrollmentModule } from './enrollment/index.js';
import { PortalModule } from './portal/index.js';

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    const shared: Provider[] = [
      { provide: CONFIG, useValue: config },
    ];
    return {
      module: AppModule,
      global: true,
      imports: [
        ThrottlerModule.forRoot([
          { name: 'default', ttl: 60_000, limit: 300 },
          {
            name: 'auth',
            ttl: 60_000,
            limit: config.AUTH_RATE_LIMIT,
            // Strict limit for sign-in routes only.
            skipIf: (ctx) => !ctx.switchToHttp().getRequest<{ path: string }>().path.startsWith('/api/v1/auth/'),
          },
        ]),
        DbModule,
        IdentityModule,
        TenancyModule,
        ProgramsModule,
        ApplicationsModule,
        ConsentsModule,
        EnrollmentModule, PortalModule,
      ],
      controllers: [MeController],
      providers: [
        ...shared,
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: OriginGuard },
      ],
      exports: shared,
    };
  }
}
