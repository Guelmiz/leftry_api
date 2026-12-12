import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { ReportesController } from './reportes.controller';
import { ReportesService } from './reportes.service';

@Module({
  imports: [InventarioModule], // AccesoEstablecimientoService
  controllers: [ReportesController],
  providers: [ReportesService],
})
export class ReportesModule {}