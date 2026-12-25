import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import helmet from 'helmet';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';


async function bootstrap() {
   const app = await NestFactory.create<NestExpressApplication>(AppModule);
   // Imágenes subidas en modo local (ALMACENAMIENTO=local): públicas en /uploads/…
   app.useStaticAssets(join(process.cwd(), process.env.UPLOADS_DIR ?? 'uploads'), { prefix: '/uploads/' });
     app.use(
    helmet({
      // La API responde JSON; la CSP aplica a páginas HTML y bloquearía la interfaz de Swagger
      contentSecurityPolicy: false,
      // Permite que el frontend (otro origen) muestre las imágenes de /uploads
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.useGlobalFilters(new PrismaExceptionFilter());
  
  app.setGlobalPrefix('api/v1');


  app.enableCors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3001',
    credentials: true,
  });

  
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,            
      forbidNonWhitelisted: true, 
      transform: true,           
    }),
  );


  const config = new DocumentBuilder()
    .setTitle('Leftry API')
    .setDescription('API REST del sistema de comercialización de excedentes alimentarios HORECA')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();