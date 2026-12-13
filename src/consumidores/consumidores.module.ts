import { Module } from '@nestjs/common';
import { ConsumidoresController } from './consumidores.controller';
import { ConsumidoresService } from './consumidores.service';

@Module({
  controllers: [ConsumidoresController],
  providers: [ConsumidoresService],
})
export class ConsumidoresModule {}