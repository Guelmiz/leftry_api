import { Test } from '@nestjs/testing';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ResenasService } from './resenas.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';

const AHORA = new Date('2026-12-19T20:00:00.000Z');

describe('ResenasService (HU-024)', () => {
  let service: ResenasService;

  const prismaMock: any = {
    establecimiento: { findUnique: jest.fn() },
    pedido: { count: jest.fn() },
    resena: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn(),
      aggregate: jest.fn(),
      groupBy: jest.fn(),
    },
    fotoResena: { deleteMany: jest.fn() },
    notificacion: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const accesoMock = { verificarGestion: jest.fn() };

  const resenaGuardada = {
    id_resena: 'r-1',
    calificacion: 5,
    comentario: 'Muy fresco',
    estado: 'PUBLICADA',
    fecha_creacion: AHORA,
    fecha_edicion: null,
    respuesta: null,
    fecha_respuesta: null,
    motivo_moderacion: null,
    fotos: [{ url: 'https://cdn.leftry.ni/f1.jpg', orden: 1 }],
  };

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.establecimiento.findUnique.mockResolvedValue({ id_establecimiento: 'e-1' });
    prismaMock.pedido.count.mockResolvedValue(1);
    prismaMock.resena.findUnique.mockResolvedValue(null);
    prismaMock.resena.create.mockResolvedValue(resenaGuardada);
    prismaMock.resena.update.mockResolvedValue(resenaGuardada);
    prismaMock.resena.deleteMany.mockResolvedValue({ count: 1 });
    accesoMock.verificarGestion.mockResolvedValue(undefined);

    const module = await Test.createTestingModule({
      providers: [
        ResenasService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
      ],
    }).compile();
    service = module.get(ResenasService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ============================================================= Guardar (crear o editar)
  describe('guardarMia', () => {
    it('crea la reseña con sus fotos en orden si el consumidor retiró un pedido en el local', async () => {
      const r = await service.guardarMia('e-1', 'u-maria', {
        calificacion: 5,
        comentario: '  Muy fresco  ',
        fotos: ['https://cdn.leftry.ni/f1.jpg', 'https://cdn.leftry.ni/f2.jpg'],
      });

      expect(prismaMock.pedido.count).toHaveBeenCalledWith({
        where: {
          id_usuario: 'u-maria',
          estado: { in: ['ENTREGADA', 'EN_INCIDENCIA'] },
          publicacion: { producto: { id_establecimiento: 'e-1' } },
        },
      });
      expect(prismaMock.resena.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            id_usuario: 'u-maria',
            id_establecimiento: 'e-1',
            calificacion: 5,
            comentario: 'Muy fresco',
            fotos: {
              create: [
                { url: 'https://cdn.leftry.ni/f1.jpg', orden: 1 },
                { url: 'https://cdn.leftry.ni/f2.jpg', orden: 2 },
              ],
            },
          },
        }),
      );
      expect(r).toMatchObject({ id_resena: 'r-1', nueva: true, fotos: ['https://cdn.leftry.ni/f1.jpg'] });
    });

    it('sin haber retirado un pedido en el local no puede reseñarlo', async () => {
      prismaMock.pedido.count.mockResolvedValue(0);

      await expect(service.guardarMia('e-1', 'u-maria', { calificacion: 4 })).rejects.toThrow(ForbiddenException);
      expect(prismaMock.resena.create).not.toHaveBeenCalled();
    });

    it('si ya tiene reseña la reemplaza: nuevas fotos, comentario omitido = vacío y fecha de edición', async () => {
      prismaMock.resena.findUnique.mockResolvedValue({ id_resena: 'r-1', estado: 'PUBLICADA' });

      const r = await service.guardarMia('e-1', 'u-maria', { calificacion: 3 });

      expect(prismaMock.fotoResena.deleteMany).toHaveBeenCalledWith({ where: { id_resena: 'r-1' } });
      expect(prismaMock.resena.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id_resena: 'r-1' },
          data: { calificacion: 3, comentario: null, fecha_edicion: AHORA, fotos: { create: [] } },
        }),
      );
      expect(prismaMock.resena.create).not.toHaveBeenCalled();
      expect(r.nueva).toBe(false);
    });

    it('una reseña ocultada por moderación no se puede editar', async () => {
      prismaMock.resena.findUnique.mockResolvedValue({ id_resena: 'r-1', estado: 'OCULTA' });

      await expect(service.guardarMia('e-1', 'u-maria', { calificacion: 5 })).rejects.toThrow(ConflictException);
      expect(prismaMock.resena.update).not.toHaveBeenCalled();
    });

    it('responde 404 si el establecimiento no existe', async () => {
      prismaMock.establecimiento.findUnique.mockResolvedValue(null);

      await expect(service.guardarMia('e-x', 'u-maria', { calificacion: 5 })).rejects.toThrow(NotFoundException);
    });
  });

  // ============================================================= Mi reseña
  it('obtener mi reseña responde 404 si aún no reseñó el local', async () => {
    await expect(service.obtenerMia('e-1', 'u-maria')).rejects.toThrow(NotFoundException);
  });

  it('eliminar mi reseña borra solo la propia; si no existe responde 404', async () => {
    await service.eliminarMia('e-1', 'u-maria');
    expect(prismaMock.resena.deleteMany).toHaveBeenCalledWith({
      where: { id_usuario: 'u-maria', id_establecimiento: 'e-1' },
    });

    prismaMock.resena.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.eliminarMia('e-1', 'u-maria')).rejects.toThrow(NotFoundException);
  });

  // ============================================================= Listado público
  describe('listarPublicas', () => {
    beforeEach(() => {
      prismaMock.resena.findMany.mockResolvedValue([
        {
          ...resenaGuardada,
          autor: { persona: { nombre_completo: 'María José López' } },
        },
      ]);
      prismaMock.resena.aggregate.mockResolvedValue({ _avg: { calificacion: 4.333 }, _count: { _all: 3 } });
      prismaMock.resena.groupBy.mockResolvedValue([
        { calificacion: 5, _count: { _all: 2 } },
        { calificacion: 3, _count: { _all: 1 } },
      ]);
    });

    it('muestra solo las publicadas, paginadas, con el autor abreviado y las fotos', async () => {
      const r = await service.listarPublicas('e-1', {});

      expect(prismaMock.resena.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id_establecimiento: 'e-1', estado: 'PUBLICADA' },
          orderBy: { fecha_creacion: 'desc' },
          skip: 0,
          take: 10,
        }),
      );
      expect(r.datos[0]).toMatchObject({
        id_resena: 'r-1',
        calificacion: 5,
        autor: 'María L.',
        fotos: ['https://cdn.leftry.ni/f1.jpg'],
      });
      expect(r.datos[0]).not.toHaveProperty('motivo_moderacion');
    });

    it('resume el promedio (1 decimal), el total y la distribución por estrellas', async () => {
      const r = await service.listarPublicas('e-1', {});

      expect(r.resumen).toEqual({
        promedio: 4.3,
        total: 3,
        distribucion: { 1: 0, 2: 0, 3: 1, 4: 0, 5: 2 },
      });
    });
  });

  // ============================================================= Respuesta del local
  describe('responder', () => {
    const resena = (cambios: Record<string, unknown> = {}) => ({
      id_resena: 'r-1',
      id_usuario: 'u-maria',
      id_establecimiento: 'e-1',
      estado: 'PUBLICADA',
      respuesta: null,
      establecimiento: { nombre_establecimiento: 'Don Pepe Metrocentro' },
      ...cambios,
    });

    beforeEach(() => {
      prismaMock.resena.findUnique.mockResolvedValue(resena());
    });

    it('verifica el acceso, guarda la respuesta y la primera vez notifica al autor', async () => {
      const r = await service.responder('r-1', 'u-enc', '  ¡Gracias por tu visita!  ');

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-enc', ['ACTIVO', 'SUSPENDIDO']);
      expect(prismaMock.resena.update).toHaveBeenCalledWith({
        where: { id_resena: 'r-1' },
        data: { respuesta: '¡Gracias por tu visita!', fecha_respuesta: AHORA },
      });
      expect(prismaMock.notificacion.create).toHaveBeenCalledWith({
        data: {
          id_usuario: 'u-maria',
          tipo: 'RESENA_RESPONDIDA',
          titulo: 'Respondieron tu reseña',
          mensaje: 'Don Pepe Metrocentro respondió a tu reseña.',
        },
      });
      expect(r).toEqual({ id_resena: 'r-1', respuesta: '¡Gracias por tu visita!', fecha_respuesta: AHORA });
    });

    it('editar una respuesta existente no vuelve a notificar', async () => {
      prismaMock.resena.findUnique.mockResolvedValue(resena({ respuesta: 'Gracias' }));

      await service.responder('r-1', 'u-enc', 'Muchas gracias por tu visita');

      expect(prismaMock.resena.update).toHaveBeenCalled();
      expect(prismaMock.notificacion.create).not.toHaveBeenCalled();
    });

    it('no se responde una reseña ocultada por moderación', async () => {
      prismaMock.resena.findUnique.mockResolvedValue(resena({ estado: 'OCULTA' }));

      await expect(service.responder('r-1', 'u-enc', 'Gracias')).rejects.toThrow(ConflictException);
      expect(prismaMock.resena.update).not.toHaveBeenCalled();
    });

    it('no permite responder reseñas de un local ajeno', async () => {
      accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

      await expect(service.responder('r-1', 'u-otro', 'Gracias')).rejects.toThrow(ForbiddenException);
      expect(prismaMock.resena.update).not.toHaveBeenCalled();
    });

    it('responde 404 si la reseña no existe', async () => {
      prismaMock.resena.findUnique.mockResolvedValue(null);

      await expect(service.responder('r-x', 'u-enc', 'Gracias')).rejects.toThrow(NotFoundException);
    });
  });
});