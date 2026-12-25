/**
 * Kodem API — orchestrates business logic and emits events.
 */

import { configureDatabaseEnv } from '@kodem/database';
import { describeAiChat } from '@kodem/platform/ai';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { compressResponses } from './app/compress-responses';
import { refuseBrotli } from './app/refuse-brotli';

configureDatabaseEnv(__dirname);

async function bootstrap() {
  const [{ Logger }, { NestFactory }, { AppModule }] = await Promise.all([
    import('@nestjs/common'),
    import('@nestjs/core'),
    import('./app/app.module'),
  ]);
  const ai = describeAiChat();
  Logger.log(
    `AI provider ${ai.provider}${ai.model ? ` (${ai.model})` : ''} key=${ai.configured ? 'set' : 'missing'}`,
  );

  // rawBody: webhook signatures (Meta) are computed over the exact bytes received.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  app.use(refuseBrotli());
  // A CSV import chunk (500 rows with notes) is larger than Express's 100kb default.
  app.useBodyParser('json', { limit: '2mb' });
  app.use(compressResponses());
  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);
  // Trust only private-network hops so req.ip is the real client, not the app container behind
  // the /api rewrite or the Azure Container Apps ingress. ACA environments can address those hops
  // from the CGNAT range (100.64.0.0/10), which Express does not count as 'uniquelocal'.
  app
    .getHttpAdapter()
    .getInstance()
    .set('trust proxy', 'loopback, linklocal, uniquelocal, 100.64.0.0/10');

  const appUrl = process.env['APP_URL'] ?? 'http://localhost:3000';
  const marketingUrl =
    process.env['MARKETING_URL'] ?? process.env['PUBLIC_SITE_URL'] ?? 'http://localhost:4321';
  const extraOrigins = (process.env['CORS_ORIGINS'] ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: [
      appUrl,
      marketingUrl,
      'http://localhost:3000',
      'http://localhost:4321',
      ...extraOrigins,
    ],
    credentials: true,
  });

  const port = process.env.PORT || 3333;
  const { ensurePlatformSuperAdmin } = await import(
    './app/admin/ensure-platform-super-admin'
  );
  await ensurePlatformSuperAdmin();
  await app.listen(port);
  Logger.log(`Kodem API running at http://localhost:${port}/${globalPrefix}`);
}

bootstrap();
