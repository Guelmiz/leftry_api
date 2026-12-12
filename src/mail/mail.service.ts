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
    async enviarComercioAprobado(correo: string, nombre: string, comercio: string): Promise<void> {
    // TODO: reemplazar por envío real de correo
    this.logger.log(`[DEV] Bienvenida para ${nombre} <${correo}>: el comercio "${comercio}" fue aprobado y ya puede publicar`);
  }

  async enviarComercioRechazado(correo: string, nombre: string, comercio: string, motivo: string): Promise<void> {
    // TODO: reemplazar por envío real de correo
    this.logger.log(`[DEV] Rechazo para ${nombre} <${correo}>: el comercio "${comercio}" fue rechazado. Motivo: ${motivo}`);
  }
    /** HU-004: invitación al encargado para establecer su contraseña */
  async enviarInvitacionEncargado(correo: string, nombre: string, establecimiento: string, token: string) {
    const enlace = `${process.env.FRONTEND_URL ?? 'http://localhost:3001'}/restablecer-contrasena?token=${token}`;
    // Mientras no haya proveedor de correo real, se registra en el log
    console.log(
      `[MAIL] Para: ${correo}\n` +
        `Asunto: Te asignaron como encargado de ${establecimiento} en Leftry\n` +
        `Hola ${nombre}: establece tu contraseña (válido 72 h): ${enlace}`,
    );
  }
}