import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { generarPin } from '../common/utils/seguridad';
import { ZONA_HORARIA } from '../common/utils/fechas';
import { EVENTOS } from '../tiempo-real/evento';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';
import { CrearReservaDto } from './dto/crear-reserva.dto';
import { ReservasEntrantesQueryDto } from './dto/reservas-entrantes-query.dto';
import { CancelarReservaDto } from './dto/cancelar-reserva.dto';

const INTENTOS_PIN = 3;

// ---------------------------------------------------------------- Política de cancelación (HU-017)
const MS_POR_HORA = 3_600_000;
const MS_POR_DIA = 24 * MS_POR_HORA;
const OFFSET_MANAGUA_MS = 6 * MS_POR_HORA; // UTC-6, sin horario de verano
const HORAS_CANCELACION_SIN_PENALIZACION = 1;
const LIMITE_CANCELACIONES_TARDIAS = 3;
const DIAS_VENTANA_CANCELACIONES = 30;
const DIAS_SUSPENSION = 7;

const MOTIVO_NO_CANCELABLE: Record<string, string> = {
  ENTREGADA: 'La reserva ya fue canjeada',
  EN_INCIDENCIA: 'La reserva ya fue canjeada',
  CANCELADA_USUARIO: 'La reserva ya fue cancelada',
  CANCELADA_COMERCIO: 'La reserva ya fue cancelada',
  NO_RETIRADA: 'El plazo de retiro de esta reserva ya venció',
  NO_ENTREGADA: 'La reserva fue marcada como no entregada',
};

/** Texto que ve el consumidor según el estado de su reserva (HU-016) */
const ESTADO_VISUAL: Record<string, string> = {
  PENDIENTE_RETIRO: 'Pendiente de retiro',
  ENTREGADA: 'Canjeado',
  CANCELADA_USUARIO: 'Cancelado',
  CANCELADA_COMERCIO: 'Cancelado por el comercio',
  NO_RETIRADA: 'No retirado',
  EN_INCIDENCIA: 'En incidencia',
  NO_ENTREGADA: 'No entregado',
};

/** Texto que ve el comercio en su panel de reservas entrantes (HU-018) */
const ESTADO_VISUAL_COMERCIO: Record<string, string> = {
  PENDIENTE_RETIRO: 'Pendiente de entrega',
  ENTREGADA: 'Entregado',
  CANCELADA_USUARIO: 'Cancelado por el cliente',
  CANCELADA_COMERCIO: 'Cancelado',
  NO_RETIRADA: 'No retirado',
  EN_INCIDENCIA: 'En incidencia',
  NO_ENTREGADA: 'No entregado',
};

