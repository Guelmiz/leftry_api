import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { EVENTOS } from '../tiempo-real/evento';
import { ListarIncidenciasAdminQueryDto, ResolverIncidenciaDto } from './dto/admin-incidencias.dto';

const ESTADOS_ACTIVOS = ['ABIERTA', 'EN_REVISION'] as const;
const PUBLICACIONES_VIGENTES = ['ACTIVA', 'AGOTADA', 'PAUSADA'] as const;
const POR_PAGINA_DEFECTO = 20;
const DIAS_SUSPENSION_CONSUMIDOR = 7;
const MS_POR_DIA = 24 * 3_600_000;

// ---------------------------------------------------------------- Regla D5
const LIMITE_PENALIZACIONES_COMERCIO = 3;
const DIAS_VENTANA_PENALIZACIONES = 30;

type Resultado = ResolverIncidenciaDto['resultado'];
type Tx = Prisma.TransactionClient;

interface EfectosSuspension {
  publicaciones: string[];
  reservas_canceladas: number;
}

const RESULTADO_LEGIBLE: Record<Resultado, string> = {
  SIN_PENALIZACION: 'sin penalización',
  PENALIZAR_COMERCIO: 'con penalización al comercio',
  PENALIZAR_CONSUMIDOR: 'con penalización al consumidor',
};

/**
 * Estado final del pedido al cerrar la incidencia (null = no cambia).
 * - EN_INCIDENCIA: si la falla fue del comercio → NO_ENTREGADA; si no → vuelve a ENTREGADA.
 * - NO_RETIRADA: solo cambia si la falla fue del comercio (no entregó) → NO_ENTREGADA.
 */
export function estadoFinalPedido(estadoActual: string, resultado: Resultado): string | null {
  if (estadoActual === 'EN_INCIDENCIA') {
    return resultado === 'PENALIZAR_COMERCIO' ? 'NO_ENTREGADA' : 'ENTREGADA';
  }
  if (estadoActual === 'NO_RETIRADA' && resultado === 'PENALIZAR_COMERCIO') {
    return 'NO_ENTREGADA';
  }
  return null;
}

