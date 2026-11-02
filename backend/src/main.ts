import 'reflect-metadata';
import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp, setupSwagger } from './bootstrap';
import type { Env } from './config/env';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  const config = app.get(ConfigService<Env, true>);
  if (config.get('SWAGGER_ENABLED', { infer: true })) setupSwagger(app);
  app.enableShutdownHooks();
  const port = config.get('PORT', { infer: true });
  await app.listen(port);
  Logger.log(`InfraCore API listening on http://localhost:${port}/api/v1  (docs: /api/docs)`, 'Bootstrap');
}
bootstrap().catch((e) => {
  console.error(e);
  process.exit(1);
});
