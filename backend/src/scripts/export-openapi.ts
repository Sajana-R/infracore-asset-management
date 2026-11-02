/** Writes the OpenAPI 3 document to backend/openapi.json (commit it: Members 2 & 3 build against it). */
import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { AppModule } from '../app.module';
import { buildOpenApi, configureApp } from '../bootstrap';

async function main() {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureApp(app);
  const out = join(__dirname, '..', '..', 'openapi.json');
  writeFileSync(out, JSON.stringify(buildOpenApi(app), null, 2));
  console.log(`OpenAPI written to ${out}`);
  await app.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
