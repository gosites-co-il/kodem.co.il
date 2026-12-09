/**
 * Kodem API — orchestrates business logic and emits events.
 */

import { configureDatabaseEnv } from '@kodem/database';
import { describeAiChat } from '@kodem/platform/ai';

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
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);
  // Azure Container Apps sits behind one ingress hop: trust it so req.ip is the client IP.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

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
