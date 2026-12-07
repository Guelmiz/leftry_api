import { Test } from '@nestjs/testing';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PublicacionesService } from './publicaciones.service';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { PrismaService } from '../prisma/prisma.service';
import { CrearPublicacionDto } from './dto/crear-publicacion.dto';
import { ActualizarPublicacionDto } from './dto/actualizar-publicacion.dto';
import { EventEmitter2 } from '@nestjs/event-emitter';
/**
 * Fecha fija para las pruebas: lunes 7 de diciembre de 2026, 14:00 en Managua (20:00 UTC).
 * El local abre el lunes (día 1) de 11:00 a 21:00.
 */
const AHORA = new Date('2026-12-07T20:00:00.000Z');

describe('PublicacionesService', () => {
  let service: PublicacionesService;

  const prismaMock: any = {
    producto: { findUnique: jest.fn() },
    horarioEstablecimiento: { findMany: jest.fn() },
      publicacion: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
    },
    historialPublicacion: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const accesoMock = { verificarGestion: jest.fn() };
  const eventosMock = { emit: jest.fn() };

  const dto = (cambios: Partial<CrearPublicacionDto> = {}): CrearPublicacionDto => ({
    id_producto: 'prod-1',
    precio_original: 100,
    precio_oferta: 70,
    cantidad: 10,
    fecha_elaboracion: new Date('2026-12-07T18:00:00.000Z'), // 12:00 Managua
    inicio_retiro: new Date('2026-12-07T23:00:00.000Z'),     // 17:00 Managua
    fin_retiro: new Date('2026-12-08T02:00:00.000Z'),        // 20:00 Managua del lunes (martes en UTC)
    ...cambios,
  });

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.producto.findUnique.mockResolvedValue({ id_establecimiento: 'e-1', estado: true });
    prismaMock.horarioEstablecimiento.findMany.mockResolvedValue([
      {
        dia_semana: 1,
        hora_apertura: new Date('1970-01-01T11:00:00.000Z'),
        hora_cierre: new Date('1970-01-01T21:00:00.000Z'),
      },
    ]);
    prismaMock.publicacion.create.mockResolvedValue({ id_publicacion: 'pub-1' });
    accesoMock.verificarGestion.mockResolvedValue({});

    const module = await Test.createTestingModule({
      providers: [
        PublicacionesService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: EventEmitter2, useValue: eventosMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
      ],
    }).compile();
    service = module.get(PublicacionesService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('crea la publicación ACTIVA con todo el stock disponible', async () => {
    const r = await service.crear('u-1', dto());

    expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-1');
    const data = prismaMock.publicacion.create.mock.calls[0][0].data;
    expect(data.id_producto).toBe('prod-1');
    expect(data.estado).toBe('ACTIVA');
    expect(data.cantidad_inicial).toBe(10);
    expect(data.cantidad_disponible).toBe(10);
    expect(data.precio_original).toBe(100);
    expect(data.precio_oferta).toBe(70);
    expect(r.porcentaje_descuento).toBe(30);
  });

  it('registra la creación en el historial con el usuario que publicó', async () => {
    await service.crear('u-1', dto());

    expect(prismaMock.historialPublicacion.create).toHaveBeenCalledWith({
      data: {
        id_publicacion: 'pub-1',
        id_usuario: 'u-1',
        estado_anterior: null,
        estado_nuevo: 'ACTIVA',
        observacion: 'Publicación creada',
      },
    });
  });

  it('evalúa el horario del día en hora de Managua, no en UTC', async () => {
    await service.crear('u-1', dto());

    // El fin es martes en UTC pero lunes (día 1) en Managua
    expect(prismaMock.horarioEstablecimiento.findMany).toHaveBeenCalledWith({
      where: { id_establecimiento: 'e-1', dia_semana: 1, activo: true },
    });
  });

  it('rechaza un producto inexistente o desactivado', async () => {
    prismaMock.producto.findUnique.mockResolvedValue(null);

    await expect(service.crear('u-1', dto())).rejects.toThrow(NotFoundException);
    expect(prismaMock.publicacion.create).not.toHaveBeenCalled();
  });

  it('no publica si el usuario no puede gestionar el establecimiento o el comercio no está ACTIVO', async () => {
    accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

    await expect(service.crear('u-1', dto())).rejects.toThrow(ForbiddenException);
    expect(prismaMock.publicacion.create).not.toHaveBeenCalled();
  });

  it('rechaza un precio de oferta igual o mayor al original', async () => {
    await expect(service.crear('u-1', dto({ precio_oferta: 100 }))).rejects.toThrow(BadRequestException);
    expect(prismaMock.publicacion.create).not.toHaveBeenCalled();
  });

  it('rechaza una hora de preparación posterior a la publicación', async () => {
    const futura = new Date('2026-12-07T21:00:00.000Z'); // 15:00 Managua, después de "ahora"

    await expect(service.crear('u-1', dto({ fecha_elaboracion: futura }))).rejects.toThrow(BadRequestException);
  });

  it('rechaza una ventana cuyo fin no es posterior al inicio', async () => {
    const inicio = new Date('2026-12-08T02:00:00.000Z');
    const fin = new Date('2026-12-07T23:00:00.000Z');

    await expect(service.crear('u-1', dto({ inicio_retiro: inicio, fin_retiro: fin }))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rechaza una ventana que ya terminó', async () => {
    const inicio = new Date('2026-12-07T17:00:00.000Z'); // 11:00 Managua
    const fin = new Date('2026-12-07T19:00:00.000Z');    // 13:00 Managua, antes de "ahora"

    await expect(service.crear('u-1', dto({ inicio_retiro: inicio, fin_retiro: fin }))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rechaza una ventana que supera la hora de cierre del local', async () => {
    const fin = new Date('2026-12-08T03:30:00.000Z'); // 21:30 Managua, el local cierra a las 21:00

    await expect(service.crear('u-1', dto({ fin_retiro: fin }))).rejects.toThrow(/cierre/);
    expect(prismaMock.publicacion.create).not.toHaveBeenCalled();
  });

  it('rechaza una ventana en un día que el local no atiende', async () => {
    prismaMock.horarioEstablecimiento.findMany.mockResolvedValue([]);

    await expect(service.crear('u-1', dto())).rejects.toThrow(BadRequestException);
    expect(prismaMock.publicacion.create).not.toHaveBeenCalled();
  });
    // ============================================================= HU-008
  describe('actualizar (HU-008)', () => {
    /** Publicación activa: 10 unidades ofrecidas, 7 disponibles → 3 reservadas */
    const publicacion = (cambios: Record<string, unknown> = {}) => ({
      id_publicacion: 'pub-1',
      estado: 'ACTIVA',
      cantidad_inicial: 10,
      cantidad_disponible: 7,
      precio_original: 100,
      precio_oferta: 70,
      inicio_retiro: new Date('2026-12-07T23:00:00.000Z'),
      fin_retiro: new Date('2026-12-08T02:00:00.000Z'),
      producto: { id_establecimiento: 'e-1' },
      ...cambios,
    });

    beforeEach(() => {
      prismaMock.publicacion.findUnique.mockResolvedValue(publicacion());
      prismaMock.publicacion.updateMany.mockResolvedValue({ count: 1 });
      prismaMock.publicacion.findUniqueOrThrow.mockResolvedValue({ ...publicacion(), cantidad_disponible: 12 });
    });

    it('aumenta el stock conservando las unidades reservadas', async () => {
      const cambios: ActualizarPublicacionDto = { cantidad_total: 15 };

      await service.actualizar('pub-1', 'u-1', cambios);

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-1');
      expect(prismaMock.publicacion.updateMany).toHaveBeenCalledWith({
        where: {
          id_publicacion: 'pub-1',
          estado: 'ACTIVA',
          cantidad_inicial: 10,
          cantidad_disponible: { gte: -5 },
        },
        data: expect.objectContaining({
          cantidad_inicial: 15,
          cantidad_disponible: { increment: 5 },
        }),
      });
    });

    it('no permite reducir el stock por debajo de las unidades reservadas', async () => {
      await expect(service.actualizar('pub-1', 'u-1', { cantidad_total: 2 })).rejects.toThrow(/reservadas/);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('si el stock disponible llega a 0 la publicación pasa a AGOTADA y se registra en el historial', async () => {
      prismaMock.publicacion.findUniqueOrThrow.mockResolvedValue({ ...publicacion(), cantidad_inicial: 3, cantidad_disponible: 0 });

      await service.actualizar('pub-1', 'u-1', { cantidad_total: 3 });

      expect(prismaMock.publicacion.update).toHaveBeenCalledWith({
        where: { id_publicacion: 'pub-1' },
        data: { estado: 'AGOTADA' },
      });
      expect(prismaMock.historialPublicacion.create).toHaveBeenCalledWith({
        data: {
          id_publicacion: 'pub-1',
          id_usuario: 'u-1',
          estado_anterior: 'ACTIVA',
          estado_nuevo: 'AGOTADA',
          observacion: 'Stock agotado al editar la publicación',
        },
      });
    });

    it('solo permite editar publicaciones ACTIVA', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(publicacion({ estado: 'PAUSADA' }));

      await expect(service.actualizar('pub-1', 'u-1', { cantidad_total: 15 })).rejects.toThrow(BadRequestException);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('valida que la oferta siga siendo menor al precio original vigente', async () => {
      await expect(service.actualizar('pub-1', 'u-1', { precio_oferta: 100 })).rejects.toThrow(BadRequestException);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('no permite cambiar la ventana de retiro si ya hay reservas', async () => {
      const fin = new Date('2026-12-08T01:00:00.000Z'); // 19:00 Managua

      await expect(service.actualizar('pub-1', 'u-1', { fin_retiro: fin })).rejects.toThrow(/reservas/);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('permite cambiar la ventana de retiro cuando no hay reservas', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(publicacion({ cantidad_disponible: 10 }));
      const fin = new Date('2026-12-08T01:00:00.000Z'); // 19:00 Managua, antes del cierre (21:00)

      await service.actualizar('pub-1', 'u-1', { fin_retiro: fin });

      expect(prismaMock.publicacion.updateMany.mock.calls[0][0].data.fin_retiro).toEqual(fin);
    });

    it('responde 409 si la publicación cambió mientras se editaba (por ejemplo, entró una reserva)', async () => {
      prismaMock.publicacion.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.actualizar('pub-1', 'u-1', { cantidad_total: 15 })).rejects.toThrow(ConflictException);
    });

    it('no edita si el usuario no puede gestionar el establecimiento', async () => {
      accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

      await expect(service.actualizar('pub-1', 'u-1', { cantidad_total: 15 })).rejects.toThrow(ForbiddenException);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('exige al menos un campo para actualizar', async () => {
      await expect(service.actualizar('pub-1', 'u-1', {})).rejects.toThrow(BadRequestException);
    });

    it('responde 404 si la publicación no existe', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(null);

      await expect(service.actualizar('pub-x', 'u-1', { cantidad_total: 15 })).rejects.toThrow(NotFoundException);
    });
  });
    // ============================================================= Tiempo real
  describe('aviso de cambios de stock (HU-008)', () => {
    beforeEach(() => {
      prismaMock.publicacion.findUnique.mockResolvedValue({
        id_publicacion: 'pub-1',
        estado: 'ACTIVA',
        cantidad_inicial: 10,
        cantidad_disponible: 7,
        precio_original: 100,
        precio_oferta: 70,
        inicio_retiro: new Date('2026-12-07T23:00:00.000Z'),
        fin_retiro: new Date('2026-12-08T02:00:00.000Z'),
        producto: { id_establecimiento: 'e-1' },
      });
      prismaMock.publicacion.updateMany.mockResolvedValue({ count: 1 });
      prismaMock.publicacion.findUniqueOrThrow.mockResolvedValue({ cantidad_disponible: 12 });
    });

    it('al editar la publicación avisa el cambio de stock', async () => {
      await service.actualizar('pub-1', 'u-1', { cantidad_total: 15 });

      expect(eventosMock.emit).toHaveBeenCalledWith('publicacion.stock-cambiado', { id_publicacion: 'pub-1' });
    });

    it('si la edición falla por concurrencia no avisa nada', async () => {
      prismaMock.publicacion.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.actualizar('pub-1', 'u-1', { cantidad_total: 15 })).rejects.toThrow(ConflictException);
      expect(eventosMock.emit).not.toHaveBeenCalled();
    });
  });
});