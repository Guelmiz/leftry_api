import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EntregasService } from './entregas.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';

const AHORA = new Date('2026-12-07T23:30:00.000Z'); // lunes 17:30 Managua
const INICIO = new Date('2026-12-07T23:00:00.000Z'); // 17:00 Managua
const FIN = new Date('2026-12-08T02:00:00.000Z');    // 20:00 Managua

describe('EntregasService (HU-019)', () => {
  let service: EntregasService;

  const prismaMock: any = {
    ticketRetiro: { findUnique: jest.fn(), update: jest.fn() },
    pedido: { updateMany: jest.fn() },
    historialPedido: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const accesoMock = { verificarGestion: jest.fn() };
  const eventosMock = { emit: jest.fn() };
  const configMock = { get: jest.fn() };

  /** Ticket tal como lo lee el servicio, con su pedido */
  const ticket = (cambiosPedido: Record<string, unknown> = {}, cambiosTicket: Record<string, unknown> = {}) => ({
    codigo: 'ABC234',
    fecha_vencimiento: FIN,
    fecha_canje: null,
    pedido: {
      id_pedido: 'ped-1',
      estado: 'PENDIENTE_RETIRO',
      cantidad: 2,
      precio_unitario: 80,
      total: 160,
      emitido: new Date('2026-12-07T20:00:00.000Z'),
      publicacion: {
        id_publicacion: 'pub-1',
        inicio_retiro: INICIO,
        fin_retiro: FIN,
        producto: { titulo: 'Pan de coco', imagen_url: null, id_establecimiento: 'e-1' },
      },
      consumidor: { persona: { nombre_completo: 'María José López', telefono: '88887777' } },
      ...cambiosPedido,
    },
    ...cambiosTicket,
  });

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    configMock.get.mockReturnValue('10');
    accesoMock.verificarGestion.mockResolvedValue(undefined);
    prismaMock.ticketRetiro.findUnique.mockResolvedValue(ticket());
    prismaMock.pedido.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.ticketRetiro.update.mockResolvedValue({});

    const module = await Test.createTestingModule({
      providers: [
        EntregasService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
        { provide: EventEmitter2, useValue: eventosMock },
        { provide: ConfigService, useValue: configMock },
      ],
    }).compile();
    service = module.get(EntregasService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ============================================================= Consultar PIN
  describe('consultar', () => {
    it('verifica el acceso al establecimiento y muestra los datos para la entrega', async () => {
      const r = await service.consultar('e-1', 'u-1', 'abc234');

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-1');
      expect(prismaMock.ticketRetiro.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { codigo: 'ABC234' } }),
      );
      expect(r).toMatchObject({
        id_pedido: 'ped-1',
        pin: 'ABC234',
        producto: 'Pan de coco',
        cantidad: 2,
        precio_unitario: 80,
        total: 160,
        fin_retiro: FIN,
        consumidor: { nombre_completo: 'María José López', telefono: '88887777' },
      });
    });

    it('rechaza un PIN con formato inválido sin consultar la base de datos', async () => {
      await expect(service.consultar('e-1', 'u-1', '12-AB')).rejects.toThrow(BadRequestException);
      expect(prismaMock.ticketRetiro.findUnique).not.toHaveBeenCalled();
    });

    it('propaga el 403 si el usuario no gestiona el establecimiento', async () => {
      accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

      await expect(service.consultar('e-1', 'u-9', 'ABC234')).rejects.toThrow(ForbiddenException);
      expect(prismaMock.ticketRetiro.findUnique).not.toHaveBeenCalled();
    });

    it('responde 404 si el PIN no existe o pertenece a otro establecimiento', async () => {
      prismaMock.ticketRetiro.findUnique.mockResolvedValue(null);
      await expect(service.consultar('e-1', 'u-1', 'ZZZ999')).rejects.toThrow(NotFoundException);

      const deOtroLocal = ticket();
      deOtroLocal.pedido.publicacion.producto.id_establecimiento = 'e-2';
      prismaMock.ticketRetiro.findUnique.mockResolvedValue(deOtroLocal);
      await expect(service.consultar('e-1', 'u-1', 'ABC234')).rejects.toThrow(
        'PIN no válido para este establecimiento',
      );
    });

    it('informa si la reserva ya fue canjeada o cancelada', async () => {
      prismaMock.ticketRetiro.findUnique.mockResolvedValue(ticket({ estado: 'ENTREGADA' }));
      await expect(service.consultar('e-1', 'u-1', 'ABC234')).rejects.toThrow(ConflictException);
      await expect(service.consultar('e-1', 'u-1', 'ABC234')).rejects.toThrow('La reserva ya fue canjeada');

      prismaMock.ticketRetiro.findUnique.mockResolvedValue(ticket({ estado: 'CANCELADA_USUARIO' }));
      await expect(service.consultar('e-1', 'u-1', 'ABC234')).rejects.toThrow('La reserva fue cancelada');
    });

    it('informa si el plazo de retiro ya venció', async () => {
      prismaMock.ticketRetiro.findUnique.mockResolvedValue(
        ticket({}, { fecha_vencimiento: new Date('2026-12-07T23:00:00.000Z') }),
      );

      await expect(service.consultar('e-1', 'u-1', 'ABC234')).rejects.toThrow(
        'El plazo de retiro de esta reserva ya venció',
      );
    });
  });

  // ============================================================= Confirmar entrega
  describe('confirmarEntrega', () => {
    it('pasa el pedido a ENTREGADA con una actualización condicionada y registra la comisión', async () => {
      await service.confirmarEntrega('e-1', 'u-1', 'ABC234');

      expect(prismaMock.pedido.updateMany).toHaveBeenCalledWith({
        where: { id_pedido: 'ped-1', estado: 'PENDIENTE_RETIRO' },
        data: { estado: 'ENTREGADA', porcentaje_comision: 10, monto_comision: 16 },
      });
    });

    it('marca el ticket como canjeado y deja constancia en el historial', async () => {
      await service.confirmarEntrega('e-1', 'u-1', 'ABC234');

      expect(prismaMock.ticketRetiro.update).toHaveBeenCalledWith({
        where: { id_pedido: 'ped-1' },
        data: { fecha_canje: AHORA },
      });
      expect(prismaMock.historialPedido.create).toHaveBeenCalledWith({
        data: {
          id_pedido: 'ped-1',
          id_usuario: 'u-1',
          estado_anterior: 'PENDIENTE_RETIRO',
          estado_nuevo: 'ENTREGADA',
          observacion: 'Entrega confirmada con PIN',
        },
      });
    });

    it('devuelve el resumen de la entrega', async () => {
      const r = await service.confirmarEntrega('e-1', 'u-1', 'ABC234');

      expect(r).toMatchObject({
        id_pedido: 'ped-1',
        estado: 'ENTREGADA',
        estado_visual: 'Entregado',
        fecha_canje: AHORA,
        total: 160,
        porcentaje_comision: 10,
        monto_comision: 16,
      });
    });

    it('redondea la comisión a centavos', async () => {
      prismaMock.ticketRetiro.findUnique.mockResolvedValue(ticket({ total: 125.55 }));

      const r = await service.confirmarEntrega('e-1', 'u-1', 'ABC234');

      expect(r.monto_comision).toBe(12.56);
    });

    it('si otro dispositivo confirmó primero responde 409 sin tocar el ticket ni avisar', async () => {
      prismaMock.pedido.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.confirmarEntrega('e-1', 'u-1', 'ABC234')).rejects.toThrow(ConflictException);
      expect(prismaMock.ticketRetiro.update).not.toHaveBeenCalled();
      expect(eventosMock.emit).not.toHaveBeenCalled();
    });

    it('después de confirmar avisa la entrega para notificar al consumidor', async () => {
      await service.confirmarEntrega('e-1', 'u-1', 'ABC234');

      expect(eventosMock.emit).toHaveBeenCalledWith('pedido.entregado', {
        id_pedido: 'ped-1',
        id_establecimiento: 'e-1',
      });
    });
  });
});