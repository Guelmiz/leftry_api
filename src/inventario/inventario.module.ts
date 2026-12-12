import { Module } from '@nestjs/common';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { ProductosService } from './productos.service';
import { ProductosController } from './productos.controller';
import { PublicacionesService } from './publicaciones.service';
import { PublicacionesController } from './publicaciones.controller';
import { PublicacionesEstablecimientoController } from './publicaciones-establecimiento.controller';
@Module({
  controllers: [ProductosController, PublicacionesController, PublicacionesEstablecimientoController],
  providers: [AccesoEstablecimientoService, ProductosService, PublicacionesService],
  exports: [AccesoEstablecimientoService],
})
export class InventarioModule {}