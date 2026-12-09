import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';
import { EVENTOS } from '../tiempo-real/evento';

const FORMATO_PIN = /^[A-Z0-9]{6}$/;

/** Estados desde los que NO se puede entregar, con el motivo que verá el comercio */
const MOTIVO_NO_ENTREGABLE: Record<string, string> = {
  ENTREGADA: 'La reserva ya fue canjeada',
  EN_INCIDENCIA: 'La reserva ya fue canjeada y tiene una incidencia en revisión',
  CANCELADA_USUARIO: 'La reserva fue cancelada',
  CANCELADA_COMERCIO: 'La reserva fue cancelada',
  NO_RETIRADA: 'El plazo de retiro de esta reserva ya venció',
  NO_ENTREGADA: 'La reserva fue marcada como no entregada',
};

/** HU-019: validación del PIN y confirmación de la entrega en el local */
@Injectable()
export class EntregasService {
  private readonly porcentajeComision: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
    private readonly eventos: EventEmitter2,
    config: ConfigService,
  ) {
    const valor = Number(config.get<string>('COMISION_PORCENTAJE') ?? 10);
    if (!Number.isFinite(valor) || valor < 0 || valor > 100) {
      throw new Error('COMISION_PORCENTAJE debe ser un número entre 0 y 100');
    }
    this.porcentajeComision = valor;
  }

  /** Paso 1: el comercio ingresa el PIN y ve qué debe entregar y cobrar */
  async consultar(idEstablecimiento: string, idUsuario: string, pin: string) {
    const { codigo, pedido } = await this.buscarTicketEntregable(idEstablecimiento, idUsuario, pin);

    return {
      id_pedido: pedido.id_pedido,
      pin: codigo,
      estado: pedido.estado,
      producto: pedido.publicacion.producto.titulo,
      imagen_url: pedido.publicacion.producto.imagen_url,
      cantidad: pedido.cantidad,
      precio_unitario: Number(pedido.precio_unitario),
      total: Number(pedido.total),
      hora_registro: pedido.emitido,
      inicio_retiro: pedido.publicacion.inicio_retiro,
      fin_retiro: pedido.publicacion.fin_retiro,
      consumidor: {
        nombre_completo: pedido.consumidor.persona.nombre_completo,
        telefono: pedido.consumidor.persona.telefono,
      },
    };
  }

  /** Paso 2: el comercio confirma que entregó el pedido y recibió el pago */
  async confirmarEntrega(idEstablecimiento: string, idUsuario: string, pin: string) {
    const { pedido } = await this.buscarTicketEntregable(idEstablecimiento, idUsuario, pin);

    const total = Number(pedido.total);
    const montoComision = this.calcularComision(total);
    const fechaCanje = new Date();

    await this.prisma.$transaction(async (tx) => {
      // Condicionado al estado: si dos dispositivos confirman a la vez, solo uno gana
      const { count } = await tx.pedido.updateMany({
        where: { id_pedido: pedido.id_pedido, estado: 'PENDIENTE_RETIRO' },
        data: {
          estado: 'ENTREGADA',
          porcentaje_comision: this.porcentajeComision,
          monto_comision: montoComision,
        },
      });
      if (count === 0) {
        throw new ConflictException('La reserva ya fue procesada desde otro dispositivo');
      }

      await tx.ticketRetiro.update({
        where: { id_pedido: pedido.id_pedido },
        data: { fecha_canje: fechaCanje },
      });

      await tx.historialPedido.create({
        data: {
          id_pedido: pedido.id_pedido,
          id_usuario: idUsuario,
          estado_anterior: 'PENDIENTE_RETIRO',
          estado_nuevo: 'ENTREGADA',
          observacion: 'Entrega confirmada con PIN',
        },
      });
    });

    // Solo después de confirmar la transacción
    this.eventos.emit(EVENTOS.PEDIDO_ENTREGADO, {
      id_pedido: pedido.id_pedido,
      id_establecimiento: idEstablecimiento,
    });

    return {
      id_pedido: pedido.id_pedido,
      estado: 'ENTREGADA',
      estado_visual: 'Entregado',
      fecha_canje: fechaCanje,
      producto: pedido.publicacion.producto.titulo,
      cantidad: pedido.cantidad,
      total,
      porcentaje_comision: this.porcentajeComision,
      monto_comision: montoComision,
    };
  }

  // ============================================================= Auxiliares
  private async buscarTicketEntregable(idEstablecimiento: string, idUsuario: string, pin: string) {
    const codigo = (pin ?? '').trim().toUpperCase();
    if (!FORMATO_PIN.test(codigo)) {
      throw new BadRequestException('El PIN debe tener 6 caracteres alfanuméricos');
    }

    await this.acceso.verificarGestion(idEstablecimiento, idUsuario);

    const ticket = await this.prisma.ticketRetiro.findUnique({
      where: { codigo },
      select: {
        codigo: true,
        fecha_vencimiento: true,
        fecha_canje: true,
        pedido: {
          select: {
            id_pedido: true,
            estado: true,
            cantidad: true,
            precio_unitario: true,
            total: true,
            emitido: true,
            publicacion: {
              select: {
                id_publicacion: true,
                inicio_retiro: true,
                fin_retiro: true,
                producto: { select: { titulo: true, imagen_url: true, id_establecimiento: true } },
              },
            },
            consumidor: { select: { persona: { select: { nombre_completo: true, telefono: true } } } },
          },
        },
      },
    });

    // Mismo mensaje en ambos casos: no se revela que el PIN existe en otro local
    if (!ticket || ticket.pedido.publicacion.producto.id_establecimiento !== idEstablecimiento) {
      throw new NotFoundException('PIN no válido para este establecimiento');
    }

    const motivo = MOTIVO_NO_ENTREGABLE[ticket.pedido.estado];
    if (motivo) throw new ConflictException(motivo);

    if (ticket.fecha_vencimiento.getTime() <= Date.now()) {
      throw new ConflictException('El plazo de retiro de esta reserva ya venció');
    }

    return ticket;
  }

  /** Comisión sobre el valor de venta final, calculada en centavos para evitar errores de coma flotante */
  private calcularComision(total: number): number {
    const centavos = Math.round(total * 100);
    return Math.round((centavos * this.porcentajeComision) / 100) / 100;
  }
}