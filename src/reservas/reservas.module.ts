import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { ReservasService } from './reservas.service';
import { ReservasController } from './reservas.controller';
import { ReservasComercioController } from './reservas-comercio.controller';

@Module({
  imports: [InventarioModule], // aporta AccesoEstablecimientoService
  controllers: [ReservasController, ReservasComercioController],
  providers: [ReservasService],
})
export class ReservasModule {}