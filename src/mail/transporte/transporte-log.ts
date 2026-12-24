import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MensajeCorreo, ResultadoEnvio, TransporteCorreo } from './transporte.interface';

/** Sin servidor de correo: escribe el mensaje en la consola (pruebas y desarrollo sin configurar) */
export class TransporteLog implements TransporteCorreo {
  private readonly logger = new Logger('Correo');

  async enviar(m: MensajeCorreo): Promise<ResultadoEnvio> {
    this.logger.log(`Para: ${m.para} · Asunto: ${m.asunto}\n${m.texto}`);
    return { id: `log-${randomUUID()}` };
  }
}