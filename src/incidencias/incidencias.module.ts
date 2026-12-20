import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { IncidenciasController } from './incidencias.controller';
import { IncidenciasService } from './incidencias.service';

@Module({
  imports: [InventarioModule], // AccesoEstablecimientoService
  controllers: [IncidenciasController],
  providers: [IncidenciasService],
  exports: [IncidenciasService],
})
export class IncidenciasModule {}