import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { ResenasController } from './resenas.controller';
import { ResenasService } from './resenas.service';
import { ModeracionService } from './moderacion.service';
import { AdminResenasController } from './admin-resenas.controller';

@Module({
  imports: [InventarioModule], // AccesoEstablecimientoService
  controllers: [ResenasController,AdminResenasController],
  providers: [ResenasService,ModeracionService],
  exports: [ResenasService],
})
export class ResenasModule {}