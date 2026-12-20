import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { IncidenciasController } from './incidencias.controller';
import { IncidenciasService } from './incidencias.service';
import { AdminIncidenciasController } from './admin-incidencias.controller';
import { AdminIncidenciasService } from './admin-incidencias.service';
import { AdminSuspensionController } from './admin-suspension.controller';
@Module({
  imports: [InventarioModule], // AccesoEstablecimientoService
  controllers: [IncidenciasController,AdminIncidenciasController,AdminSuspensionController],
  providers: [IncidenciasService,AdminIncidenciasService],
  exports: [IncidenciasService],
})
export class IncidenciasModule {}