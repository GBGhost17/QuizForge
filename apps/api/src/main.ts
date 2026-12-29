import 'reflect-metadata';
import type { IncomingMessage } from 'node:http';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { loadEnv } from './config/env';
import { createRateLimiter } from './http/rate-limit';
import { requestContext } from './http/request-context';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.enableShutdownHooks();

  app.set('trust proxy', env.TRUST_PROXY);
  app.use(requestContext);
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'Retry-After', 'Content-Disposition'],
  });
  app.use(createRateLimiter());
  app.useBodyParser('json', {
    limit: '2.5mb',
    type: (req: IncomingMessage) =>
      /^\/api\/v1\/imports\/markdown\/(?:parse|commit)\/?(?:\?|$)/i.test(req.url ?? '') &&
      /^application\/json\s*(?:;|$)/i.test(req.headers['content-type'] ?? ''),
  });
  app.useBodyParser('json', { limit: '100kb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '100kb' });
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );

  if (env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('QuizForge API')
      .setDescription('QuizForge REST API (v1)')
      .setVersion('0.0.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
  }

  await app.listen(env.API_PORT, '0.0.0.0');
}

void bootstrap();