/** HU-023: revisión y resolución de incidencias, regla D5 y reactivación de comercios */
@Injectable()
export class AdminIncidenciasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventos: EventEmitter2,
  ) {}

  // ============================================================= Bandeja
  async listar(q: ListarIncidenciasAdminQueryDto) {
    const pagina = q.pagina ?? 1;
    const porPagina = q.por_pagina ?? POR_PAGINA_DEFECTO;
    const where = {
      estado: q.estado ? (q.estado as any) : { in: [...ESTADOS_ACTIVOS] },
      ...(q.prioridad ? { categoria: { prioridad: q.prioridad as any } } : {}),
    };

    const [datos, total] = await Promise.all([
      this.prisma.incidencia.findMany({
        where,
        // El orden del enum (BAJA < MEDIA < ALTA) permite poner primero las de prioridad ALTA
        orderBy: [{ categoria: { prioridad: 'desc' } }, { fecha_creacion: 'asc' }],
        skip: (pagina - 1) * porPagina,
        take: porPagina,
        select: {
          id_incidencia: true,
          id_pedido: true,
          estado: true,
          resultado: true,
          fecha_creacion: true,
          categoria: { select: { nombre_categoria: true, origen: true, prioridad: true } },
          reportado_por: { select: { rol: true, persona: { select: { nombre_completo: true } } } },
          pedido: {
            select: {
              publicacion: {
                select: {
                  producto: {
                    select: {
                      titulo: true,
                      establecimiento: { select: { nombre_establecimiento: true } },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.incidencia.count({ where }),
    ]);

    return { total, pagina, por_pagina: porPagina, datos };
  }

  async detalle(idIncidencia: string) {
    const inc = await this.prisma.incidencia.findUnique({
      where: { id_incidencia: idIncidencia },
      select: {
        id_incidencia: true,
        estado: true,
        resultado: true,
        descripcion: true,
        evidencia_url: true,
        notas_auditoria: true,
        fecha_creacion: true,
        fecha_resolucion: true,
        categoria: { select: { nombre_categoria: true, origen: true, prioridad: true } },
        reportado_por: { select: { correo: true, rol: true, persona: { select: { nombre_completo: true } } } },
        resuelto_por: { select: { persona: { select: { nombre_completo: true } } } },
        pedido: {
          select: {
            id_pedido: true,
            estado: true,
            cantidad: true,
            total: true,
            emitido: true,
            ticket: { select: { fecha_canje: true } },
            consumidor: { select: { correo: true, persona: { select: { nombre_completo: true, telefono: true } } } },
            publicacion: {
              select: {
                inicio_retiro: true,
                fin_retiro: true,
                producto: {
                  select: {
                    titulo: true,
                    establecimiento: {
                      select: {
                        nombre_establecimiento: true,
                        telefono_contacto: true,
                        comercio: { select: { id_comercio: true, razon_social: true, estado: true } },
                      },
                    },
                  },
                },
              },
            },
            historial: {
              orderBy: { fecha: 'asc' },
              select: { estado_anterior: true, estado_nuevo: true, fecha: true, observacion: true },
            },
          },
        },
      },
    });
    if (!inc) throw new NotFoundException('La incidencia no existe');
    return inc;
  }

  // ============================================================= Revisión
  async tomarEnRevision(idIncidencia: string, idAdmin: string) {
    const { count } = await this.prisma.incidencia.updateMany({
      where: { id_incidencia: idIncidencia, estado: 'ABIERTA' },
      data: { estado: 'EN_REVISION', id_resuelto_por: idAdmin },
    });
    if (count === 0) {
      const existe = await this.prisma.incidencia.findUnique({
        where: { id_incidencia: idIncidencia },
        select: { estado: true },
      });
      if (!existe) throw new NotFoundException('La incidencia no existe');
      throw new ConflictException(`La incidencia ya no está abierta (estado actual: ${existe.estado})`);
    }
    return { id_incidencia: idIncidencia, estado: 'EN_REVISION' };
  }

  // ============================================================= Resolución
  async resolver(idIncidencia: string, idAdmin: string, dto: ResolverIncidenciaDto) {
    const inc = await this.prisma.incidencia.findUnique({
      where: { id_incidencia: idIncidencia },
      select: {
        id_incidencia: true,
        estado: true,
        id_reportado_por: true,
        categoria: { select: { nombre_categoria: true } },
        pedido: {
          select: {
            id_pedido: true,
            estado: true,
            id_usuario: true,
            publicacion: {
              select: {
                producto: {
                  select: {
                    titulo: true,
                    establecimiento: { select: { id_establecimiento: true, id_encargado: true, id_comercio: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!inc) throw new NotFoundException('La incidencia no existe');
    if (inc.estado === 'CERRADA') throw new ConflictException('La incidencia ya fue resuelta');

    const ahora = new Date();
    const pedido = inc.pedido;
    const est = pedido.publicacion.producto.establecimiento;
    const nuevoEstadoPedido = estadoFinalPedido(pedido.estado, dto.resultado);

    const suspension = await this.prisma.$transaction(async (tx) => {
      // 1. Cierre condicionado: si otro administrador la cerró antes, no se repite nada
      const { count } = await tx.incidencia.updateMany({
        where: { id_incidencia: idIncidencia, estado: { in: [...ESTADOS_ACTIVOS] } },
        data: {
          estado: 'CERRADA',
          resultado: dto.resultado,
          notas_auditoria: dto.notas_auditoria.trim(),
          id_resuelto_por: idAdmin,
          fecha_resolucion: ahora,
        },
      });
      if (count === 0) throw new ConflictException('La incidencia ya fue resuelta por otro administrador');

      // 2. Estado final del pedido
      if (nuevoEstadoPedido) {
        const actualizado = await tx.pedido.updateMany({
          where: { id_pedido: pedido.id_pedido, estado: pedido.estado },
          data: { estado: nuevoEstadoPedido as any },
        });
        if (actualizado.count > 0) {
          await tx.historialPedido.create({
            data: {
              id_pedido: pedido.id_pedido,
              id_usuario: idAdmin,
              estado_anterior: pedido.estado,
              estado_nuevo: nuevoEstadoPedido as any,
              observacion: `Incidencia resuelta: ${dto.resultado}`,
            },
          });
        }
      }

      // 3. Penalización al consumidor
      if (dto.resultado === 'PENALIZAR_CONSUMIDOR') {
        const hasta = new Date(ahora.getTime() + DIAS_SUSPENSION_CONSUMIDOR * MS_POR_DIA);
        await tx.usuario.update({ where: { id_usuario: pedido.id_usuario }, data: { suspendido_hasta: hasta } });
        await tx.notificacion.create({
          data: {
            id_usuario: pedido.id_usuario,
            id_pedido: pedido.id_pedido,
            tipo: 'CUENTA_SUSPENDIDA',
            titulo: 'Reservas suspendidas temporalmente',
            mensaje: `Como resultado de una incidencia, no podrás realizar reservas durante ${DIAS_SUSPENSION_CONSUMIDOR} días.`,
          },
        });
      }

      // 4. Aviso de la resolución a quien reportó y a la contraparte
      const reportoConsumidor = inc.id_reportado_por === pedido.id_usuario;
      const contraparte = reportoConsumidor ? est.id_encargado : pedido.id_usuario;
      const mensaje =
        `La incidencia "${inc.categoria.nombre_categoria}" sobre el pedido de ` +
        `${pedido.publicacion.producto.titulo} fue resuelta ${RESULTADO_LEGIBLE[dto.resultado]}.`;

      await tx.notificacion.createMany({
        data: [inc.id_reportado_por, contraparte].map((id) => ({
          id_usuario: id,
          id_pedido: pedido.id_pedido,
          tipo: 'INCIDENCIA_RESUELTA' as const,
          titulo: 'Incidencia resuelta',
          mensaje,
        })),
      });

      // 5. Regla D5: reincidencia del comercio
      return dto.resultado === 'PENALIZAR_COMERCIO'
        ? this.evaluarReglaD5(tx, est.id_comercio, idAdmin, ahora)
        : null;
    });

    if (suspension) this.retirarDelCatalogo(suspension.publicaciones);

    return {
      id_incidencia: idIncidencia,
      estado: 'CERRADA',
      resultado: dto.resultado,
      fecha_resolucion: ahora,
      id_pedido: pedido.id_pedido,
      estado_pedido: nuevoEstadoPedido ?? pedido.estado,
      comercio_suspendido: suspension !== null,
    };
  }

  // ============================================================= Suspensión manual y reactivación
  async suspenderComercio(idComercio: string, idAdmin: string, motivo: string) {
    const comercio = await this.prisma.comercio.findUnique({
      where: { id_comercio: idComercio },
      select: { estado: true },
    });
    if (!comercio) throw new NotFoundException('El comercio no existe');
    if (comercio.estado !== 'ACTIVO') {
      throw new ConflictException(`Solo se puede suspender un comercio activo (estado actual: ${comercio.estado})`);
    }

    const ahora = new Date();
    const efectos = await this.prisma.$transaction((tx) =>
      this.suspenderEnTransaccion(tx, idComercio, idAdmin, motivo.trim(), ahora),
    );
    if (!efectos) throw new ConflictException('El comercio cambió de estado; actualice la vista');

    this.retirarDelCatalogo(efectos.publicaciones);
    return {
      id_comercio: idComercio,
      estado: 'SUSPENDIDO',
      publicaciones_suspendidas: efectos.publicaciones.length,
      reservas_canceladas: efectos.reservas_canceladas,
    };
  }

  /** D5: la reactivación es manual; las publicaciones suspendidas no se reactivan solas */
  async reactivarComercio(idComercio: string, motivo?: string) {
    const { count } = await this.prisma.comercio.updateMany({
      where: { id_comercio: idComercio, estado: 'SUSPENDIDO' },
      data: {
        estado: 'ACTIVO',
        motivo_estado: `Reactivado por la administración${motivo ? `: ${motivo.trim()}` : ''}`,
        fecha_cambio_estado: new Date(),
      },
    });
    if (count === 0) {
      const existe = await this.prisma.comercio.findUnique({
        where: { id_comercio: idComercio },
        select: { estado: true },
      });
      if (!existe) throw new NotFoundException('El comercio no existe');
      throw new ConflictException(`El comercio no está suspendido (estado actual: ${existe.estado})`);
    }
    return {
      id_comercio: idComercio,
      estado: 'ACTIVO',
      mensaje: 'Comercio reactivado. Sus publicaciones anteriores siguen suspendidas: debe volver a publicar.',
    };
  }

  // ============================================================= Auxiliares
  /** Cuenta las penalizaciones del comercio en la ventana (incluida la actual) y suspende si alcanza el límite */
  private async evaluarReglaD5(tx: Tx, idComercio: string, idAdmin: string, ahora: Date) {
    const penalizaciones = await tx.incidencia.count({
      where: {
        estado: 'CERRADA',
        resultado: 'PENALIZAR_COMERCIO',
        fecha_resolucion: { gte: new Date(ahora.getTime() - DIAS_VENTANA_PENALIZACIONES * MS_POR_DIA) },
        pedido: { publicacion: { producto: { establecimiento: { id_comercio: idComercio } } } },
      },
    });
    if (penalizaciones < LIMITE_PENALIZACIONES_COMERCIO) return null;

    return this.suspenderEnTransaccion(
      tx,
      idComercio,
      idAdmin,
      `Suspensión automática: ${penalizaciones} incidencias penalizadas en los últimos ${DIAS_VENTANA_PENALIZACIONES} días`,
      ahora,
    );
  }

  /** Efectos de la suspensión de un comercio; devuelve null si no estaba ACTIVO */
  private async suspenderEnTransaccion(
    tx: Tx,
    idComercio: string,
    idAdmin: string,
    motivo: string,
    ahora: Date,
  ): Promise<EfectosSuspension | null> {
    // 1. Comercio: condicionado a ACTIVO (si ya estaba suspendido, no se repite nada)
    const { count } = await tx.comercio.updateMany({
      where: { id_comercio: idComercio, estado: 'ACTIVO' },
      data: { estado: 'SUSPENDIDO', motivo_estado: motivo, fecha_cambio_estado: ahora },
    });
    if (count === 0) return null;

    // 2. Publicaciones vigentes de todos sus locales → SUSPENDIDA
    const publicaciones = await tx.publicacion.findMany({
      where: {
        estado: { in: [...PUBLICACIONES_VIGENTES] },
        producto: { establecimiento: { id_comercio: idComercio } },
      },
      select: { id_publicacion: true, estado: true },
    });
    if (publicaciones.length > 0) {
      await tx.publicacion.updateMany({
        where: {
          id_publicacion: { in: publicaciones.map((p) => p.id_publicacion) },
          estado: { in: [...PUBLICACIONES_VIGENTES] },
        },
        data: { estado: 'SUSPENDIDA' },
      });
      await tx.historialPublicacion.createMany({
        data: publicaciones.map((p) => ({
          id_publicacion: p.id_publicacion,
          id_usuario: idAdmin,
          estado_anterior: p.estado,
          estado_nuevo: 'SUSPENDIDA' as const,
          observacion: 'Suspendida por la suspensión del comercio',
        })),
      });
    }

    // 3. Reservas pendientes → CANCELADA_COMERCIO, con aviso a cada consumidor
    const pendientes = await tx.pedido.findMany({
      where: {
        estado: 'PENDIENTE_RETIRO',
        publicacion: { producto: { establecimiento: { id_comercio: idComercio } } },
      },
      select: { id_pedido: true, id_usuario: true, publicacion: { select: { producto: { select: { titulo: true } } } } },
    });
    if (pendientes.length > 0) {
      await tx.pedido.updateMany({
        where: { id_pedido: { in: pendientes.map((p) => p.id_pedido) }, estado: 'PENDIENTE_RETIRO' },
        data: { estado: 'CANCELADA_COMERCIO', motivo_cancelacion: 'El comercio fue suspendido por la administración' },
      });
      await tx.historialPedido.createMany({
        data: pendientes.map((p) => ({
          id_pedido: p.id_pedido,
          id_usuario: idAdmin,
          estado_anterior: 'PENDIENTE_RETIRO' as const,
          estado_nuevo: 'CANCELADA_COMERCIO' as const,
          observacion: 'Cancelada por la suspensión del comercio',
        })),
      });
      await tx.notificacion.createMany({
        data: pendientes.map((p) => ({
          id_usuario: p.id_usuario,
          id_pedido: p.id_pedido,
          tipo: 'PEDIDO_CANCELADO_COMERCIO' as const,
          titulo: 'Reserva cancelada',
          mensaje: `Tu reserva de ${p.publicacion.producto.titulo} fue cancelada porque el comercio fue suspendido temporalmente.`,
        })),
      });
    }

    // 4. Aviso al representante
    const comercio = await tx.comercio.findUnique({
      where: { id_comercio: idComercio },
      select: { id_representante: true, nombre_comercio: true },
    });
    if (comercio) {
      await tx.notificacion.create({
        data: {
          id_usuario: comercio.id_representante,
          tipo: 'COMERCIO_SUSPENDIDO',
          titulo: 'Comercio suspendido',
          mensaje:
            `${comercio.nombre_comercio} fue suspendido y dejó de mostrarse en el catálogo. ` +
            `Motivo: ${motivo}. Para solicitar la reactivación, comuníquese con la administración de Leftry.`,
        },
      });
    }

    return { publicaciones: publicaciones.map((p) => p.id_publicacion), reservas_canceladas: pendientes.length };
  }

  /** Después de confirmar la transacción: el catálogo en vivo retira las publicaciones suspendidas */
  private retirarDelCatalogo(idsPublicaciones: string[]) {
    for (const id of idsPublicaciones) {
      this.eventos.emit(EVENTOS.STOCK_CAMBIADO, { id_publicacion: id });
    }
  }
}