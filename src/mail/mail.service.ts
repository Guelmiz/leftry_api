import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TRANSPORTE_CORREO } from './transporte/transporte.interface';
import type { TransporteCorreo } from './transporte/transporte.interface';
import { ContenidoCorreo, plantillaCorreo } from './plantilla';

/** Correos transaccionales de Leftry; el transporte (log o SMTP) se elige en el .env */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly frontend: string;

  constructor(
    @Inject(TRANSPORTE_CORREO) private readonly transporte: TransporteCorreo,
    config: ConfigService,
  ) {
    this.frontend = (config.get<string>('FRONTEND_URL') ?? 'http://localhost:3001').replace(/\/+$/, '');
  }

  /** HU-002: activación de la cuenta del consumidor */
  enviarActivacion(correo: string, nombre: string, token: string): Promise<void> {
    return this.enviar(correo, 'Activa tu cuenta en Leftry', {
      titulo: 'Activa tu cuenta',
      saludo: `Hola ${nombre}`,
      parrafos: [
        'Gracias por registrarte en Leftry, la plataforma para rescatar excedentes de alimentos de hoteles, restaurantes y cafeterías de Managua.',
        'Para empezar a reservar ofertas, confirma tu correo con el siguiente botón.',
      ],
      boton: { texto: 'Activar mi cuenta', url: this.enlace('activar-cuenta', token) },
      nota: 'El enlace vence en 24 horas. Si no creaste esta cuenta, ignora este mensaje.',
    });
  }

  /** HU-006: recuperación de contraseña */
  enviarRecuperacion(correo: string, nombre: string, token: string): Promise<void> {
    return this.enviar(correo, 'Restablece tu contraseña de Leftry', {
      titulo: 'Restablece tu contraseña',
      saludo: `Hola ${nombre}`,
      parrafos: ['Recibimos una solicitud para restablecer la contraseña de tu cuenta.'],
      boton: { texto: 'Crear nueva contraseña', url: this.enlace('restablecer-contrasena', token) },
      nota: 'El enlace vence en 30 minutos y solo puede usarse una vez. Si no lo solicitaste, ignora este mensaje: tu contraseña no cambiará.',
    });
  }

  /** HU-021: aprobación del comercio */
  enviarComercioAprobado(correo: string, nombre: string, comercio: string): Promise<void> {
    return this.enviar(correo, 'Tu comercio fue aprobado en Leftry', {
      titulo: '¡Tu comercio fue aprobado!',
      saludo: `Hola ${nombre}`,
      parrafos: [
        `La administración de Leftry validó los datos de ${comercio}.`,
        'Ya puedes iniciar sesión, registrar tus productos y publicar tus excedentes del día.',
      ],
      boton: { texto: 'Ir a Leftry', url: this.frontend },
    });
  }

  /** HU-021: rechazo del comercio */
  enviarComercioRechazado(correo: string, nombre: string, comercio: string, motivo: string): Promise<void> {
    return this.enviar(correo, 'Tu solicitud de comercio en Leftry fue rechazada', {
      titulo: 'Solicitud rechazada',
      saludo: `Hola ${nombre}`,
      parrafos: [
        `Revisamos la solicitud de registro de ${comercio} y no pudo ser aprobada.`,
        `Motivo: ${motivo}`,
        'Si corriges la información, puedes registrarte nuevamente.',
      ],
    });
  }

  /** HU-004: invitación al encargado para establecer su contraseña */
  enviarInvitacionEncargado(correo: string, nombre: string, establecimiento: string, token: string): Promise<void> {
    return this.enviar(correo, `Te asignaron como encargado de ${establecimiento} en Leftry`, {
      titulo: 'Bienvenido al equipo',
      saludo: `Hola ${nombre}`,
      parrafos: [
        `Te asignaron como encargado de ${establecimiento} en Leftry.`,
        'Desde tu cuenta podrás gestionar las ofertas del local, ver las reservas entrantes y validar los códigos PIN de retiro.',
        'Para empezar, crea tu contraseña con el siguiente botón.',
      ],
      boton: { texto: 'Crear mi contraseña', url: this.enlace('restablecer-contrasena', token) },
      nota: 'El enlace vence en 72 horas.',
    });
  }

  // ============================================================= Auxiliares
  private enlace(ruta: string, token: string) {
    return `${this.frontend}/${ruta}?token=${encodeURIComponent(token)}`;
  }

  /** Envío tolerante a fallos: un servidor de correo caído no debe revertir la operación ya guardada */
  private async enviar(para: string, asunto: string, contenido: ContenidoCorreo): Promise<void> {
    const { html, texto } = plantillaCorreo(contenido);
    try {
      await this.transporte.enviar({ para, asunto, html, texto });
    } catch (e) {
      this.logger.error(`No se pudo enviar "${asunto}" a ${para}`, e as Error);
    }
  }
}