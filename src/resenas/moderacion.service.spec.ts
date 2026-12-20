import { Test } from '@nestjs/testing';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ModeracionService } from './moderacion.service';
import { PrismaService } from '../prisma/prisma.service';

const AHORA = new Date('2026-12-19T20:00:00.000Z');

describe('ModeracionService (HU-025)', () => {
  let service: ModeracionService;

  const prismaMock: any = {
    resena: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
    reporteResena: { create: jest.fn(), updateMany: jest.fn() },
    notificacion: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };

  const resena = (cambios: Record<string, unknown> = {}) => ({
    id_resena: 'r-1',
    id_usuario: 'u-maria',
    estado: 'PUBLICADA',
    establecimiento: { nombre_establecimiento: 'Don Pepe Metrocentro' },
    ...cambios,
  });

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.resena.findUnique.mockResolvedValue(resena());
    prismaMock.resena.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.reporteResena.create.mockResolvedValue({ id_reporte: 'rep-1', estado: 'PENDIENTE', fecha_creacion: AHORA });
    prismaMock.reporteResena.updateMany.mockResolvedValue({ count: 2 });

    const module = await Test.createTestingModule({
      providers: [ModeracionService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();
    service = module.get(ModeracionService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ============================================================= Reportar
  describe('reportar', () => {
    it('registra el reporte de una reseña publicada de otro usuario', async () => {
      const r = await service.reportar('r-1', 'u-carlos', { motivo: 'LENGUAJE_OFENSIVO', descripcion: '  Insultos  ' });

      expect(prismaMock.reporteResena.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { id_resena: 'r-1', id_usuario: 'u-carlos', motivo: 'LENGUAJE_OFENSIVO', descripcion: 'Insultos' },
        }),
      );
      expect(r).toMatchObject({ id_reporte: 'rep-1', estado: 'PENDIENTE' });
    });

    it('el autor no puede reportar su propia reseña', async () => {
      await expect(service.reportar('r-1', 'u-maria', { motivo: 'INFORMACION_FALSA' })).rejects.toThrow(
        BadRequestException,
      );
      expect(prismaMock.reporteResena.create).not.toHaveBeenCalled();
    });

    it('una reseña ya oculta no se puede reportar', async () => {
      prismaMock.resena.findUnique.mockResolvedValue(resena({ estado: 'OCULTA' }));

      await expect(service.reportar('r-1', 'u-carlos', { motivo: 'LENGUAJE_OFENSIVO' })).rejects.toThrow(
        ConflictException,
      );
    });

    it('un usuario no puede reportar dos veces la misma reseña', async () => {
      prismaMock.reporteResena.create.mockRejectedValue({ code: 'P2002' });

      await expect(service.reportar('r-1', 'u-carlos', { motivo: 'LENGUAJE_OFENSIVO' })).rejects.toThrow(
        'Ya reportó esta reseña',
      );
    });

    it('responde 404 si la reseña no existe', async () => {
      prismaMock.resena.findUnique.mockResolvedValue(null);

      await expect(service.reportar('r-x', 'u-carlos', { motivo: 'LENGUAJE_OFENSIVO' })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================================= Bandeja de moderación
  it('lista las reseñas con reportes pendientes, primero las más reportadas', async () => {
    prismaMock.resena.findMany.mockResolvedValue([
      {
        id_resena: 'r-1',
        calificacion: 1,
        comentario: 'Pésimo',
        estado: 'PUBLICADA',
        fecha_creacion: AHORA,
        autor: { persona: { nombre_completo: 'María José López' } },
        establecimiento: { nombre_establecimiento: 'Don Pepe Metrocentro' },
        fotos: [],
        reportes: [
          { motivo: 'LENGUAJE_OFENSIVO', descripcion: null, fecha_creacion: AHORA, reportante: { persona: { nombre_completo: 'Carlos Mendoza' } } },
          { motivo: 'LENGUAJE_OFENSIVO', descripcion: 'Insultos', fecha_creacion: AHORA, reportante: { persona: { nombre_completo: 'Ana Ruiz' } } },
        ],
      },
    ]);
    prismaMock.resena.count.mockResolvedValue(1);

    const r = await service.listarReportadas({});

    expect(prismaMock.resena.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { reportes: { some: { estado: 'PENDIENTE' } } },
        orderBy: [{ reportes: { _count: 'desc' } }, { fecha_creacion: 'asc' }],
        skip: 0,
        take: 20,
      }),
    );
    expect(r.datos[0]).toMatchObject({
      id_resena: 'r-1',
      autor: 'María José López',
      reportes_pendientes: 2,
      motivos: ['LENGUAJE_OFENSIVO'],
    });
    expect(r.total).toBe(1);
  });

  // ============================================================= Moderar
  describe('moderar', () => {
    it('OCULTAR: oculta la reseña, atiende sus reportes y avisa al autor con el motivo', async () => {
      const r = await service.moderar('r-1', 'u-admin', {
        decision: 'OCULTAR',
        motivo: 'Contiene lenguaje ofensivo hacia el personal.',
      });

      expect(prismaMock.resena.updateMany).toHaveBeenCalledWith({
        where: { id_resena: 'r-1', estado: 'PUBLICADA' },
        data: {
          estado: 'OCULTA',
          motivo_moderacion: 'Contiene lenguaje ofensivo hacia el personal.',
          id_moderador: 'u-admin',
          fecha_moderacion: AHORA,
        },
      });
      expect(prismaMock.reporteResena.updateMany).toHaveBeenCalledWith({
        where: { id_resena: 'r-1', estado: 'PENDIENTE' },
        data: { estado: 'ATENDIDO' },
      });
      expect(prismaMock.notificacion.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ id_usuario: 'u-maria', tipo: 'RESENA_MODERADA' }),
      });
      expect(r).toEqual({ id_resena: 'r-1', decision: 'OCULTAR', estado: 'OCULTA', reportes_atendidos: 2 });
    });

    it('OCULTAR exige un motivo', async () => {
      await expect(service.moderar('r-1', 'u-admin', { decision: 'OCULTAR' })).rejects.toThrow(BadRequestException);
      expect(prismaMock.resena.updateMany).not.toHaveBeenCalled();
    });

    it('OCULTAR una reseña que ya no está publicada responde 409 sin tocar los reportes', async () => {
      prismaMock.resena.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.moderar('r-1', 'u-admin', { decision: 'OCULTAR', motivo: 'Lenguaje ofensivo.' }),
      ).rejects.toThrow(ConflictException);
      expect(prismaMock.reporteResena.updateMany).not.toHaveBeenCalled();
    });

    it('MANTENER: la reseña sigue publicada, se descartan los reportes y no se avisa al autor', async () => {
      const r = await service.moderar('r-1', 'u-admin', { decision: 'MANTENER' });

      expect(prismaMock.resena.updateMany).toHaveBeenCalledWith({
        where: { id_resena: 'r-1', estado: 'PUBLICADA' },
        data: { id_moderador: 'u-admin', fecha_moderacion: AHORA },
      });
      expect(prismaMock.reporteResena.updateMany).toHaveBeenCalled();
      expect(prismaMock.notificacion.create).not.toHaveBeenCalled();
      expect(r.estado).toBe('PUBLICADA');
    });

    it('RESTAURAR: vuelve a publicar una reseña oculta y avisa al autor', async () => {
      prismaMock.resena.findUnique.mockResolvedValue(resena({ estado: 'OCULTA' }));

      const r = await service.moderar('r-1', 'u-admin', { decision: 'RESTAURAR' });

      expect(prismaMock.resena.updateMany).toHaveBeenCalledWith({
        where: { id_resena: 'r-1', estado: 'OCULTA' },
        data: { estado: 'PUBLICADA', motivo_moderacion: null, id_moderador: 'u-admin', fecha_moderacion: AHORA },
      });
      expect(prismaMock.notificacion.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ id_usuario: 'u-maria', tipo: 'RESENA_MODERADA' }),
      });
      expect(r.estado).toBe('PUBLICADA');
    });

    it('RESTAURAR una reseña que no está oculta responde 409', async () => {
      prismaMock.resena.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.moderar('r-1', 'u-admin', { decision: 'RESTAURAR' })).rejects.toThrow(ConflictException);
    });

    it('responde 404 si la reseña no existe', async () => {
      prismaMock.resena.findUnique.mockResolvedValue(null);

      await expect(service.moderar('r-x', 'u-admin', { decision: 'MANTENER' })).rejects.toThrow(NotFoundException);
    });
  });
});