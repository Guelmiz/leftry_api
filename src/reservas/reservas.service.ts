import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { generarPin } from '../common/utils/seguridad';
import { ZONA_HORARIA } from '../common/utils/fechas';
import { CrearReservaDto } from './dto/crear-reserva.dto';
import { ReservasEntrantesQueryDto } from './dto/reservas-entrantes-query.dto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EVENTOS } from '../tiempo-real/evento';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';
const INTENTOS_PIN = 3;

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
  listarEntrantes(idEstablecimiento: string, sub: string, filtros: ReservasEntrantesQueryDto) {
      throw new Error('Method not implemented.');
  }
   constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
    private readonly eventos: EventEmitter2,
  ) {}

  /** HU-015 + HU-016: reserva atómica y comprobante con PIN */
  async crear(idUsuario: string, dto: CrearReservaDto) {
    const ahora = new Date();

    // 1. El consumidor no debe tener la capacidad de reservar suspendida (HU-014)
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
}