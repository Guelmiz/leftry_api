import { Test } from '@nestjs/testing';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ReportesService } from './reportes.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';

// 1 de diciembre 03:00 UTC = 30 de noviembre 21:00 en Managua
const AHORA = new Date('2026-12-01T03:00:00.000Z');

describe('ReportesService · resumen mensual (HU-010)', () => {
  let service: ReportesService;

  const prismaMock: any = {
    comercio: { findUnique: jest.fn() },
    establecimiento: { findUnique: jest.fn() },
    pedido: { findMany: jest.fn() },
  };
  const accesoMock = { verificarGestion: jest.fn() };

  const pedido = (idEst: string, cantidad: number, total: number, comision: number) => ({
    cantidad,
    total,
    monto_comision: comision,
    publicacion: { producto: { id_establecimiento: idEst } },
  });

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    accesoMock.verificarGestion.mockResolvedValue(undefined);
    prismaMock.comercio.findUnique.mockResolvedValue({
      id_comercio: 'c-1',
      id_representante: 'u-rep',
      razon_social: 'Restaurante Don Pepe',
      establecimientos: [
        { id_establecimiento: 'e-1', nombre_establecimiento: 'Don Pepe Galerías' },
        { id_establecimiento: 'e-2', nombre_establecimiento: 'Don Pepe Metrocentro' },
      ],
    });
    prismaMock.establecimiento.findUnique.mockResolvedValue({
      id_establecimiento: 'e-2',
      nombre_establecimiento: 'Don Pepe Metrocentro',
    });
    prismaMock.pedido.findMany.mockResolvedValue([pedido('e-2', 2, 160, 16), pedido('e-2', 1, 80, 8)]);

    const module = await Test.createTestingModule({
      providers: [
        ReportesService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
      ],
    }).compile();
    service = module.get(ReportesService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ============================================================= Comercio (representante)
  describe('resumenComercio', () => {
    it('solo cuenta pedidos ENTREGADA canjeados dentro del mes (hora de Managua) de sus locales', async () => {
      await service.resumenComercio('c-1', 'u-rep', '2026-12');

      expect(prismaMock.pedido.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            estado: 'ENTREGADA',
            ticket: {
              is: {
                fecha_canje: {
                  gte: new Date('2026-12-01T06:00:00.000Z'),
                  lt: new Date('2027-01-01T06:00:00.000Z'),
                },
              },
            },
            publicacion: { producto: { id_establecimiento: { in: ['e-1', 'e-2'] } } },
          },
        }),
      );
    });

    it('devuelve el total del comercio y el desglose por establecimiento, incluidos los que no vendieron', async () => {
      const r = await service.resumenComercio('c-1', 'u-rep', '2026-12');

      expect(r).toEqual({
        mes: '2026-12',
        comercio: { id_comercio: 'c-1', razon_social: 'Restaurante Don Pepe' },
        ordenes_completadas: 2,
        unidades_entregadas: 3,
        ventas_totales: 240,
        comision: 24,
        ingreso_neto: 216,
        establecimientos: [
          {
            id_establecimiento: 'e-1',
            nombre_establecimiento: 'Don Pepe Galerías',
            ordenes_completadas: 0,
            unidades_entregadas: 0,
            ventas_totales: 0,
            comision: 0,
            ingreso_neto: 0,
          },
          {
            id_establecimiento: 'e-2',
            nombre_establecimiento: 'Don Pepe Metrocentro',
            ordenes_completadas: 2,
            unidades_entregadas: 3,
            ventas_totales: 240,
            comision: 24,
            ingreso_neto: 216,
          },
        ],
      });
    });

    it('sin mes indicado usa el mes actual de Managua (no el de UTC)', async () => {
      const r = await service.resumenComercio('c-1', 'u-rep');

      expect(r.mes).toBe('2026-11');
      const rango = prismaMock.pedido.findMany.mock.calls[0][0].where.ticket.is.fecha_canje;
      expect(rango).toEqual({
        gte: new Date('2026-11-01T06:00:00.000Z'),
        lt: new Date('2026-12-01T06:00:00.000Z'),
      });
    });

    it('solo el representante del comercio puede consultarlo', async () => {
      await expect(service.resumenComercio('c-1', 'u-otro', '2026-12')).rejects.toThrow(ForbiddenException);
      expect(prismaMock.pedido.findMany).not.toHaveBeenCalled();
    });

    it('responde 404 si el comercio no existe', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(null);

      await expect(service.resumenComercio('c-x', 'u-rep', '2026-12')).rejects.toThrow(NotFoundException);
    });

    it('rechaza un mes con formato inválido', async () => {
      await expect(service.resumenComercio('c-1', 'u-rep', '2026-13')).rejects.toThrow(BadRequestException);
      expect(prismaMock.comercio.findUnique).not.toHaveBeenCalled();
    });
  });

  // ============================================================= Establecimiento (encargado)
  describe('resumenEstablecimiento', () => {
    it('verifica el acceso (aun con el comercio suspendido) y resume solo ese local', async () => {
      const r = await service.resumenEstablecimiento('e-2', 'u-enc', '2026-12');

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-2', 'u-enc', ['ACTIVO', 'SUSPENDIDO']);
      expect(prismaMock.pedido.findMany.mock.calls[0][0].where.publicacion).toEqual({
        producto: { id_establecimiento: { in: ['e-2'] } },
      });
      expect(r).toEqual({
        mes: '2026-12',
        establecimiento: { id_establecimiento: 'e-2', nombre_establecimiento: 'Don Pepe Metrocentro' },
        ordenes_completadas: 2,
        unidades_entregadas: 3,
        ventas_totales: 240,
        comision: 24,
        ingreso_neto: 216,
      });
    });

    it('no permite consultar un establecimiento ajeno', async () => {
      accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

      await expect(service.resumenEstablecimiento('e-1', 'u-enc', '2026-12')).rejects.toThrow(ForbiddenException);
      expect(prismaMock.pedido.findMany).not.toHaveBeenCalled();
    });
  });
});