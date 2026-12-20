import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { IncidenciasService } from './incidencias.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';

const AHORA = new Date('2026-12-08T03:00:00.000Z');      // lunes 21:00 Managua
const CANJE = new Date('2026-12-07T23:30:00.000Z');      // entregado hace 3,5 h
const FIN = new Date('2026-12-08T02:00:00.000Z');

const consumidor = { sub: 'u-maria', rol: 'CONSUMIDOR' } as any;
const encargado = { sub: 'u-enc', rol: 'ENCARGADO' } as any;

describe('IncidenciasService (HU-020)', () => {
  let service: IncidenciasService;

  const prismaMock: any = {
    pedido: { findUnique: jest.fn(), updateMany: jest.fn() },
    categoriaIncidencia: { findUnique: jest.fn(), findMany: jest.fn() },
    incidencia: { findFirst: jest.fn(), create: jest.fn(), findMany: jest.fn() },
    historialPedido: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const accesoMock = { verificarGestion: jest.fn() };

  const pedido = (cambios: Record<string, unknown> = {}) => ({
    id_pedido: 'ped-1',
    id_usuario: 'u-maria',
    estado: 'ENTREGADA',
    ticket: { fecha_canje: CANJE },
    publicacion: { fin_retiro: FIN, producto: { id_establecimiento: 'e-1' } },
    ...cambios,
  });

  const dto = {
    id_pedido: 'ped-1',
    id_categoria_incidencia: 1,
    descripcion: '  El pan estaba duro y con mal olor.  ',
  };

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.pedido.findUnique.mockResolvedValue(pedido());
    prismaMock.categoriaIncidencia.findUnique.mockResolvedValue({
      nombre_categoria: 'Producto en mal estado',
      origen: 'CONSUMIDOR',
      prioridad: 'ALTA',
      estado: true,
    });
    prismaMock.incidencia.findFirst.mockResolvedValue(null);
    prismaMock.incidencia.create.mockResolvedValue({
      id_incidencia: 'inc-1',
      estado: 'ABIERTA',
      fecha_creacion: AHORA,
    });
    prismaMock.pedido.updateMany.mockResolvedValue({ count: 1 });
    accesoMock.verificarGestion.mockResolvedValue(undefined);

    const module = await Test.createTestingModule({
      providers: [
        IncidenciasService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
      ],
    }).compile();
    service = module.get(IncidenciasService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ============================================================= Categorías
  it('cada lado ve solo las categorías activas de su origen', async () => {
    await service.categorias(consumidor);
    await service.categorias(encargado);

    expect(prismaMock.categoriaIncidencia.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ where: { origen: 'CONSUMIDOR', estado: true } }),
    );
    expect(prismaMock.categoriaIncidencia.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: { origen: 'COMERCIO', estado: true } }),
    );
  });

  // ============================================================= Reportar
  describe('reportar', () => {
    it('el consumidor reporta su pedido entregado: crea la incidencia y el pedido pasa a EN_INCIDENCIA', async () => {
      const r = await service.reportar(consumidor, dto);

      expect(prismaMock.incidencia.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            id_pedido: 'ped-1',
            id_categoria_incidencia: 1,
            id_reportado_por: 'u-maria',
            descripcion: 'El pan estaba duro y con mal olor.',
            evidencia_url: null,
          },
        }),
      );
      expect(prismaMock.pedido.updateMany).toHaveBeenCalledWith({
        where: { id_pedido: 'ped-1', estado: 'ENTREGADA' },
        data: { estado: 'EN_INCIDENCIA' },
      });
      expect(prismaMock.historialPedido.create).toHaveBeenCalledWith({
        data: {
          id_pedido: 'ped-1',
          id_usuario: 'u-maria',
          estado_anterior: 'ENTREGADA',
          estado_nuevo: 'EN_INCIDENCIA',
          observacion: 'Incidencia reportada: Producto en mal estado',
        },
      });
      expect(r).toMatchObject({
        id_incidencia: 'inc-1',
        estado: 'ABIERTA',
        categoria: 'Producto en mal estado',
        prioridad: 'ALTA',
      });
    });

    it('el comercio reporta un pedido de su local con una categoría de origen COMERCIO', async () => {
      prismaMock.categoriaIncidencia.findUnique.mockResolvedValue({
        nombre_categoria: 'Comportamiento inapropiado del cliente',
        origen: 'COMERCIO',
        prioridad: 'MEDIA',
        estado: true,
      });

      await service.reportar(encargado, { ...dto, id_categoria_incidencia: 4 });

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-enc', ['ACTIVO', 'SUSPENDIDO']);
      expect(prismaMock.incidencia.create).toHaveBeenCalled();
    });

    it('un pedido no retirado admite el reclamo del consumidor sin cambiar de estado', async () => {
      prismaMock.pedido.findUnique.mockResolvedValue(pedido({ estado: 'NO_RETIRADA', ticket: { fecha_canje: null } }));

      await service.reportar(consumidor, dto);

      expect(prismaMock.incidencia.create).toHaveBeenCalled();
      expect(prismaMock.pedido.updateMany).not.toHaveBeenCalled();
    });

    it('el consumidor no puede reportar un pedido ajeno (404)', async () => {
      prismaMock.pedido.findUnique.mockResolvedValue(pedido({ id_usuario: 'u-otro' }));

      await expect(service.reportar(consumidor, dto)).rejects.toThrow(NotFoundException);
      expect(prismaMock.incidencia.create).not.toHaveBeenCalled();
    });

    it('el comercio no puede reportar pedidos de otro establecimiento', async () => {
      accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

      await expect(service.reportar(encargado, dto)).rejects.toThrow(ForbiddenException);
      expect(prismaMock.incidencia.create).not.toHaveBeenCalled();
    });

    it('rechaza categorías inactivas o del otro origen', async () => {
      prismaMock.categoriaIncidencia.findUnique.mockResolvedValue({
        nombre_categoria: 'Comportamiento inapropiado del cliente',
        origen: 'COMERCIO',
        prioridad: 'MEDIA',
        estado: true,
      });
      await expect(service.reportar(consumidor, dto)).rejects.toThrow(BadRequestException);

      prismaMock.categoriaIncidencia.findUnique.mockResolvedValue({
        nombre_categoria: 'Producto en mal estado',
        origen: 'CONSUMIDOR',
        prioridad: 'ALTA',
        estado: false,
      });
      await expect(service.reportar(consumidor, dto)).rejects.toThrow(BadRequestException);

      expect(prismaMock.incidencia.create).not.toHaveBeenCalled();
    });

    it('solo admite pedidos en estados reportables', async () => {
      prismaMock.pedido.findUnique.mockResolvedValue(pedido({ estado: 'PENDIENTE_RETIRO' }));
      await expect(service.reportar(consumidor, dto)).rejects.toThrow(ConflictException);

      prismaMock.pedido.findUnique.mockResolvedValue(pedido({ estado: 'NO_RETIRADA' }));
      await expect(service.reportar(encargado, dto)).rejects.toThrow(ConflictException);

      expect(prismaMock.incidencia.create).not.toHaveBeenCalled();
    });

    it('rechaza el reporte fuera del plazo de 48 horas', async () => {
      prismaMock.pedido.findUnique.mockResolvedValue(
        pedido({ ticket: { fecha_canje: new Date('2026-12-05T23:00:00.000Z') } }),
      );

      await expect(service.reportar(consumidor, dto)).rejects.toThrow(
        'El plazo de 48 horas para reportar una incidencia de este pedido ya venció',
      );
    });

    it('no acepta una segunda incidencia mientras otra del mismo pedido está en revisión', async () => {
      prismaMock.incidencia.findFirst.mockResolvedValue({ id_incidencia: 'inc-0' });

      await expect(service.reportar(consumidor, dto)).rejects.toThrow(ConflictException);
      expect(prismaMock.incidencia.findFirst).toHaveBeenCalledWith({
        where: { id_pedido: 'ped-1', estado: { in: ['ABIERTA', 'EN_REVISION'] } },
        select: { id_incidencia: true },
      });
      expect(prismaMock.incidencia.create).not.toHaveBeenCalled();
    });

    it('responde 404 si el pedido no existe', async () => {
      prismaMock.pedido.findUnique.mockResolvedValue(null);

      await expect(service.reportar(consumidor, dto)).rejects.toThrow(NotFoundException);
    });
  });

  // ============================================================= Mis incidencias
  it('lista las incidencias reportadas por el usuario, las más recientes primero', async () => {
    prismaMock.incidencia.findMany.mockResolvedValue([]);

    await service.listarMias('u-maria');

    expect(prismaMock.incidencia.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id_reportado_por: 'u-maria' }, orderBy: { fecha_creacion: 'desc' } }),
    );
  });
});