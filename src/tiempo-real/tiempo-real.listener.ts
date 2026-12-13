import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { TiempoRealGateway } from './tiempo-real.gateway';
import { EVENTOS } from './evento';
import type {
  PedidoEntregadoEvento,
  ReservaCanceladaEvento,
  ReservaCreadaEvento,
  StockCambiadoEvento,
} from './evento';

/** Traduce los eventos del dominio en mensajes de tiempo real y alertas persistentes */
@Injectable()
export class TiempoRealListener {
  private readonly logger = new Logger(TiempoRealListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: TiempoRealGateway,
  ) {}

  /** HU-008 y HU-014: stock en vivo en el catálogo y en la vista detallada */
  @OnEvent(EVENTOS.STOCK_CAMBIADO, { async: true })
  async alCambiarStock({ id_publicacion }: StockCambiadoEvento) {
    try {
      const pub = await this.prisma.publicacion.findUnique({
        where: { id_publicacion },
        select: { cantidad_disponible: true, estado: true },
      });
      if (!pub) return;

      this.gateway.emitirStock({
        id_publicacion,
        cantidad_disponible: pub.cantidad_disponible,
        estado: pub.estado,
        disponible_para_reservar: pub.estado === 'ACTIVA' && pub.cantidad_disponible > 0,
      });
    } catch (e) {
      // Un fallo del tiempo real nunca debe afectar la operación de negocio ya confirmada
      this.logger.error(`No se pudo emitir el stock de ${id_publicacion}`, e as Error);
    }
  }

  /** HU-018: alerta de reserva entrante al comercio */
  @OnEvent(EVENTOS.RESERVA_CREADA, { async: true })
  async alCrearReserva({ id_pedido }: ReservaCreadaEvento) {
    try {
      const p = await this.prisma.pedido.findUnique({
        where: { id_pedido },
        select: {
          id_pedido: true,
          estado: true,
          emitido: true,
          cantidad: true,
          total: true,
          id_publicacion: true,
          publicacion: {
            select: {
              fin_retiro: true,
              producto: {
                select: {
                  titulo: true,
                  establecimiento: { select: { id_establecimiento: true, id_encargado: true } },
                },
              },
            },
          },
          consumidor: { select: { persona: { select: { nombre_completo: true, telefono: true } } } },
        },
      });
      if (!p) return;

      const est = p.publicacion.producto.establecimiento;
      const persona = p.consumidor.persona;
      const total = Number(p.total);

      // La alerta queda guardada: si el encargado no estaba conectado, la ve al entrar
      await this.prisma.notificacion.create({
        data: {
          id_usuario: est.id_encargado,
          id_pedido: p.id_pedido,
          tipo: 'NUEVO_PEDIDO',
          titulo: 'Nueva reserva',
          mensaje: `${persona.nombre_completo} reservó ${p.cantidad} × ${p.publicacion.producto.titulo} (C$ ${total.toFixed(2)})`,
        },
      });
         this.gateway.emitirAUsuario(est.id_encargado, 'notificacion-nueva', {
        tipo: 'NUEVO_PEDIDO',
        titulo: 'Nueva reserva',
        id_pedido: p.id_pedido,
      });

      this.gateway.emitirReservaEntrante(est.id_establecimiento, {
        id_pedido: p.id_pedido,
        estado: p.estado,
        estado_visual: 'Pendiente de entrega',
        hora_registro: p.emitido,
        id_publicacion: p.id_publicacion,
        producto: p.publicacion.producto.titulo,
        cantidad: p.cantidad,
        total,
        fin_retiro: p.publicacion.fin_retiro,
        consumidor: { nombre_completo: persona.nombre_completo, telefono: persona.telefono },
      });
    } catch (e) {
      this.logger.error(`No se pudo notificar la reserva ${id_pedido}`, e as Error);
    }
  }

  /** HU-019: confirma la entrega al consumidor y actualiza el panel del comercio */
  @OnEvent(EVENTOS.PEDIDO_ENTREGADO, { async: true })
  async alEntregarPedido({ id_pedido, id_establecimiento }: PedidoEntregadoEvento) {
    try {
      const p = await this.prisma.pedido.findUnique({
        where: { id_pedido },
        select: {
          id_pedido: true,
          id_usuario: true,
          cantidad: true,
          ticket: { select: { fecha_canje: true } },
          publicacion: {
            select: {
              producto: {
                select: { titulo: true, establecimiento: { select: { nombre_establecimiento: true } } },
              },
            },
          },
        },
      });
      if (!p) return;

      const producto = p.publicacion.producto;

      await this.prisma.notificacion.create({
        data: {
          id_usuario: p.id_usuario,
          id_pedido: p.id_pedido,
          tipo: 'PEDIDO_ENTREGADO',
          titulo: 'Pedido entregado',
          mensaje: `Retiraste ${p.cantidad} × ${producto.titulo} en ${producto.establecimiento.nombre_establecimiento}. ¡Gracias por ayudar a reducir el desperdicio de alimentos!`,
        },
      });
        this.gateway.emitirAUsuario(p.id_usuario, 'notificacion-nueva', {
        tipo: 'PEDIDO_ENTREGADO',
        titulo: 'Pedido entregado',
        id_pedido: p.id_pedido,
      });

      const fechaCanje = p.ticket?.fecha_canje ?? null;
      this.gateway.emitirAUsuario(p.id_usuario, 'pedido-actualizado', {
        id_pedido: p.id_pedido,
        estado: 'ENTREGADA',
        estado_visual: 'Canjeado',
        fecha_canje: fechaCanje,
      });
      this.gateway.emitirReservaActualizada(id_establecimiento, {
        id_pedido: p.id_pedido,
        estado: 'ENTREGADA',
        estado_visual: 'Entregado',
        fecha_canje: fechaCanje,
      });
    } catch (e) {
      this.logger.error(`No se pudo notificar la entrega del pedido ${id_pedido}`, e as Error);
    }
  }

  /** HU-017: la reserva cancelada sale de los pendientes del panel del comercio */
  @OnEvent(EVENTOS.RESERVA_CANCELADA, { async: true })
  async alCancelarReserva({ id_pedido, id_establecimiento }: ReservaCanceladaEvento) {
    try {
      this.gateway.emitirReservaActualizada(id_establecimiento, {
        id_pedido,
        estado: 'CANCELADA_USUARIO',
        estado_visual: 'Cancelado por el cliente',
      });
    } catch (e) {
      this.logger.error(`No se pudo notificar la cancelación del pedido ${id_pedido}`, e as Error);
    }
  }
}