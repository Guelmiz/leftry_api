import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PublicacionesService } from './publicaciones.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';

const INICIO = new Date('2026-12-07T23:00:00.000Z');
const FIN = new Date('2026-12-08T02:00:00.000Z');

describe('PublicacionesService · historial del comercio (HU-009)', () => {
  let service: PublicacionesService;

  const prismaMock: any = {
    publicacion: { count: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
    pedido: { groupBy: jest.fn() },
  };
  const accesoMock = { verificarGestion: jest.fn() };
  const eventosMock = { emit: jest.fn() };

  const pub = (cambios: Record<string, unknown> = {}) => ({
    id_publicacion: 'pub-1',
    estado: 'EXPIRADA',
    precio_original: 120,
    precio_oferta: 80,
    cantidad_inicial: 10,
    cantidad_disponible: 0,
    fecha_elaboracion: new Date('2026-12-07T18:00:00.000Z'),
    inicio_retiro: INICIO,
    fin_retiro: FIN,
    fecha_creacion: new Date('2026-12-07T19:00:00.000Z'),
    producto: {
      id_establecimiento: 'e-1',
      titulo: 'Pan de coco',
      imagen_url: null,
      categoria: { nombre_categoria: 'Panadería y Repostería' },
    },
    ...cambios,
  });

  /** Pedidos agrupados por estado: 6 entregadas, 2 pendientes, 1 cancelada, 1 no retirada */
  const filasPedidos = [
    { id_publicacion: 'pub-1', estado: 'ENTREGADA', _sum: { cantidad: 6, total: 480 } },
    { id_publicacion: 'pub-1', estado: 'PENDIENTE_RETIRO', _sum: { cantidad: 2, total: 160 } },
    { id_publicacion: 'pub-1', estado: 'CANCELADA_USUARIO', _sum: { cantidad: 1, total: 80 } },
    { id_publicacion: 'pub-1', estado: 'NO_RETIRADA', _sum: { cantidad: 1, total: 80 } },
  ];

  beforeEach(async () => {
    jest.clearAllMocks();
    accesoMock.verificarGestion.mockResolvedValue(undefined);
    prismaMock.publicacion.count.mockResolvedValue(1);
    prismaMock.publicacion.findMany.mockResolvedValue([pub()]);
    prismaMock.pedido.groupBy.mockResolvedValue(filasPedidos);

    const module = await Test.createTestingModule({
      providers: [
        PublicacionesService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
        { provide: EventEmitter2, useValue: eventosMock },
      ],
    }).compile();
    service = module.get(PublicacionesService);
  });

  // ============================================================= Listado
  describe('listarPorEstablecimiento', () => {
    it('verifica el acceso (aun con el comercio suspendido) y pagina desde el retiro más reciente', async () => {
      const r = await service.listarPorEstablecimiento('e-1', 'u-1', {});

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-1', ['ACTIVO', 'SUSPENDIDO']);
      expect(prismaMock.publicacion.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { producto: { id_establecimiento: 'e-1' } },
          orderBy: { inicio_retiro: 'desc' },
          skip: 0,
          take: 20,
        }),
      );
      expect(r).toMatchObject({ total: 1, pagina: 1, por_pagina: 20 });
      expect(r.datos).toHaveLength(1);
    });

    it('aplica el filtro de estado, el rango de fechas (hora de Managua) y la página', async () => {
      await service.listarPorEstablecimiento('e-1', 'u-1', {
        estado: 'EXPIRADA',
        desde: '2026-12-01',
        hasta: '2026-12-07',
        pagina: 2,
        por_pagina: 10,
      });

      const args = prismaMock.publicacion.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        producto: { id_establecimiento: 'e-1' },
        estado: 'EXPIRADA',
        inicio_retiro: {
          gte: new Date('2026-12-01T06:00:00.000Z'),
          lt: new Date('2026-12-08T06:00:00.000Z'),
        },
      });
      expect(args.skip).toBe(10);
      expect(args.take).toBe(10);
      expect(prismaMock.publicacion.count).toHaveBeenCalledWith({ where: args.where });
    });

    it('calcula las métricas de reservas, entregas, ingresos y porcentaje rescatado', async () => {
      const r = await service.listarPorEstablecimiento('e-1', 'u-1', {});

      expect(prismaMock.pedido.groupBy).toHaveBeenCalledWith({
        by: ['id_publicacion', 'estado'],
        where: { id_publicacion: { in: ['pub-1'] } },
        _sum: { cantidad: true, total: true },
      });
      expect(r.datos[0]).toMatchObject({
        id_publicacion: 'pub-1',
        titulo: 'Pan de coco',
        estado: 'EXPIRADA',
        descuento_pct: 33,
        metricas: {
          unidades_reservadas: 9,
          unidades_entregadas: 6,
          unidades_pendientes: 2,
          unidades_canceladas: 1,
          unidades_no_retiradas: 1,
          ingresos: 480,
          porcentaje_rescatado: 60,
        },
      });
    });

    it('sin publicaciones no consulta las métricas', async () => {
      prismaMock.publicacion.count.mockResolvedValue(0);
      prismaMock.publicacion.findMany.mockResolvedValue([]);

      const r = await service.listarPorEstablecimiento('e-1', 'u-1', {});

      expect(prismaMock.pedido.groupBy).not.toHaveBeenCalled();
      expect(r).toEqual({ total: 0, pagina: 1, por_pagina: 20, datos: [] });
    });

    it('rechaza un rango de fechas invertido', async () => {
      await expect(
        service.listarPorEstablecimiento('e-1', 'u-1', { desde: '2026-12-10', hasta: '2026-12-01' }),
      ).rejects.toThrow(BadRequestException);
      expect(prismaMock.publicacion.findMany).not.toHaveBeenCalled();
    });
  });

  // ============================================================= Detalle
  describe('detalleParaComercio', () => {
    it('muestra la publicación con sus métricas y el historial de estados con su autor', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue({
        ...pub(),
        historial: [
          {
            estado_anterior: null,
            estado_nuevo: 'ACTIVA',
            fecha: new Date('2026-12-07T19:00:00.000Z'),
            observacion: 'Publicación creada',
            cambiado_por: { persona: { nombre_completo: 'Carlos Mendoza' } },
          },
          {
            estado_anterior: 'ACTIVA',
            estado_nuevo: 'EXPIRADA',
            fecha: FIN,
            observacion: 'Expirada automáticamente al vencer la ventana de retiro',
            cambiado_por: { persona: { nombre_completo: 'Sistema Leftry' } },
          },
        ],
      });

      const r = await service.detalleParaComercio('pub-1', 'u-1');

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-1', ['ACTIVO', 'SUSPENDIDO']);
      expect(r.metricas.porcentaje_rescatado).toBe(60);
      expect(r.historial).toEqual([
        {
          estado_anterior: null,
          estado_nuevo: 'ACTIVA',
          fecha: new Date('2026-12-07T19:00:00.000Z'),
          observacion: 'Publicación creada',
          autor: 'Carlos Mendoza',
        },
        {
          estado_anterior: 'ACTIVA',
          estado_nuevo: 'EXPIRADA',
          fecha: FIN,
          observacion: 'Expirada automáticamente al vencer la ventana de retiro',
          autor: 'Sistema Leftry',
        },
      ]);
    });

    it('responde 404 si la publicación no existe', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(null);

      await expect(service.detalleParaComercio('pub-x', 'u-1')).rejects.toThrow(NotFoundException);
    });
  });
});