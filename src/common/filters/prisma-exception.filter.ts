import { ArgumentsHost, Catch, ExceptionFilter, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';

const NOMBRE_ESTADO: Record<number, string> = {
  400: 'Bad Request',
  404: 'Not Found',
  409: 'Conflict',
  500: 'Internal Server Error',
};

/** Campos involucrados, según cómo los informe Prisma (con o sin adaptador de driver) */
function campos(meta: any): string {
  const target = meta?.target ?? meta?.driverAdapterError?.cause?.constraint?.fields;
  if (Array.isArray(target)) return target.join(', ');
  return typeof target === 'string' ? target : '';
}

const TRADUCCIONES: Record<string, { estado: number; mensaje: (meta: unknown) => string }> = {
  P2002: {
    estado: 409,
    mensaje: (meta) => `Ya existe un registro con ese valor${campos(meta) ? ` (${campos(meta)})` : ''}`,
  },
  P2003: { estado: 409, mensaje: () => 'La operación hace referencia a un registro inexistente o que está en uso' },
  P2025: { estado: 404, mensaje: () => 'El registro solicitado no existe' },
  P2000: { estado: 400, mensaje: () => 'Un valor excede la longitud permitida' },
  P2004: { estado: 400, mensaje: () => 'Los datos no cumplen una regla de integridad de la base de datos' },
};

/**
 * Red de seguridad: los servicios ya validan los casos esperados, pero si un error de Prisma
 * escapa, se responde con un código HTTP adecuado y sin exponer detalles internos.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const traduccion = TRADUCCIONES[error.code];

    if (!traduccion) {
      this.logger.error(`Error de Prisma no controlado (${error.code})`, error.stack);
      return res.status(500).json({ statusCode: 500, message: 'Error interno del servidor', error: NOMBRE_ESTADO[500] });
    }

    return res.status(traduccion.estado).json({
      statusCode: traduccion.estado,
      message: traduccion.mensaje(error.meta),
      error: NOMBRE_ESTADO[traduccion.estado],
    });
  }
}