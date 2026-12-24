import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, getTestMessageUrl, Transporter } from 'nodemailer';
import { MensajeCorreo, ResultadoEnvio, TransporteCorreo } from './transporte.interface';

/** Envío real por SMTP: Ethereal en desarrollo; Gmail, Resend, Brevo, etc. en producción */
export class TransporteSmtp implements TransporteCorreo {
  private readonly logger = new Logger('Correo');
  private readonly transporter: Transporter;
  private readonly remitente: string;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    if (!host) throw new Error('MAIL_TRANSPORTE=smtp requiere SMTP_HOST');

    const user = config.get<string>('SMTP_USER');
    this.remitente = config.get<string>('MAIL_FROM') ?? 'Leftry <no-responder@leftry.ni>';
    this.transporter = createTransport({
      host,
      port: Number(config.get<string>('SMTP_PORT') ?? 587),
      secure: config.get<string>('SMTP_SECURE') === 'true',
      ...(user ? { auth: { user, pass: config.get<string>('SMTP_PASS') } } : {}),
    });
  }

  async enviar(m: MensajeCorreo): Promise<ResultadoEnvio> {
    const info = await this.transporter.sendMail({
      from: this.remitente,
      to: m.para,
      subject: m.asunto,
      html: m.html,
      text: m.texto,
    });

    const vistaPrevia = getTestMessageUrl(info) || undefined;
    if (vistaPrevia) this.logger.log(`Vista previa (${m.asunto}): ${vistaPrevia}`);

    return { id: info.messageId, ...(vistaPrevia ? { vista_previa: vistaPrevia } : {}) };
  }
}