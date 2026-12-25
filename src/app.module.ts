import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { PrismaModule } from './prisma/prisma.module';
import { MailModule } from './mail/mail.module';
import { AuthModule } from './auth/auth.module';
import { ComerciosModule } from './comercios/comercios.module';
import { CatalogosModule } from './catalogos/catalogos.module';
import { InventarioModule } from './inventario/inventario.module';
import { OfertasModule } from './ofertas/ofertas.module';
import { ReservasModule } from './reservas/reservas.module';
import { TiempoRealModule } from './tiempo-real/tiempo-real.module';
import { ReportesModule } from './reportes/reportes.module';
import { ConsumidoresModule } from './consumidores/consumidores.module';
import { NotificacionesModule } from './notificaciones/notificaciones.module';
import { IncidenciasModule } from './incidencias/incidencias.module';
import { ResenasModule } from './resenas/resenas.module';
import { ArchivosModule } from './archivos/archivos.module';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { validarEntorno } from './config/validar-entorno';
import { ThrottlerHttpGuard } from './common/guards/throttler-http.guard';
import { ScheduleModule } from '@nestjs/schedule';
import { TareasModule } from './tareas/tareas.module';


@Module({
  imports: [
        ConfigModule.forRoot({ isGlobal: true, validate: validarEntorno }),
    EventEmitterModule.forRoot(), // eventos internos del dominio (global)
    PrismaModule,
    MailModule,
    AuthModule,
    ComerciosModule,
    CatalogosModule,
    InventarioModule,
    OfertasModule,
    ReservasModule,
    TiempoRealModule,
    ReportesModule,
    ConsumidoresModule,
    NotificacionesModule,
    IncidenciasModule,
    ResenasModule,
    ArchivosModule,
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }], // 120 peticiones por minuto por IP
      errorMessage: 'Demasiadas solicitudes. Intente de nuevo en un momento.',
    }),
    ScheduleModule.forRoot(),
    TareasModule

  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerHttpGuard }],
})

export class AppModule {}