/** Datos que necesita el comprobante digital */
const INCLUDE_COMPROBANTE = {
  ticket: { select: { codigo: true, fecha_vencimiento: true, fecha_canje: true } },
  publicacion: {
    select: {
      inicio_retiro: true,
      fin_retiro: true,
      producto: {
        select: {
          titulo: true,
          imagen_url: true,
          establecimiento: {
            select: {
              id_establecimiento: true,
              nombre_establecimiento: true,
              direccion: true,
              latitud: true,
              longitud: true,
              telefono_contacto: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.PedidoInclude;

type PedidoComprobante = Prisma.PedidoGetPayload<{ include: typeof INCLUDE_COMPROBANTE }>;

@Injectable()
export class ReservasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
    private readonly eventos: EventEmitter2,
  ) {}

  // ============================================================= HU-015 / HU-016
  /** Reserva atómica y comprobante con PIN */
  async crear(idUsuario: string, dto: CrearReservaDto) {
    const ahora = new Date();

    // 1. El consumidor no debe tener la capacidad de reservar suspendida (HU-017)
    const usuario = await this.prisma.usuario.findUnique({
      where: { id_usuario: idUsuario },
      select: { suspendido_hasta: true },
    });
    if (usuario?.suspendido_hasta && usuario.suspendido_hasta > ahora) {
      const hasta = usuario.suspendido_hasta.toLocaleString('es-NI', { timeZone: ZONA_HORARIA });
      throw new ForbiddenException(`Su capacidad de reservar está suspendida hasta el ${hasta}`);
    }

    // 2. La oferta debe estar disponible
    const pub = await this.prisma.publicacion.findUnique({
      where: { id_publicacion: dto.id_publicacion },
      select: {
        estado: true,
        precio_oferta: true,
        fin_retiro: true,
        producto: {
          select: {
            estado: true,
            establecimiento: { select: { estado: true, comercio: { select: { estado: true } } } },
          },
        },
      },
    });
    if (!pub) {
      throw new NotFoundException('La oferta no existe');
    }
    const disponible =
      pub.estado === 'ACTIVA' &&
      pub.producto.estado &&
      pub.producto.establecimiento.estado === 'ACTIVO' &&
      pub.producto.establecimiento.comercio.estado === 'ACTIVO' &&
      pub.fin_retiro > ahora;
    if (!disponible) {
      throw new BadRequestException('La oferta no está disponible para reservar');
    }

    const precioUnitario = Number(pub.precio_oferta);
    const total = Math.round(precioUnitario * dto.cantidad * 100) / 100;

    // 3. Transacción: si el PIN sale repetido (UNIQUE), se reintenta todo con otro PIN
    for (let intento = 1; ; intento++) {
      try {
        const pedido = await this.prisma.$transaction(async (tx) => {
          // Descuento atómico: solo se aplica si todavía alcanza el stock (control de concurrencia)
          const { count } = await tx.publicacion.updateMany({
            where: {
              id_publicacion: dto.id_publicacion,
              estado: 'ACTIVA',
              cantidad_disponible: { gte: dto.cantidad },
              fin_retiro: { gt: ahora },
            },
            data: { cantidad_disponible: { decrement: dto.cantidad } },
          });
          if (count === 0) {
            throw new ConflictException(
              'Ya no hay unidades suficientes para su reserva: otro consumidor reservó antes. ' +
                'Actualice la oferta e intente con una cantidad menor.',
            );
          }

          // Si con esta reserva se acabó el stock, la publicación pasa a AGOTADA
          const agotada = await tx.publicacion.updateMany({
            where: { id_publicacion: dto.id_publicacion, estado: 'ACTIVA', cantidad_disponible: 0 },
            data: { estado: 'AGOTADA' },
          });
          if (agotada.count === 1) {
            await tx.historialPublicacion.create({
              data: {
                id_publicacion: dto.id_publicacion,
                id_usuario: idUsuario,
                estado_anterior: 'ACTIVA',
                estado_nuevo: 'AGOTADA',
                observacion: 'Agotada por reservas',
              },
            });
          }

          return tx.pedido.create({
            data: {
              id_usuario: idUsuario,
              id_publicacion: dto.id_publicacion,
              cantidad: dto.cantidad,
              precio_unitario: precioUnitario,
              total,
              estado: 'PENDIENTE_RETIRO',
              ticket: { create: { codigo: generarPin(), fecha_vencimiento: pub.fin_retiro } },
              historial: {
                create: {
                  id_usuario: idUsuario,
                  estado_anterior: null,
                  estado_nuevo: 'PENDIENTE_RETIRO',
                  observacion: 'Reserva creada',
                },
              },
            },
            include: INCLUDE_COMPROBANTE,
          });
        });

        // Se avisa solo después de confirmar la transacción (nunca de una reserva revertida)
        this.eventos.emit(EVENTOS.RESERVA_CREADA, {
          id_pedido: pedido.id_pedido,
          id_publicacion: dto.id_publicacion,
        });
        this.eventos.emit(EVENTOS.STOCK_CAMBIADO, { id_publicacion: dto.id_publicacion });

        return this.aComprobante(pedido);
      } catch (e: any) {
        if (e?.code === 'P2002' && intento < INTENTOS_PIN) {
          continue; // PIN repetido: la transacción se revirtió completa, se reintenta
        }
        throw e;
      }
    }
  }

  /** HU-016: sección "Mis reservas" */
  async listarMias(idUsuario: string) {
    const pedidos = await this.prisma.pedido.findMany({
      where: { id_usuario: idUsuario },
      include: INCLUDE_COMPROBANTE,
      orderBy: { emitido: 'desc' },
    });
    return pedidos.map((p) => this.aComprobante(p));
  }

  /** HU-016: comprobante de una reserva propia (no revela reservas ajenas) */
  async obtenerMia(idPedido: string, idUsuario: string) {
    const pedido = await this.prisma.pedido.findFirst({
      where: { id_pedido: idPedido, id_usuario: idUsuario },
      include: INCLUDE_COMPROBANTE,
    });
    if (!pedido) {
      throw new NotFoundException('La reserva no existe');
    }
    return this.aComprobante(pedido);
  }

  // ============================================================= HU-017
  async cancelar(idPedido: string, idUsuario: string, dto: CancelarReservaDto) {
    const pedido = await this.prisma.pedido.findFirst({
      where: { id_pedido: idPedido, id_usuario: idUsuario },
      select: {
        id_pedido: true,
        estado: true,
        cantidad: true,
        id_publicacion: true,
        publicacion: {
          select: {
            inicio_retiro: true,
            fin_retiro: true,
            producto: { select: { id_establecimiento: true } },
          },
        },
      },
    });
    if (!pedido) throw new NotFoundException('La reserva no existe');

    if (pedido.estado !== 'PENDIENTE_RETIRO') {
      throw new ConflictException(MOTIVO_NO_CANCELABLE[pedido.estado] ?? 'La reserva no puede cancelarse');
    }

    const ahora = new Date();
    if (pedido.publicacion.fin_retiro.getTime() <= ahora.getTime()) {
      throw new ConflictException('El plazo de retiro de esta reserva ya venció');
    }

    const limiteSinPenalizacion =
      pedido.publicacion.inicio_retiro.getTime() - HORAS_CANCELACION_SIN_PENALIZACION * MS_POR_HORA;
    const tardia = ahora.getTime() > limiteSinPenalizacion;

    const suspendidoHasta = await this.prisma.$transaction(async (tx) => {
      // 1. Cambio de estado condicionado (gana frente a una entrega simultánea, o pierde)
      const { count } = await tx.pedido.updateMany({
        where: { id_pedido: pedido.id_pedido, estado: 'PENDIENTE_RETIRO' },
        data: {
          estado: 'CANCELADA_USUARIO',
          motivo_cancelacion: dto.motivo ?? null,
          cancelacion_tardia: tardia,
        },
      });
      if (count === 0) {
        throw new ConflictException('La reserva cambió de estado; actualice la vista');
      }

      await tx.historialPedido.create({
        data: {
          id_pedido: pedido.id_pedido,
          id_usuario: idUsuario,
          estado_anterior: 'PENDIENTE_RETIRO',
          estado_nuevo: 'CANCELADA_USUARIO',
          observacion: tardia
            ? 'Cancelación tardía (menos de 1 hora antes del inicio del retiro)'
            : 'Cancelada por el consumidor',
        },
      });

      // 2. Devolución atómica del stock (solo si la oferta sigue vigente)
      const devuelto = await tx.publicacion.updateMany({
        where: {
          id_publicacion: pedido.id_publicacion,
          estado: { in: ['ACTIVA', 'AGOTADA', 'PAUSADA'] },
          fin_retiro: { gt: ahora },
        },
        data: { cantidad_disponible: { increment: pedido.cantidad } },
      });

      if (devuelto.count > 0) {
        const reactivada = await tx.publicacion.updateMany({
          where: { id_publicacion: pedido.id_publicacion, estado: 'AGOTADA', cantidad_disponible: { gt: 0 } },
          data: { estado: 'ACTIVA' },
        });
        if (reactivada.count > 0) {
          await tx.historialPublicacion.create({
            data: {
              id_publicacion: pedido.id_publicacion,
              id_usuario: idUsuario,
              estado_anterior: 'AGOTADA',
              estado_nuevo: 'ACTIVA',
              observacion: 'Reactivada por cancelación de reserva',
            },
          });
        }
      }

      // 3. Regla de reincidencia: N cancelaciones tardías en la ventana → suspensión
      if (!tardia) return null;

      const tardias = await tx.historialPedido.count({
        where: {
          estado_nuevo: 'CANCELADA_USUARIO',
          fecha: { gte: new Date(ahora.getTime() - DIAS_VENTANA_CANCELACIONES * MS_POR_DIA) },
          pedido: { id_usuario: idUsuario, cancelacion_tardia: true },
        },
      });
      if (tardias < LIMITE_CANCELACIONES_TARDIAS) return null;

      const hasta = new Date(ahora.getTime() + DIAS_SUSPENSION * MS_POR_DIA);
      await tx.usuario.update({ where: { id_usuario: idUsuario }, data: { suspendido_hasta: hasta } });

      const fechaLegible = hasta.toLocaleString('es-NI', {
        timeZone: ZONA_HORARIA,
        dateStyle: 'long',
        timeStyle: 'short',
      });
      await tx.notificacion.create({
        data: {
          id_usuario: idUsuario,
          tipo: 'CUENTA_SUSPENDIDA',
          titulo: 'Reservas suspendidas temporalmente',
          mensaje:
            `Acumulaste ${tardias} cancelaciones tardías en los últimos ${DIAS_VENTANA_CANCELACIONES} días. ` +
            `No podrás realizar nuevas reservas hasta el ${fechaLegible}.`,
        },
      });
      return hasta;
    });

    // Solo después de confirmar la transacción
    this.eventos.emit(EVENTOS.STOCK_CAMBIADO, { id_publicacion: pedido.id_publicacion });
    this.eventos.emit(EVENTOS.RESERVA_CANCELADA, {
      id_pedido: pedido.id_pedido,
      id_establecimiento: pedido.publicacion.producto.id_establecimiento,
    });

    return {
      id_pedido: pedido.id_pedido,
      estado: 'CANCELADA_USUARIO',
      estado_visual: ESTADO_VISUAL.CANCELADA_USUARIO,
      cancelacion_tardia: tardia,
      mensaje: tardia
        ? 'Reserva cancelada. Se registró como cancelación tardía por hacerse a menos de 1 hora del retiro.'
        : 'Reserva cancelada sin penalización.',
      suspension: suspendidoHasta
        ? {
            hasta: suspendidoHasta,
            motivo: `${LIMITE_CANCELACIONES_TARDIAS} o más cancelaciones tardías en ${DIAS_VENTANA_CANCELACIONES} días`,
          }
        : null,
    };
  }

  // ============================================================= HU-018
  /**
   * Panel del comercio: reservas de un establecimiento para un día de retiro
   * (por defecto hoy, hora de Managua). Nunca expone el PIN.
   */
  async listarEntrantes(idEstablecimiento: string, idUsuario: string, filtros: ReservasEntrantesQueryDto) {
    await this.acceso.verificarGestion(idEstablecimiento, idUsuario);

    const { desde, hasta } = this.rangoDiaManagua(filtros.fecha);

    const pedidos = await this.prisma.pedido.findMany({
      where: {
        publicacion: {
          producto: { id_establecimiento: idEstablecimiento },
          inicio_retiro: { gte: desde, lt: hasta },
          ...(filtros.id_publicacion ? { id_publicacion: filtros.id_publicacion } : {}),
        },
        ...(filtros.estado ? { estado: filtros.estado as Prisma.PedidoWhereInput['estado'] } : {}),
      },
      orderBy: { emitido: 'desc' },
      select: {
        id_pedido: true,
        estado: true,
        emitido: true,
        cantidad: true,
        total: true,
        id_publicacion: true,
        publicacion: {
          select: { inicio_retiro: true, fin_retiro: true, producto: { select: { titulo: true } } },
        },
        consumidor: { select: { persona: { select: { nombre_completo: true, telefono: true } } } },
      },
    });

    return pedidos.map((p) => ({
      id_pedido: p.id_pedido,
      estado: p.estado,
      estado_visual: ESTADO_VISUAL_COMERCIO[p.estado] ?? p.estado,
      hora_registro: p.emitido,
      id_publicacion: p.id_publicacion,
      producto: p.publicacion.producto.titulo,
      cantidad: p.cantidad,
      total: Number(p.total),
      inicio_retiro: p.publicacion.inicio_retiro,
      fin_retiro: p.publicacion.fin_retiro,
      consumidor: {
        nombre_completo: p.consumidor.persona.nombre_completo,
        telefono: p.consumidor.persona.telefono,
      },
    }));
  }

  // ============================================================= Auxiliares
  private aComprobante(p: PedidoComprobante) {
    const est = p.publicacion.producto.establecimiento;
    return {
      id_pedido: p.id_pedido,
      pin: p.ticket?.codigo ?? null,
      estado: p.estado,
      estado_visual: ESTADO_VISUAL[p.estado] ?? p.estado,
      emitido: p.emitido,
      producto: { titulo: p.publicacion.producto.titulo, imagen_url: p.publicacion.producto.imagen_url },
      cantidad: p.cantidad,
      precio_unitario: Number(p.precio_unitario),
      total: Number(p.total), // monto a pagar en el local: Leftry no procesa pagos
      establecimiento: {
        id_establecimiento: est.id_establecimiento,
        nombre_establecimiento: est.nombre_establecimiento,
        direccion: est.direccion,
        telefono_contacto: est.telefono_contacto,
        latitud: Number(est.latitud),
        longitud: Number(est.longitud),
      },
      inicio_retiro: p.publicacion.inicio_retiro,
      fin_retiro: p.publicacion.fin_retiro, // horario límite de la ventana de retiro
      fecha_canje: p.ticket?.fecha_canje ?? null,
    };
  }

  /** Día calendario de Managua ("YYYY-MM-DD", por defecto hoy) → rango UTC [desde, hasta) */
  private rangoDiaManagua(fecha?: string) {
    const dia = fecha ?? new Date(Date.now() - OFFSET_MANAGUA_MS).toISOString().slice(0, 10);
    const desde = new Date(`${dia}T00:00:00.000-06:00`);
    if (Number.isNaN(desde.getTime())) {
      throw new BadRequestException('La fecha debe tener el formato AAAA-MM-DD');
    }
    return { desde, hasta: new Date(desde.getTime() + MS_POR_DIA) };
  }
}