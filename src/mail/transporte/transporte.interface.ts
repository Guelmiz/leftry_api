export interface MensajeCorreo {
  para: string;
  asunto: string;
  html: string;
  texto: string;
}

export interface ResultadoEnvio {
  id: string;
  /** Solo en buzones de prueba como Ethereal: enlace para ver el correo en el navegador */
  vista_previa?: string;
}

/** Contrato común: MailService no sabe si el correo sale por SMTP o solo se escribe en el log */
export interface TransporteCorreo {
  enviar(mensaje: MensajeCorreo): Promise<ResultadoEnvio>;
}

export const TRANSPORTE_CORREO = Symbol('TRANSPORTE_CORREO');