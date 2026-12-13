import { Test } from '@nestjs/testing';
import { TiempoRealListener } from './tiempo-real.listener';
import { TiempoRealGateway } from './tiempo-real.gateway';
import { PrismaService } from '../prisma/prisma.service';

describe('TiempoRealListener', () => {
  let listener: TiempoRealListener;

  const prismaMock: any = {
    publicacion: { findUnique: jest.fn() },
    pedido: { findUnique: jest.fn() },
    notificacion: { create: jest.fn() },
  };
  const gatewayMock = {
    emitirStock: jest.fn(),
    emitirReservaEntrante: jest.fn(),
    emitirAUsuario: jest.fn(),
    emitirReservaActualizada: jest.fn(),
  };

  /** Pedido tal como lo lee el listener al crearse una reserva */
  const pedidoReservado = () => ({
    id_pedido: 'ped-1',
    estado: 'PENDIENTE_RETIRO',
    emitido: new Date('2026-12-07T20:00:00.000Z'),
    cantidad: 2,
    total: 160,
    id_publicacion: 'pub-1',
    publicacion: {
      fin_retiro: new Date('2026-12-08T02:00:00.000Z'),
      producto: { titulo: 'Pan de coco', establecimiento: { id_establecimiento: 'e-1', id_encargado: 'enc-1' } },
    },
    consumidor: { persona: { nombre_completo: 'María José López', telefono: '88887777' } },
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        TiempoRealListener,
        { provide: PrismaService, useValue: prismaMock },
        { provide: TiempoRealGateway, useValue: gatewayMock },
      ],
    }).compile();
    listener = module.get(TiempoRealListener);
  });

  // ============================================================= HU-008 / HU-014
  it('al cambiar el stock lo emite al catálogo y a la vista detallada', async () => {
    prismaMock.publicacion.findUnique.mockResolvedValue({ cantidad_disponible: 0, estado: 'AGOTADA' });

    await listener.alCambiarStock({ id_publicacion: 'pub-1' });

    expect(gatewayMock.emitirStock).toHaveBeenCalledWith({
      id_publicacion: 'pub-1',
      cantidad_disponible: 0,
      estado: 'AGOTADA',
      disponible_para_reservar: false,
    });
  });

  // ============================================================= HU-018
  it('al crearse una reserva guarda la alerta para el encargado y la emite al panel sin el PIN', async () => {
    prismaMock.pedido.findUnique.mockResolvedValue(pedidoReservado());

    await listener.alCrearReserva({ id_pedido: 'ped-1', id_publicacion: 'pub-1' });

    expect(prismaMock.notificacion.create).toHaveBeenCalledWith({
      data: {
        id_usuario: 'enc-1',
        id_pedido: 'ped-1',
        tipo: 'NUEVO_PEDIDO',
        titulo: 'Nueva reserva',
        mensaje: 'María José López reservó 2 × Pan de coco (C$ 160.00)',
      },
    });
    expect(gatewayMock.emitirReservaEntrante).toHaveBeenCalledWith(
      'e-1',
      expect.objectContaining({
        id_pedido: 'ped-1',
        producto: 'Pan de coco',
        cantidad: 2,
        total: 160,
        estado_visual: 'Pendiente de entrega',
        consumidor: { nombre_completo: 'María José López', telefono: '88887777' },
      }),
    );
    expect(gatewayMock.emitirReservaEntrante.mock.calls[0][1]).not.toHaveProperty('pin');
  });

  it('si el pedido ya no existe no hace nada', async () => {
    prismaMock.pedido.findUnique.mockResolvedValue(null);

    await listener.alCrearReserva({ id_pedido: 'ped-x', id_publicacion: 'pub-1' });

    expect(prismaMock.notificacion.create).not.toHaveBeenCalled();
    expect(gatewayMock.emitirReservaEntrante).not.toHaveBeenCalled();
  });

  // ============================================================= HU-019
  it('al entregarse un pedido notifica al consumidor y actualiza su vista y el panel del comercio', async () => {
    const fechaCanje = new Date('2026-12-07T23:30:00.000Z');
    prismaMock.pedido.findUnique.mockResolvedValue({
      id_pedido: 'ped-1',
      id_usuario: 'u-maria',
      cantidad: 2,
      ticket: { fecha_canje: fechaCanje },
      publicacion: {
        producto: { titulo: 'Pan de coco', establecimiento: { nombre_establecimiento: 'Don Pepe Metrocentro' } },
      },
    });

    await listener.alEntregarPedido({ id_pedido: 'ped-1', id_establecimiento: 'e-1' });

    expect(prismaMock.notificacion.create).toHaveBeenCalledWith({
      data: {
        id_usuario: 'u-maria',
        id_pedido: 'ped-1',
        tipo: 'PEDIDO_ENTREGADO',
        titulo: 'Pedido entregado',
        mensaje:
          'Retiraste 2 × Pan de coco en Don Pepe Metrocentro. ¡Gracias por ayudar a reducir el desperdicio de alimentos!',
      },
    });
    expect(gatewayMock.emitirAUsuario).toHaveBeenCalledWith('u-maria', 'pedido-actualizado', {
      id_pedido: 'ped-1',
      estado: 'ENTREGADA',
      estado_visual: 'Canjeado',
      fecha_canje: fechaCanje,
    });
    expect(gatewayMock.emitirReservaActualizada).toHaveBeenCalledWith('e-1', {
      id_pedido: 'ped-1',
      estado: 'ENTREGADA',
      estado_visual: 'Entregado',
      fecha_canje: fechaCanje,
    });
  });
    // ============================================================= HU-017
  it('al cancelarse una reserva actualiza el panel del comercio', async () => {
    await listener.alCancelarReserva({ id_pedido: 'ped-1', id_establecimiento: 'e-1' });

    expect(gatewayMock.emitirReservaActualizada).toHaveBeenCalledWith('e-1', {
      id_pedido: 'ped-1',
      estado: 'CANCELADA_USUARIO',
      estado_visual: 'Cancelado por el cliente',
    });
  });
    // ============================================================= Campana en tiempo real
  it('al guardar una notificación avisa al destinatario para actualizar su campana', async () => {
    prismaMock.pedido.findUnique.mockResolvedValue(pedidoReservado());

    await listener.alCrearReserva({ id_pedido: 'ped-1', id_publicacion: 'pub-1' });

    expect(gatewayMock.emitirAUsuario).toHaveBeenCalledWith('enc-1', 'notificacion-nueva', {
      tipo: 'NUEVO_PEDIDO',
      titulo: 'Nueva reserva',
      id_pedido: 'ped-1',
    });
  });
});