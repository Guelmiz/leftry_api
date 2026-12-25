import { Module } from '@nestjs/common';
import { ExpiracionService } from './expiracion.service';

@Module({
  providers: [ExpiracionService],
})
export class TareasModule {}