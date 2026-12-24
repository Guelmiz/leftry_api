import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';
import { TRANSPORTE_CORREO } from './transporte/transporte.interface';
import { TransporteLog } from './transporte/transporte-log';
import { TransporteSmtp } from './transporte/transporte-smtp';

@Global()
@Module({
  providers: [
    MailService,
    {
      // Cambiar de consola a envío real es solo cambiar MAIL_TRANSPORTE en el .env
      provide: TRANSPORTE_CORREO,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        config.get<string>('MAIL_TRANSPORTE') === 'smtp' ? new TransporteSmtp(config) : new TransporteLog(),
    },
  ],
  exports: [MailService],
})
export class MailModule {}