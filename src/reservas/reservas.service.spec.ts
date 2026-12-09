import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ReservasService } from './reservas.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';
import { CancelarReservaDto } from './dto/cancelar-reserva.dto';
const AHORA = new Date('2026-12-07T20:00:00.000Z'); // lunes 14:00 Managua
const INICIO = new Date('2026-12-07T23:00:00.000Z'); // 17:00 Managua
const FIN = new Date('2026-12-08T02:00:00.000Z');    // 20:00 Managua

describe('ReservasService', () => {
  let service: ReservasService;

  const prismaMock: any = {
    usuario: { findUnique: jest.fn(), update: jest.fn() },
    publicacion: { findUnique: jest.fn(), updateMany: jest.fn() },
    historialPublicacion: { create: jest.fn() },
    pedido: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    historialPedido: { create: jest.fn(), count: jest.fn() },
    notificacion: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const accesoMock = { verificarGestion: jest.fn() };
  const eventosMock = { emit: jest.fn() };

  /** Publicación tal como la lee el servicio antes de reservar */
  const publicacion = (cambios: Record<string, unknown> = {}) => ({
    estado: 'ACTIVA',
    precio_oferta: 80,
    fin_retiro: FIN,
    producto: { estado: true, establecimiento: { estado: 'ACTIVO', comercio: { estado: 'ACTIVO' } } },
    ...cambios,
  });

  /** Pedido creado, con las relaciones del comprobante */
  const pedidoCreado = (cambios: Record<string, unknown> = {}) => ({
    id_pedido: 'ped-1',
    estado: 'PENDIENTE_RETIRO',
    emitido: AHORA,
    cantidad: 2,
    precio_unitario: 80,
    total: 160,
    ticket: { codigo: 'ABC234', fecha_vencimiento: FIN, fecha_canje: null },
    publicacion: {
      inicio_retiro: INICIO,
      fin_retiro: FIN,
      producto: {
        titulo: 'Pan de coco',
        imagen_url: null,
        establecimiento: {
          id_establecimiento: 'e-1',
          nombre_establecimiento: 'Don Pepe Metrocentro',
          direccion: 'Centro Comercial Metrocentro, módulo 12',
          latitud: 12.1286,
          longitud: -86.2655,
          telefono_contacto: '22785678',
        },
      },
    },
    ...cambios,
  });

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.usuario.findUnique.mockResolvedValue({ suspendido_hasta: null });
    prismaMock.publicacion.findUnique.mockResolvedValue(publicacion());
    // 1.ª llamada: descuento de stock (1 fila). 2.ª llamada: ¿se agotó? (0 filas)
    prismaMock.publicacion.updateMany
      .mockReset()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    prismaMock.pedido.create.mockResolvedValue(pedidoCreado());

    const module = await Test.createTestingModule({
      providers: [
        ReservasService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
        { provide: EventEmitter2, useValue: eventosMock },
      ],
    }).compile();
    service = module.get(ReservasService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ============================================================= HU-015 / HU-016
  describe('crear (HU-015 y HU-016)', () => {
    it('descuenta el stock con una actualización atómica condicionada', async () => {
      await service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 2 });

      expect(prismaMock.publicacion.updateMany).toHaveBeenNthCalledWith(1, {
        where: {
          id_publicacion: 'pub-1',
          estado: 'ACTIVA',
          cantidad_disponible: { gte: 2 },
          fin_retiro: { gt: AHORA },
        },
        data: { cantidad_disponible: { decrement: 2 } },
      });
    });

    it('crea el pedido PENDIENTE_RETIRO con su precio, total, ticket con PIN e historial', async () => {
      await service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 2 });

      const data = prismaMock.pedido.create.mock.calls[0][0].data;
      expect(data).toMatchObject({
        id_usuario: 'u-1',
        id_publicacion: 'pub-1',
        cantidad: 2,
        precio_unitario: 80,
        total: 160,
        estado: 'PENDIENTE_RETIRO',
      });
      expect(data.ticket.create.codigo).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      expect(data.ticket.create.fecha_vencimiento).toEqual(FIN);
      expect(data.historial.create).toEqual({
        id_usuario: 'u-1',
        estado_anterior: null,
        estado_nuevo: 'PENDIENTE_RETIRO',
        observacion: 'Reserva creada',
      });
    });

    it('devuelve el comprobante digital con PIN, local, total y hora límite', async () => {
      const r = await service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 2 });

      expect(r).toMatchObject({
        id_pedido: 'ped-1',
        pin: 'ABC234',
        estado: 'PENDIENTE_RETIRO',
        estado_visual: 'Pendiente de retiro',
        cantidad: 2,
        precio_unitario: 80,
        total: 160,
        fin_retiro: FIN,
        establecimiento: {
          nombre_establecimiento: 'Don Pepe Metrocentro',
          direccion: 'Centro Comercial Metrocentro, módulo 12',
          latitud: 12.1286,
          longitud: -86.2655,
        },
      });
    });

    it('si otro consumidor reservó antes y no alcanza el stock responde 409 sin crear el pedido', async () => {
      prismaMock.publicacion.updateMany.mockReset().mockResolvedValue({ count: 0 });

      await expect(service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 2 })).rejects.toThrow(
        ConflictException,
      );
      expect(prismaMock.pedido.create).not.toHaveBeenCalled();
    });

    it('al reservar la última unidad la publicación pasa a AGOTADA y se registra en su historial', async () => {
      prismaMock.publicacion.updateMany
        .mockReset()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 1 });

      await service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 2 });

      expect(prismaMock.publicacion.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id_publicacion: 'pub-1', estado: 'ACTIVA', cantidad_disponible: 0 },
        data: { estado: 'AGOTADA' },
      });
      expect(prismaMock.historialPublicacion.create).toHaveBeenCalledWith({
        data: {
          id_publicacion: 'pub-1',
          id_usuario: 'u-1',
          estado_anterior: 'ACTIVA',
          estado_nuevo: 'AGOTADA',
          observacion: 'Agotada por reservas',
        },
      });
    });

    it('rechaza una oferta que no está disponible (pausada, vencida o de un comercio suspendido)', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(publicacion({ estado: 'PAUSADA' }));
      await expect(service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 1 })).rejects.toThrow(
        BadRequestException,
      );

      prismaMock.publicacion.findUnique.mockResolvedValue(
        publicacion({ fin_retiro: new Date('2026-12-07T19:00:00.000Z') }),
      );
      await expect(service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 1 })).rejects.toThrow(
        BadRequestException,
      );

      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('rechaza a un consumidor con la capacidad de reservar suspendida', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue({
        suspendido_hasta: new Date('2026-12-10T20:00:00.000Z'),
      });

      await expect(service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 1 })).rejects.toThrow(
        ForbiddenException,
      );
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('responde 404 si la oferta no existe', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(null);

      await expect(service.crear('u-1', { id_publicacion: 'pub-x', cantidad: 1 })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('si el PIN generado ya existe, reintenta la reserva con otro PIN', async () => {
      prismaMock.$transaction.mockImplementationOnce(() => Promise.reject({ code: 'P2002' }));

      const r = await service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 2 });

      expect(prismaMock.$transaction).toHaveBeenCalledTimes(2);
      expect(r.pin).toBe('ABC234');
    });

    // -------------------------------------------------------- Tiempo real
    it('después de confirmar la reserva avisa la reserva entrante y el cambio de stock', async () => {
      await service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 2 });

      expect(eventosMock.emit).toHaveBeenCalledWith('reserva.creada', {
        id_pedido: 'ped-1',
        id_publicacion: 'pub-1',
      });
      expect(eventosMock.emit).toHaveBeenCalledWith('publicacion.stock-cambiado', { id_publicacion: 'pub-1' });
    });

    it('si la reserva no se concreta no avisa nada', async () => {
      prismaMock.publicacion.updateMany.mockReset().mockResolvedValue({ count: 0 });

      await expect(service.crear('u-1', { id_publicacion: 'pub-1', cantidad: 2 })).rejects.toThrow(
        ConflictException,
      );
      expect(eventosMock.emit).not.toHaveBeenCalled();
    });
  });

  // ============================================================= Mis reservas
  describe('mis reservas (HU-016)', () => {
    it('lista las reservas del consumidor, las más recientes primero', async () => {
      prismaMock.pedido.findMany.mockResolvedValue([pedidoCreado()]);

      const r = await service.listarMias('u-1');

      expect(prismaMock.pedido.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id_usuario: 'u-1' }, orderBy: { emitido: 'desc' } }),
      );
      expect(r[0].pin).toBe('ABC234');
    });

    it('muestra el comprobante con el estado visual actualizado', async () => {
      prismaMock.pedido.findFirst.mockResolvedValue(pedidoCreado({ estado: 'ENTREGADA' }));

      const r = await service.obtenerMia('ped-1', 'u-1');

      expect(prismaMock.pedido.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id_pedido: 'ped-1', id_usuario: 'u-1' } }),
      );
      expect(r.estado_visual).toBe('Canjeado');
    });

    it('no muestra reservas de otro consumidor', async () => {
      prismaMock.pedido.findFirst.mockResolvedValue(null);

      await expect(service.obtenerMia('ped-1', 'otro')).rejects.toThrow(NotFoundException);
    });
    
  });
    // ============================================================= HU-017
  describe('cancelar (HU-017)', () => {
    /** Pedido tal como lo lee el servicio antes de cancelar */
    const pedidoACancelar = (cambios: Record<string, unknown> = {}, cambiosPub: Record<string, unknown> = {}) => ({
      id_pedido: 'ped-1',
      estado: 'PENDIENTE_RETIRO',
      cantidad: 2,
      id_publicacion: 'pub-1',
      publicacion: {
        inicio_retiro: INICIO, // 17:00; ahora son las 14:00 → a tiempo
        fin_retiro: FIN,
        producto: { id_establecimiento: 'e-1' },
        ...cambiosPub,
      },
      ...cambios,
    });

    beforeEach(() => {
      prismaMock.pedido.findFirst.mockResolvedValue(pedidoACancelar());
      prismaMock.pedido.updateMany.mockResolvedValue({ count: 1 });
      prismaMock.historialPedido.count.mockResolvedValue(1);
      // updateMany de publicación: 1.ª devolución de stock (1 fila), 2.ª ¿reactivar? (0 filas)
    });

    it('cancela a tiempo: cambia el estado de forma condicionada y deja constancia en el historial', async () => {
      const r = await service.cancelar('ped-1', 'u-1', { motivo: 'Cambio de planes' });

      expect(prismaMock.pedido.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id_pedido: 'ped-1', id_usuario: 'u-1' } }),
      );
      expect(prismaMock.pedido.updateMany).toHaveBeenCalledWith({
        where: { id_pedido: 'ped-1', estado: 'PENDIENTE_RETIRO' },
        data: { estado: 'CANCELADA_USUARIO', motivo_cancelacion: 'Cambio de planes', cancelacion_tardia: false },
      });
      expect(prismaMock.historialPedido.create).toHaveBeenCalledWith({
        data: {
          id_pedido: 'ped-1',
          id_usuario: 'u-1',
          estado_anterior: 'PENDIENTE_RETIRO',
          estado_nuevo: 'CANCELADA_USUARIO',
          observacion: 'Cancelada por el consumidor',
        },
      });
      expect(r).toMatchObject({
        id_pedido: 'ped-1',
        estado: 'CANCELADA_USUARIO',
        cancelacion_tardia: false,
        suspension: null,
      });
    });

    it('devuelve el stock con una actualización atómica', async () => {
      await service.cancelar('ped-1', 'u-1', {});

      expect(prismaMock.publicacion.updateMany).toHaveBeenNthCalledWith(1, {
        where: {
          id_publicacion: 'pub-1',
          estado: { in: ['ACTIVA', 'AGOTADA', 'PAUSADA'] },
          fin_retiro: { gt: AHORA },
        },
        data: { cantidad_disponible: { increment: 2 } },
      });
    });

    it('si la oferta estaba agotada la reactiva y lo registra en su historial', async () => {
      prismaMock.publicacion.updateMany
        .mockReset()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 1 });

      await service.cancelar('ped-1', 'u-1', {});

      expect(prismaMock.publicacion.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id_publicacion: 'pub-1', estado: 'AGOTADA', cantidad_disponible: { gt: 0 } },
        data: { estado: 'ACTIVA' },
      });
      expect(prismaMock.historialPublicacion.create).toHaveBeenCalledWith({
        data: {
          id_publicacion: 'pub-1',
          id_usuario: 'u-1',
          estado_anterior: 'AGOTADA',
          estado_nuevo: 'ACTIVA',
          observacion: 'Reactivada por cancelación de reserva',
        },
      });
    });

    it('a menos de 1 hora del inicio del retiro la marca como tardía sin suspender si es la primera', async () => {
      prismaMock.pedido.findFirst.mockResolvedValue(
        pedidoACancelar({}, { inicio_retiro: new Date('2026-12-07T20:30:00.000Z') }), // 14:30
      );

      const r = await service.cancelar('ped-1', 'u-1', {});

      expect(prismaMock.pedido.updateMany.mock.calls[0][0].data.cancelacion_tardia).toBe(true);
      expect(prismaMock.historialPedido.count).toHaveBeenCalledWith({
        where: {
          estado_nuevo: 'CANCELADA_USUARIO',
          fecha: { gte: new Date('2026-11-07T20:00:00.000Z') },
          pedido: { id_usuario: 'u-1', cancelacion_tardia: true },
        },
      });
      expect(prismaMock.usuario.update).not.toHaveBeenCalled();
      expect(r).toMatchObject({ cancelacion_tardia: true, suspension: null });
    });

    it('la tercera cancelación tardía en 30 días suspende las reservas por 7 días y lo notifica', async () => {
      prismaMock.pedido.findFirst.mockResolvedValue(
        pedidoACancelar({}, { inicio_retiro: new Date('2026-12-07T20:30:00.000Z') }),
      );
      prismaMock.historialPedido.count.mockResolvedValue(3);
      const hasta = new Date('2026-12-14T20:00:00.000Z');

      const r = await service.cancelar('ped-1', 'u-1', {});

      expect(prismaMock.usuario.update).toHaveBeenCalledWith({
        where: { id_usuario: 'u-1' },
        data: { suspendido_hasta: hasta },
      });
      expect(prismaMock.notificacion.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ id_usuario: 'u-1', tipo: 'CUENTA_SUSPENDIDA' }),
      });
      expect(r.suspension).toMatchObject({ hasta });
    });

    it('no cancela una reserva ya canjeada o ya cancelada', async () => {
      prismaMock.pedido.findFirst.mockResolvedValue(pedidoACancelar({ estado: 'ENTREGADA' }));
      await expect(service.cancelar('ped-1', 'u-1', {})).rejects.toThrow('La reserva ya fue canjeada');

      prismaMock.pedido.findFirst.mockResolvedValue(pedidoACancelar({ estado: 'CANCELADA_USUARIO' }));
      await expect(service.cancelar('ped-1', 'u-1', {})).rejects.toThrow(ConflictException);

      expect(prismaMock.pedido.updateMany).not.toHaveBeenCalled();
    });

    it('no cancela una reserva cuyo plazo de retiro ya venció', async () => {
      prismaMock.pedido.findFirst.mockResolvedValue(
        pedidoACancelar({}, { fin_retiro: new Date('2026-12-07T19:00:00.000Z') }),
      );

      await expect(service.cancelar('ped-1', 'u-1', {})).rejects.toThrow(ConflictException);
      expect(prismaMock.pedido.updateMany).not.toHaveBeenCalled();
    });

    it('responde 404 si la reserva no existe o es de otro consumidor', async () => {
      prismaMock.pedido.findFirst.mockResolvedValue(null);

      await expect(service.cancelar('ped-1', 'otro', {})).rejects.toThrow(NotFoundException);
    });

    it('si la reserva cambió de estado en ese instante responde 409 sin devolver stock ni avisar', async () => {
      prismaMock.pedido.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.cancelar('ped-1', 'u-1', {})).rejects.toThrow(ConflictException);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
      expect(eventosMock.emit).not.toHaveBeenCalled();
    });

    it('después de cancelar avisa el cambio de stock y la cancelación al comercio', async () => {
      await service.cancelar('ped-1', 'u-1', {});

      expect(eventosMock.emit).toHaveBeenCalledWith('publicacion.stock-cambiado', { id_publicacion: 'pub-1' });
      expect(eventosMock.emit).toHaveBeenCalledWith('reserva.cancelada', {
        id_pedido: 'ped-1',
        id_establecimiento: 'e-1',
      });
    });
  });
    // ============================================================= HU-018
  describe('reservas entrantes (HU-018)', () => {
    const entrante = (cambios: Record<string, unknown> = {}) => ({
      id_pedido: 'ped-1',
      estado: 'PENDIENTE_RETIRO',
      emitido: AHORA,
      cantidad: 2,
      total: 160,
      id_publicacion: 'pub-1',
      publicacion: { inicio_retiro: INICIO, fin_retiro: FIN, producto: { titulo: 'Pan de coco' } },
      consumidor: { persona: { nombre_completo: 'María José López', telefono: '88887777' } },
      ...cambios,
    });

    beforeEach(() => {
      prismaMock.pedido.findMany.mockResolvedValue([entrante()]);
    });

    it('verifica el acceso y por defecto lista las reservas con retiro hoy (hora de Managua)', async () => {
      await service.listarEntrantes('e-1', 'u-enc', {});

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-enc');
      expect(prismaMock.pedido.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            publicacion: {
              producto: { id_establecimiento: 'e-1' },
              inicio_retiro: {
                gte: new Date('2026-12-07T06:00:00.000Z'), // lunes 7, 00:00 Managua
                lt: new Date('2026-12-08T06:00:00.000Z'),
              },
            },
          },
          orderBy: { emitido: 'desc' },
        }),
      );
    });

    it('aplica los filtros de fecha, estado y publicación', async () => {
      await service.listarEntrantes('e-1', 'u-enc', {
        fecha: '2026-12-08',
        estado: 'ENTREGADA',
        id_publicacion: 'pub-1',
      } as any);

      const where = prismaMock.pedido.findMany.mock.calls[0][0].where;
      expect(where).toEqual({
        publicacion: {
          producto: { id_establecimiento: 'e-1' },
          inicio_retiro: {
            gte: new Date('2026-12-08T06:00:00.000Z'),
            lt: new Date('2026-12-09T06:00:00.000Z'),
          },
          id_publicacion: 'pub-1',
        },
        estado: 'ENTREGADA',
      });
    });

    it('muestra cliente, producto y estado visual del comercio, sin exponer el PIN', async () => {
      const r = await service.listarEntrantes('e-1', 'u-enc', {});

      expect(r[0]).toEqual({
        id_pedido: 'ped-1',
        estado: 'PENDIENTE_RETIRO',
        estado_visual: 'Pendiente de entrega',
        hora_registro: AHORA,
        id_publicacion: 'pub-1',
        producto: 'Pan de coco',
        cantidad: 2,
        total: 160,
        inicio_retiro: INICIO,
        fin_retiro: FIN,
        consumidor: { nombre_completo: 'María José López', telefono: '88887777' },
      });
      expect(r[0]).not.toHaveProperty('pin');
    });

    it('no consulta nada si el usuario no gestiona el establecimiento', async () => {
      accesoMock.verificarGestion.mockRejectedValueOnce(new ForbiddenException());

      await expect(service.listarEntrantes('e-1', 'u-9', {})).rejects.toThrow(ForbiddenException);
      expect(prismaMock.pedido.findMany).not.toHaveBeenCalled();
    });

    it('rechaza una fecha con formato inválido', async () => {
      await expect(service.listarEntrantes('e-1', 'u-enc', { fecha: 'mañana' } as any)).rejects.toThrow(
        BadRequestException,
      );
    });
  });
});