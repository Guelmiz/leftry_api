import { Test } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AdminIncidenciasService } from './admin-incidencias.service';
import { PrismaService } from '../prisma/prisma.service';

const AHORA = new Date('2026-12-08T03:00:00.000Z');

describe('AdminIncidenciasService · regla D5 y reactivación (HU-023)', () => {
  let service: AdminIncidenciasService;

  const prismaMock: any = {
    incidencia: { findUnique: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
    pedido: { updateMany: jest.fn(), findMany: jest.fn() },
    historialPedido: { create: jest.fn(), createMany: jest.fn() },
    usuario: { update: jest.fn() },
    notificacion: { create: jest.fn(), createMany: jest.fn() },
    comercio: { findUnique: jest.fn(), updateMany: jest.fn() },
    publicacion: { findMany: jest.fn(), updateMany: jest.fn() },
    historialPublicacion: { createMany: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const eventosMock = { emit: jest.fn() };

  const incidencia = {
    id_incidencia: 'inc-3',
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
    },
  };

  const penalizar = { resultado: 'PENALIZAR_COMERCIO' as const, notas_auditoria: 'Evidencia verificada.' };

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.incidencia.findUnique.mockResolvedValue(incidencia);
    prismaMock.incidencia.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.incidencia.count.mockResolvedValue(3); // tercera penalización en 30 días
    prismaMock.pedido.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.comercio.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.comercio.findUnique.mockResolvedValue({
      id_comercio: 'c-1',
      estado: 'ACTIVO',
      id_representante: 'u-rep',
      nombre_comercio: 'Don Pepe',
    });
    prismaMock.publicacion.findMany.mockResolvedValue([
      { id_publicacion: 'pub-1', estado: 'ACTIVA' },
      { id_publicacion: 'pub-2', estado: 'PAUSADA' },
    ]);
    prismaMock.publicacion.updateMany.mockResolvedValue({ count: 2 });
    prismaMock.pedido.findMany.mockResolvedValue([
      { id_pedido: 'ped-7', id_usuario: 'u-ana', publicacion: { producto: { titulo: 'Pan de coco' } } },
    ]);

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

  // ============================================================= Regla D5
  describe('regla D5 al penalizar al comercio', () => {
    it('cuenta las penalizaciones del comercio en los últimos 30 días; con menos de 3 no suspende', async () => {
      prismaMock.incidencia.count.mockResolvedValue(2);

      const r = await service.resolver('inc-3', 'u-admin', penalizar);

      expect(prismaMock.incidencia.count).toHaveBeenCalledWith({
        where: {
          estado: 'CERRADA',
          resultado: 'PENALIZAR_COMERCIO',
          fecha_resolucion: { gte: new Date('2026-11-08T03:00:00.000Z') },
          pedido: { publicacion: { producto: { establecimiento: { id_comercio: 'c-1' } } } },
        },
      });
      expect(prismaMock.comercio.updateMany).not.toHaveBeenCalled();
      expect(r.comercio_suspendido).toBe(false);
    });

    it('con la tercera penalización suspende el comercio (solo si estaba ACTIVO)', async () => {
      const r = await service.resolver('inc-3', 'u-admin', penalizar);

      expect(prismaMock.comercio.updateMany).toHaveBeenCalledWith({
        where: { id_comercio: 'c-1', estado: 'ACTIVO' },
        data: {
          estado: 'SUSPENDIDO',
          motivo_estado: 'Suspensión automática: 3 incidencias penalizadas en los últimos 30 días',
          fecha_cambio_estado: AHORA,
        },
      });
      expect(r.comercio_suspendido).toBe(true);
    });

    it('suspende todas las publicaciones vigentes del comercio y lo registra en su historial', async () => {
      await service.resolver('inc-3', 'u-admin', penalizar);

      expect(prismaMock.publicacion.findMany).toHaveBeenCalledWith({
        where: {
          estado: { in: ['ACTIVA', 'AGOTADA', 'PAUSADA'] },
          producto: { establecimiento: { id_comercio: 'c-1' } },
        },
        select: { id_publicacion: true, estado: true },
      });
      expect(prismaMock.publicacion.updateMany).toHaveBeenCalledWith({
        where: { id_publicacion: { in: ['pub-1', 'pub-2'] }, estado: { in: ['ACTIVA', 'AGOTADA', 'PAUSADA'] } },
        data: { estado: 'SUSPENDIDA' },
      });
      const historial = prismaMock.historialPublicacion.createMany.mock.calls[0][0].data;
      expect(historial).toEqual([
        expect.objectContaining({ id_publicacion: 'pub-1', id_usuario: 'u-admin', estado_anterior: 'ACTIVA', estado_nuevo: 'SUSPENDIDA' }),
        expect.objectContaining({ id_publicacion: 'pub-2', id_usuario: 'u-admin', estado_anterior: 'PAUSADA', estado_nuevo: 'SUSPENDIDA' }),
      ]);
    });

    it('cancela las reservas pendientes y avisa a cada consumidor', async () => {
      await service.resolver('inc-3', 'u-admin', penalizar);

      expect(prismaMock.pedido.updateMany).toHaveBeenCalledWith({
        where: { id_pedido: { in: ['ped-7'] }, estado: 'PENDIENTE_RETIRO' },
        data: { estado: 'CANCELADA_COMERCIO', motivo_cancelacion: 'El comercio fue suspendido por la administración' },
      });
      expect(prismaMock.historialPedido.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            id_pedido: 'ped-7',
            id_usuario: 'u-admin',
            estado_anterior: 'PENDIENTE_RETIRO',
            estado_nuevo: 'CANCELADA_COMERCIO',
          }),
        ],
      });
      const avisos = prismaMock.notificacion.createMany.mock.calls
        .map((c: any) => c[0].data)
        .flat()
        .filter((n: any) => n.tipo === 'PEDIDO_CANCELADO_COMERCIO');
      expect(avisos).toEqual([expect.objectContaining({ id_usuario: 'u-ana', id_pedido: 'ped-7' })]);
    });

    it('avisa al representante que su comercio fue suspendido', async () => {
      await service.resolver('inc-3', 'u-admin', penalizar);

      expect(prismaMock.notificacion.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ id_usuario: 'u-rep', tipo: 'COMERCIO_SUSPENDIDO' }),
      });
    });

    it('después de confirmar retira las publicaciones del catálogo en vivo', async () => {
      await service.resolver('inc-3', 'u-admin', penalizar);

      expect(eventosMock.emit).toHaveBeenCalledWith('publicacion.stock-cambiado', { id_publicacion: 'pub-1' });
      expect(eventosMock.emit).toHaveBeenCalledWith('publicacion.stock-cambiado', { id_publicacion: 'pub-2' });
    });

    it('si el comercio ya estaba suspendido no repite los efectos', async () => {
      prismaMock.comercio.updateMany.mockResolvedValue({ count: 0 });

      const r = await service.resolver('inc-3', 'u-admin', penalizar);

      expect(prismaMock.publicacion.findMany).not.toHaveBeenCalled();
      expect(eventosMock.emit).not.toHaveBeenCalled();
      expect(r.comercio_suspendido).toBe(false);
    });

    it('las resoluciones sin penalización al comercio no evalúan la regla', async () => {
      await service.resolver('inc-3', 'u-admin', { ...penalizar, resultado: 'SIN_PENALIZACION' });

      expect(prismaMock.incidencia.count).not.toHaveBeenCalled();
      expect(prismaMock.comercio.updateMany).not.toHaveBeenCalled();
    });
  });

  // ============================================================= Suspensión manual
  describe('suspenderComercio (manual)', () => {
    it('aplica los mismos efectos con el motivo indicado por el administrador', async () => {
      const r = await service.suspenderComercio('c-1', 'u-admin', 'Reportes reiterados verificados.');

      expect(prismaMock.comercio.updateMany).toHaveBeenCalledWith({
        where: { id_comercio: 'c-1', estado: 'ACTIVO' },
        data: { estado: 'SUSPENDIDO', motivo_estado: 'Reportes reiterados verificados.', fecha_cambio_estado: AHORA },
      });
      expect(prismaMock.publicacion.updateMany).toHaveBeenCalled();
      expect(r).toMatchObject({ id_comercio: 'c-1', estado: 'SUSPENDIDO', publicaciones_suspendidas: 2, reservas_canceladas: 1 });
    });

    it('solo suspende comercios activos', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue({ id_comercio: 'c-1', estado: 'PENDIENTE_VALIDACION' });

      await expect(service.suspenderComercio('c-1', 'u-admin', 'Motivo suficiente.')).rejects.toThrow(ConflictException);
      expect(prismaMock.comercio.updateMany).not.toHaveBeenCalled();
    });

    it('responde 404 si el comercio no existe', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(null);

      await expect(service.suspenderComercio('c-x', 'u-admin', 'Motivo suficiente.')).rejects.toThrow(NotFoundException);
    });
  });

  // ============================================================= Reactivación
  describe('reactivarComercio', () => {
    it('pasa un comercio SUSPENDIDO a ACTIVO dejando constancia del motivo', async () => {
      const r = await service.reactivarComercio('c-1', 'Presentó un plan de mejora.');

      expect(prismaMock.comercio.updateMany).toHaveBeenCalledWith({
        where: { id_comercio: 'c-1', estado: 'SUSPENDIDO' },
        data: {
          estado: 'ACTIVO',
          motivo_estado: 'Reactivado por la administración: Presentó un plan de mejora.',
          fecha_cambio_estado: AHORA,
        },
      });
      expect(r).toMatchObject({ id_comercio: 'c-1', estado: 'ACTIVO' });
    });

    it('si no está suspendido responde 409; si no existe, 404', async () => {
      prismaMock.comercio.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.reactivarComercio('c-1')).rejects.toThrow(ConflictException);

      prismaMock.comercio.findUnique.mockResolvedValue(null);
      await expect(service.reactivarComercio('c-x')).rejects.toThrow(NotFoundException);
    });
  });
});