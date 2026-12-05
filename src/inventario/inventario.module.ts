import { Module } from '@nestjs/common';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { ProductosService } from './productos.service';
import { ProductosController } from './productos.controller';

@Module({
  controllers: [ProductosController],
  providers: [AccesoEstablecimientoService, ProductosService],
  exports: [AccesoEstablecimientoService],
})
export class InventarioModule {}    