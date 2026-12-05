import { createHash, randomBytes, randomInt } from 'crypto';

export const COSTO_BCRYPT = 12;
export const VERSION_TERMINOS = '1.0';
export const HORAS_VIGENCIA_ACTIVACION = 24;

/** Token aleatorio en hexadecimal (32 bytes = 64 caracteres) */
export const generarToken = (bytes = 32): string => randomBytes(bytes).toString('hex');

/** Hash SHA-256 de un token: es lo único que se guarda en la base de datos */
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Convierte "HH:mm" al formato que Prisma usa para columnas TIME */
export const aHora = (hhmm: string): Date => new Date(`1970-01-01T${hhmm}:00.000Z`);

/** Sin 0/O ni 1/I: se confunden al dictar el PIN en el mostrador */
const ALFABETO_PIN = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** PIN de reserva aleatorio y criptográficamente seguro (HU-016) */
export const generarPin = (longitud = 6): string =>
  Array.from({ length: longitud }, () => ALFABETO_PIN[randomInt(ALFABETO_PIN.length)]).join('');