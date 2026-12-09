import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { ReservasService } from './reservas.service';
import { ReservasController } from './reservas.controller';
import { ReservasComercioController } from './reservas-comercio.controller';
import { EntregasController } from './entregas.controller';
import { EntregasService } from './entregas.service';

@Module({
  imports: [InventarioModule], // aporta AccesoEstablecimientoService
   controllers: [ReservasController, ReservasComercioController, EntregasController],
  providers: [ReservasService, EntregasService],
})
export class ReservasModule {}