import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { EVENTOS } from '../tiempo-real/evento';
import { SISTEMA_EMAIL } from '../common/utils/sistema';

/** Estados en los que una publicación todavía puede expirar */
const ESTADOS_VIGENTES = ['ACTIVA', 'AGOTADA', 'PAUSADA'] as const;
const TAMANO_LOTE = 100;

export interface ResumenExpiracion {
  expiradas: number;
  no_retiradas: number;
  errores: number;
}

/** HU-011: expiración automática de publicaciones y reservas no retiradas */
@Injectable()
export class ExpiracionService {
  private readonly logger = new Logger(ExpiracionService.name);
  private idSistema: string | null = null;
  private ejecutando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly eventos: EventEmitter2,
  ) {}

  /** Se ejecuta cada minuto; si la ejecución anterior sigue en curso, se omite */
  @Cron(CronExpression.EVERY_MINUTE, { name: 'expiracion-publicaciones' })
  async ejecutar() {
    if (this.ejecutando) return;
    this.ejecutando = true;
    try {
      const r = await this.procesarVencidas();
      if (r.expiradas > 0 || r.errores > 0) {
        this.logger.log(
          `Expiradas: ${r.expiradas} · Reservas no retiradas: ${r.no_retiradas} · Errores: ${r.errores}`,
        );
      }
    } finally {
      this.ejecutando = false;
    }
  }

  async procesarVencidas(): Promise<ResumenExpiracion> {
    const resumen: ResumenExpiracion = { expiradas: 0, no_retiradas: 0, errores: 0 };

    const idSistema = await this.obtenerIdSistema();
    if (!idSistema) {
      this.logger.error(`No existe el usuario técnico ${SISTEMA_EMAIL}: ejecute el seed (npx prisma db seed)`);
      return resumen;
    }

    const ahora = new Date();
    const vencidas = await this.prisma.publicacion.findMany({
      where: { estado: { in: [...ESTADOS_VIGENTES] }, fin_retiro: { lte: ahora } },
      select: { id_publicacion: true, estado: true },
      orderBy: { fin_retiro: 'asc' },
      take: TAMANO_LOTE,
    });

    for (const pub of vencidas) {
      try {
        const noRetiradas = await this.prisma.$transaction(async (tx) => {
          // Condicionado: si otro proceso ya la expiró, no se repite nada
          const { count } = await tx.publicacion.updateMany({
            where: {
              id_publicacion: pub.id_publicacion,
              estado: { in: [...ESTADOS_VIGENTES] },
              fin_retiro: { lte: ahora },
            },
            data: { estado: 'EXPIRADA' },
          });
          if (count === 0) return null;

          await tx.historialPublicacion.create({
            data: {
              id_publicacion: pub.id_publicacion,
              id_usuario: idSistema,
              estado_anterior: pub.estado,
              estado_nuevo: 'EXPIRADA',
              observacion: 'Expirada automáticamente al vencer la ventana de retiro',
            },
          });

          const pendientes = await tx.pedido.findMany({
            where: { id_publicacion: pub.id_publicacion, estado: 'PENDIENTE_RETIRO' },
            select: { id_pedido: true },
          });
          if (pendientes.length === 0) return 0;

          const ids = pendientes.map((p) => p.id_pedido);
          await tx.pedido.updateMany({
            where: { id_pedido: { in: ids }, estado: 'PENDIENTE_RETIRO' },
            data: { estado: 'NO_RETIRADA' },
          });
          await tx.historialPedido.createMany({
            data: ids.map((id) => ({
              id_pedido: id,
              id_usuario: idSistema,
              estado_anterior: 'PENDIENTE_RETIRO' as const,
              estado_nuevo: 'NO_RETIRADA' as const,
              observacion: 'No retirada dentro de la ventana de retiro',
            })),
          });
          return ids.length;
        });

        if (noRetiradas === null) continue;

        resumen.expiradas++;
        resumen.no_retiradas += noRetiradas;
        // Solo después de confirmar la transacción: el catálogo en vivo retira la oferta
        this.eventos.emit(EVENTOS.STOCK_CAMBIADO, { id_publicacion: pub.id_publicacion });
      } catch (e) {
        resumen.errores++;
        this.logger.error(`No se pudo expirar la publicación ${pub.id_publicacion}`, e as Error);
      }
    }

    return resumen;
  }

  private async obtenerIdSistema(): Promise<string | null> {
    if (this.idSistema) return this.idSistema;
    const sistema = await this.prisma.usuario.findUnique({
      where: { correo: SISTEMA_EMAIL },
      select: { id_usuario: true },
    });
    this.idSistema = sistema?.id_usuario ?? null;
    return this.idSistema;
  }
}