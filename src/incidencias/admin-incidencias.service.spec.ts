import { Test } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AdminIncidenciasService } from './admin-incidencias.service';
import { PrismaService } from '../prisma/prisma.service';

const AHORA = new Date('2026-12-08T03:00:00.000Z');

describe('AdminIncidenciasService (HU-023)', () => {
  let service: AdminIncidenciasService;

  const prismaMock: any = {
    incidencia: { findMany: jest.fn(), count: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
    pedido: { updateMany: jest.fn() },
    historialPedido: { create: jest.fn() },
    usuario: { update: jest.fn() },
    notificacion: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const eventosMock = { emit: jest.fn() };

  /** Incidencia reportada por la consumidora sobre un pedido EN_INCIDENCIA */
  const incidencia = (cambios: Record<string, unknown> = {}, cambiosPedido: Record<string, unknown> = {}) => ({
    id_incidencia: 'inc-1',
    estado: 'EN_REVISION',
    id_reportado_por: 'u-maria',
    categoria: { nombre_categoria: 'Producto en mal estado' },
    pedido: {
      id_pedido: 'ped-1',
      estado: 'EN_INCIDENCIA',
      id_usuario: 'u-maria',
      publicacion: {
        producto: {
          titulo: 'Pan de coco',
          establecimiento: { id_establecimiento: 'e-1', id_encargado: 'u-enc', id_comercio: 'c-1' },
        },
      },
      ...cambiosPedido,
    },
    ...cambios,
  });

  const dto = (resultado: any) => ({
    resultado,
    notas_auditoria: 'Se verificó la evidencia aportada por ambas partes.',
  });

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.incidencia.findMany.mockResolvedValue([]);
    prismaMock.incidencia.count.mockResolvedValue(0);
    prismaMock.incidencia.findUnique.mockResolvedValue(incidencia());
    prismaMock.incidencia.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.pedido.updateMany.mockResolvedValue({ count: 1 });

    const module = await Test.createTestingModule({
      providers: [
        AdminIncidenciasService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: EventEmitter2, useValue: eventosMock },
      ],
    }).compile();
    service = module.get(AdminIncidenciasService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ============================================================= Bandeja
  describe('listar', () => {
    it('por defecto muestra las activas, primero la prioridad ALTA y luego las más antiguas', async () => {
      const r = await service.listar({});

      expect(prismaMock.incidencia.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { estado: { in: ['ABIERTA', 'EN_REVISION'] } },
          orderBy: [{ categoria: { prioridad: 'desc' } }, { fecha_creacion: 'asc' }],
          skip: 0,
          take: 20,
        }),
      );
      expect(r).toMatchObject({ total: 0, pagina: 1, por_pagina: 20, datos: [] });
    });

    it('filtra por estado y prioridad', async () => {
      await service.listar({ estado: 'CERRADA', prioridad: 'ALTA', pagina: 2, por_pagina: 10 });

      const args = prismaMock.incidencia.findMany.mock.calls[0][0];
      expect(args.where).toEqual({ estado: 'CERRADA', categoria: { prioridad: 'ALTA' } });
      expect(args.skip).toBe(10);
    });
  });

  // ============================================================= Revisión
  describe('tomarEnRevision', () => {
    it('pasa una incidencia ABIERTA a EN_REVISION registrando al administrador', async () => {
      const r = await service.tomarEnRevision('inc-1', 'u-admin');

      expect(prismaMock.incidencia.updateMany).toHaveBeenCalledWith({
        where: { id_incidencia: 'inc-1', estado: 'ABIERTA' },
        data: { estado: 'EN_REVISION', id_resuelto_por: 'u-admin' },
      });
      expect(r).toEqual({ id_incidencia: 'inc-1', estado: 'EN_REVISION' });
    });

    it('si ya no está ABIERTA responde 409', async () => {
      prismaMock.incidencia.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.tomarEnRevision('inc-1', 'u-admin')).rejects.toThrow(ConflictException);
    });

    it('si no existe responde 404', async () => {
      prismaMock.incidencia.updateMany.mockResolvedValue({ count: 0 });
      prismaMock.incidencia.findUnique.mockResolvedValue(null);

      await expect(service.tomarEnRevision('inc-x', 'u-admin')).rejects.toThrow(NotFoundException);
    });
  });

  // ============================================================= Resolución
  describe('resolver', () => {
    it('cierra la incidencia de forma condicionada con resultado, notas, administrador y fecha', async () => {
      await service.resolver('inc-1', 'u-admin', dto('SIN_PENALIZACION'));

      expect(prismaMock.incidencia.updateMany).toHaveBeenCalledWith({
        where: { id_incidencia: 'inc-1', estado: { in: ['ABIERTA', 'EN_REVISION'] } },
        data: {
          estado: 'CERRADA',
          resultado: 'SIN_PENALIZACION',
          notas_auditoria: 'Se verificó la evidencia aportada por ambas partes.',
          id_resuelto_por: 'u-admin',
          fecha_resolucion: AHORA,
        },
      });
    });

    it('sin penalización el pedido vuelve a ENTREGADA y queda en su historial', async () => {
      const r = await service.resolver('inc-1', 'u-admin', dto('SIN_PENALIZACION'));

      expect(prismaMock.pedido.updateMany).toHaveBeenCalledWith({
        where: { id_pedido: 'ped-1', estado: 'EN_INCIDENCIA' },
        data: { estado: 'ENTREGADA' },
      });
      expect(prismaMock.historialPedido.create).toHaveBeenCalledWith({
        data: {
          id_pedido: 'ped-1',
          id_usuario: 'u-admin',
          estado_anterior: 'EN_INCIDENCIA',
          estado_nuevo: 'ENTREGADA',
          observacion: 'Incidencia resuelta: SIN_PENALIZACION',
        },
      });
      expect(r).toMatchObject({ estado: 'CERRADA', resultado: 'SIN_PENALIZACION', estado_pedido: 'ENTREGADA' });
    });

    it('con penalización al comercio el pedido pasa a NO_ENTREGADA', async () => {
      await service.resolver('inc-1', 'u-admin', dto('PENALIZAR_COMERCIO'));

      expect(prismaMock.pedido.updateMany).toHaveBeenCalledWith({
        where: { id_pedido: 'ped-1', estado: 'EN_INCIDENCIA' },
        data: { estado: 'NO_ENTREGADA' },
      });
    });

    it('un pedido NO_RETIRADA sin penalización no cambia de estado', async () => {
      prismaMock.incidencia.findUnique.mockResolvedValue(incidencia({}, { estado: 'NO_RETIRADA' }));

      const r = await service.resolver('inc-1', 'u-admin', dto('SIN_PENALIZACION'));

      expect(prismaMock.pedido.updateMany).not.toHaveBeenCalled();
      expect(r.estado_pedido).toBe('NO_RETIRADA');
    });

    it('con penalización al consumidor lo suspende 7 días y se lo notifica', async () => {
      await service.resolver('inc-1', 'u-admin', dto('PENALIZAR_CONSUMIDOR'));

      expect(prismaMock.usuario.update).toHaveBeenCalledWith({
        where: { id_usuario: 'u-maria' },
        data: { suspendido_hasta: new Date('2026-12-15T03:00:00.000Z') },
      });
      expect(prismaMock.notificacion.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ id_usuario: 'u-maria', tipo: 'CUENTA_SUSPENDIDA', id_pedido: 'ped-1' }),
      });
    });

    it('notifica la resolución a quien reportó y a la contraparte', async () => {
      await service.resolver('inc-1', 'u-admin', dto('SIN_PENALIZACION'));

      const data = prismaMock.notificacion.createMany.mock.calls[0][0].data;
      expect(data.map((n: any) => n.id_usuario)).toEqual(['u-maria', 'u-enc']);
      expect(data.every((n: any) => n.tipo === 'INCIDENCIA_RESUELTA' && n.id_pedido === 'ped-1')).toBe(true);
    });

    it('una incidencia ya cerrada no se vuelve a resolver', async () => {
      prismaMock.incidencia.findUnique.mockResolvedValue(incidencia({ estado: 'CERRADA' }));

      await expect(service.resolver('inc-1', 'u-admin', dto('SIN_PENALIZACION'))).rejects.toThrow(
        ConflictException,
      );
      expect(prismaMock.incidencia.updateMany).not.toHaveBeenCalled();
    });

    it('si otro administrador la cerró en ese instante responde 409 sin tocar el pedido', async () => {
      prismaMock.incidencia.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.resolver('inc-1', 'u-admin', dto('SIN_PENALIZACION'))).rejects.toThrow(
        ConflictException,
      );
      expect(prismaMock.pedido.updateMany).not.toHaveBeenCalled();
    });

    it('responde 404 si la incidencia no existe', async () => {
      prismaMock.incidencia.findUnique.mockResolvedValue(null);

      await expect(service.resolver('inc-x', 'u-admin', dto('SIN_PENALIZACION'))).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});