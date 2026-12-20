import { Module } from '@nestjs/common';
import { CatalogosService } from './catalogos.service';
import { CatalogosController } from './catalogos.controller';
import { AdminCatalogosController } from './admin-catalogos.controller';
import { AdminCatalogosService } from './admin-catalogos.service';

@Module({
  providers: [CatalogosService,AdminCatalogosService],
  controllers: [CatalogosController,AdminCatalogosController]
})
export class CatalogosModule {}
