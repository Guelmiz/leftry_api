import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { ResenasController } from './resenas.controller';
import { ResenasService } from './resenas.service';

@Module({
  imports: [InventarioModule], // AccesoEstablecimientoService
  controllers: [ResenasController],
  providers: [ResenasService],
  exports: [ResenasService],
})
export class ResenasModule {}