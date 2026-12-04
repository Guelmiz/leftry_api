import { Module } from '@nestjs/common';
import { ComerciosService } from './comercios.service';
import { ComerciosController } from './comercios.controller';
import { AdminComerciosController } from './admin-comercios.controller';

@Module({
  controllers: [ComerciosController, AdminComerciosController],
  providers: [ComerciosService],
})
export class ComerciosModule {}