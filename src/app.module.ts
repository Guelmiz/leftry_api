import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { MailModule } from './mail/mail.module';
import { AuthModule } from './auth/auth.module';
import { ComerciosModule } from './comercios/comercios.module';
import { CatalogosModule } from './catalogos/catalogos.module';
import { InventarioModule } from './inventario/inventario.module';
import { ReservasModule } from './reservas/reservas.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    MailModule,
    AuthModule,
    ComerciosModule,
    CatalogosModule,
    InventarioModule,
    ReservasModule,
  ],
})
export class AppModule {}