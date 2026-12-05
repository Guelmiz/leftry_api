import { Test } from '@nestjs/testing';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PublicacionesService } from './publicaciones.service';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { PrismaService } from '../prisma/prisma.service';
import { CrearPublicacionDto } from './dto/crear-publicacion.dto';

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
    publicacion: { create: jest.fn() },
    historialPublicacion: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const accesoMock = { verificarGestion: jest.fn() };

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
});