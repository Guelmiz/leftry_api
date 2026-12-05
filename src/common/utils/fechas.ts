export const ZONA_HORARIA = 'America/Managua';

const DIAS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Día de la semana (0 = domingo) y hora "HH:mm" de una fecha, en hora de Managua */
export function partesLocales(fecha: Date): { dia: number; hora: string } {
  const formato = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA_HORARIA,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const partes = Object.fromEntries(formato.formatToParts(fecha).map((p) => [p.type, p.value]));
  return { dia: DIAS[partes.weekday], hora: `${partes.hour}:${partes.minute}` };
}

/** Convierte una columna TIME de Prisma (1970-01-01THH:mm:00Z) a "HH:mm" */
export const horaDeColumna = (valor: Date): string => valor.toISOString().substring(11, 16);