import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { ListarIncidenciasAdminQueryDto, ResolverIncidenciaDto } from './dto/admin-incidencias.dto';

const ESTADOS_ACTIVOS = ['ABIERTA', 'EN_REVISION'] as const;
const POR_PAGINA_DEFECTO = 20;
const DIAS_SUSPENSION_CONSUMIDOR = 7;
const MS_POR_DIA = 24 * 3_600_000;

type Resultado = ResolverIncidenciaDto['resultado'];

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

/** HU-023: revisión y resolución de incidencias por el administrador */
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

    await this.prisma.$transaction(async (tx) => {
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
    });

    return {
      id_incidencia: idIncidencia,
      estado: 'CERRADA',
      resultado: dto.resultado,
      fecha_resolucion: ahora,
      id_pedido: pedido.id_pedido,
      estado_pedido: nuevoEstadoPedido ?? pedido.estado,
    };
  }
}