import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ArchivosController } from './archivos.controller';
import { ArchivosService } from './archivos.service';
import { ALMACENAMIENTO } from './almacenamiento/almacenamiento.interface';
import { AlmacenamientoLocal } from './almacenamiento/almacenamiento-local';
import { AlmacenamientoCloudinary } from './almacenamiento/almacenamiento-cloudinary';

@Module({
  controllers: [ArchivosController],
  providers: [
    ArchivosService,
    {
      // Cambiar de disco local a Cloudinary es solo cambiar ALMACENAMIENTO en el .env
      provide: ALMACENAMIENTO,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        config.get<string>('ALMACENAMIENTO') === 'cloudinary'
          ? new AlmacenamientoCloudinary(config)
          : new AlmacenamientoLocal(config),
    },
  ],
  exports: [ArchivosService, ALMACENAMIENTO],
})
export class ArchivosModule {}