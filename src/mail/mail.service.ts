import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  async enviarActivacion(correo: string, nombre: string, token: string): Promise<void> {
    const url = `${this.config.get('FRONTEND_URL')}/activar-cuenta?token=${token}`;
    this.logger.log(`[DEV] Activación para ${nombre} <${correo}>: ${url}`);
  }
    async enviarRecuperacion(correo: string, nombre: string, token: string): Promise<void> {
    const url = `${this.config.get('FRONTEND_URL')}/restablecer-contrasena?token=${token}`;
    // TODO: reemplazar por envío real de correo
    this.logger.log(`[DEV] Recuperación de contraseña para ${nombre} <${correo}>: ${url}`);
  }
}