import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { ComerciosController } from './comercios.controller';
import { AdminComerciosController } from './admin-comercios.controller';
import { ComerciosService } from './comercios.service';
import { PerfilComercioController } from './perfil-comercio.controller';
import { PerfilComercioService } from './perfil-comercio.service';
import { EncargadosService } from './encargados.service';
@Module({
  imports: [InventarioModule], // aporta AccesoEstablecimientoService
  controllers: [ComerciosController, AdminComerciosController, PerfilComercioController],
  providers: [ComerciosService, PerfilComercioService,EncargadosService],
})
export class ComerciosModule {}