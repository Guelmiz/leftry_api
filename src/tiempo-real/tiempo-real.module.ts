import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InventarioModule } from '../inventario/inventario.module';
import { TiempoRealGateway } from './tiempo-real.gateway';
import { TiempoRealListener } from './tiempo-real.listener';

@Module({
  imports: [AuthModule, InventarioModule], // JwtService y AccesoEstablecimientoService
  providers: [TiempoRealGateway, TiempoRealListener],
})
export class TiempoRealModule {}