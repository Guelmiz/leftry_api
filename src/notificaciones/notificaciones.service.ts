
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ListarNotificacionesQueryDto } from './dto/listar-notificaciones-query.dto';

const POR_PAGINA_DEFECTO = 20;

/** Bandeja de notificaciones de cualquier usuario autenticado */
@Injectable()
export class NotificacionesService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(idUsuario: string, q: ListarNotificacionesQueryDto) {
    const pagina = q.pagina ?? 1;
    const porPagina = q.por_pagina ?? POR_PAGINA_DEFECTO;
    const where = { id_usuario: idUsuario, ...(q.solo_no_leidas ? { leida: false } : {}) };

    const [datos, total, noLeidas] = await Promise.all([
      this.prisma.notificacion.findMany({
        where,
        orderBy: { fecha_creacion: 'desc' },
        skip: (pagina - 1) * porPagina,
        take: porPagina,
        select: {
          id_notificacion: true,
          id_pedido: true,
          tipo: true,
          titulo: true,
          mensaje: true,
          leida: true,
          fecha_creacion: true,
        },
      }),
      this.prisma.notificacion.count({ where }),
      this.prisma.notificacion.count({ where: { id_usuario: idUsuario, leida: false } }),
    ]);

    return { total, no_leidas: noLeidas, pagina, por_pagina: porPagina, datos };
  }

  async contarNoLeidas(idUsuario: string) {
    const noLeidas = await this.prisma.notificacion.count({ where: { id_usuario: idUsuario, leida: false } });
    return { no_leidas: noLeidas };
  }

  /** Idempotente; el filtro por usuario impide marcar notificaciones ajenas */
  async marcarLeida(idNotificacion: string, idUsuario: string) {
    const { count } = await this.prisma.notificacion.updateMany({
      where: { id_notificacion: idNotificacion, id_usuario: idUsuario },
      data: { leida: true },
    });
    if (count === 0) throw new NotFoundException('La notificación no existe');
    return { id_notificacion: idNotificacion, leida: true };
  }

  async marcarTodas(idUsuario: string) {
    const { count } = await this.prisma.notificacion.updateMany({
      where: { id_usuario: idUsuario, leida: false },
      data: { leida: true },
    });
    return { actualizadas: count };
  }
}