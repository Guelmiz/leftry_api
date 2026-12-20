import { Test } from '@nestjs/testing';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AdminCatalogosService } from './admin-catalogos.service';
import { PrismaService } from '../prisma/prisma.service';

describe('AdminCatalogosService (HU-022)', () => {
  let service: AdminCatalogosService;

  const delegado = () => ({
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    count: jest.fn(),
  });
  const prismaMock: any = {
    categoriaProducto: delegado(),
    categoriaComercio: delegado(),
    categoriaIncidencia: delegado(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prismaMock.categoriaProducto.create.mockResolvedValue({ id_categoria_producto: 7 });
    prismaMock.categoriaProducto.update.mockResolvedValue({ id_categoria_producto: 2 });
    prismaMock.categoriaProducto.findUnique.mockResolvedValue({
      id_categoria_producto: 2,
      estado: true,
      _count: { productos: 4 },
    });
    prismaMock.categoriaProducto.count.mockResolvedValue(5);

    const module = await Test.createTestingModule({
      providers: [AdminCatalogosService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();
    service = module.get(AdminCatalogosService);
  });

  // ============================================================= Listar
  it('lista todas las categorías del tipo, incluidas las inactivas, con su uso', async () => {
    prismaMock.categoriaComercio.findMany.mockResolvedValue([
      { id_categoria_comercio: 1, nombre_categoria: 'Hotel', estado: true, _count: { comercios: 3 } },
    ]);

    const r = await service.listar('comercio');

    expect(prismaMock.categoriaComercio.findMany).toHaveBeenCalledWith({
      orderBy: { nombre_categoria: 'asc' },
      include: { _count: { select: { comercios: true } } },
    });
    expect(r).toEqual([{ id_categoria_comercio: 1, nombre_categoria: 'Hotel', estado: true, en_uso: 3 }]);
  });

  it('rechaza un tipo de catálogo inexistente', async () => {
    await expect(service.listar('ciudades' as any)).rejects.toThrow(BadRequestException);
  });

  // ============================================================= Crear
  describe('crear', () => {
    it('crea una categoría de producto con el nombre normalizado', async () => {
      await service.crear('producto', { nombre_categoria: '  Comida rápida  ', descripcion: 'Hamburguesas' });

      expect(prismaMock.categoriaProducto.create).toHaveBeenCalledWith({
        data: { nombre_categoria: 'Comida rápida', descripcion: 'Hamburguesas' },
      });
    });

    it('un nombre repetido responde 409', async () => {
      prismaMock.categoriaProducto.create.mockRejectedValue({ code: 'P2002' });

      await expect(service.crear('producto', { nombre_categoria: 'Buffet' })).rejects.toThrow(ConflictException);
    });

    it('exige el nombre, y el origen en las categorías de incidencia', async () => {
      await expect(service.crear('producto', {})).rejects.toThrow(BadRequestException);
      await expect(service.crear('incidencia', { nombre_categoria: 'Demora' })).rejects.toThrow(BadRequestException);
      expect(prismaMock.categoriaIncidencia.create).not.toHaveBeenCalled();
    });

    it('rechaza campos que no corresponden al tipo', async () => {
      await expect(
        service.crear('comercio', { nombre_categoria: 'Panadería', descripcion: 'No aplica' }),
      ).rejects.toThrow(BadRequestException);
      expect(prismaMock.categoriaComercio.create).not.toHaveBeenCalled();
    });
  });

  // ============================================================= Actualizar
  describe('actualizar', () => {
    it('actualiza solo los campos enviados', async () => {
      await service.actualizar('producto', 2, { icono_url: 'https://cdn.leftry.ni/i.svg' });

      expect(prismaMock.categoriaProducto.update).toHaveBeenCalledWith({
        where: { id_categoria_producto: 2 },
        data: { icono_url: 'https://cdn.leftry.ni/i.svg' },
      });
    });

    it('responde 404 si la categoría no existe y 400 si no hay cambios', async () => {
      await expect(service.actualizar('producto', 2, {})).rejects.toThrow(BadRequestException);

      prismaMock.categoriaProducto.findUnique.mockResolvedValue(null);
      await expect(service.actualizar('producto', 99, { nombre_categoria: 'X Y' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('no cambia el origen de una categoría de incidencia que ya tiene incidencias', async () => {
      prismaMock.categoriaIncidencia.findUnique.mockResolvedValue({
        id_categoria_incidencia: 1,
        origen: 'CONSUMIDOR',
        estado: true,
        _count: { incidencias: 2 },
      });

      await expect(service.actualizar('incidencia', 1, { origen: 'COMERCIO' })).rejects.toThrow(ConflictException);
      expect(prismaMock.categoriaIncidencia.update).not.toHaveBeenCalled();
    });
  });

  // ============================================================= Activar / desactivar
  describe('cambiarEstado', () => {
    it('desactiva una categoría cuando quedan otras activas', async () => {
      await service.cambiarEstado('producto', 2, false);

      expect(prismaMock.categoriaProducto.count).toHaveBeenCalledWith({ where: { estado: true } });
      expect(prismaMock.categoriaProducto.update).toHaveBeenCalledWith({
        where: { id_categoria_producto: 2 },
        data: { estado: false },
      });
    });

    it('no desactiva la última categoría activa del catálogo', async () => {
      prismaMock.categoriaProducto.count.mockResolvedValue(1);

      await expect(service.cambiarEstado('producto', 2, false)).rejects.toThrow(ConflictException);
      expect(prismaMock.categoriaProducto.update).not.toHaveBeenCalled();
    });

    it('en incidencias, no desactiva la última activa de su origen', async () => {
      prismaMock.categoriaIncidencia.findUnique.mockResolvedValue({
        id_categoria_incidencia: 4,
        origen: 'COMERCIO',
        estado: true,
        _count: { incidencias: 0 },
      });
      prismaMock.categoriaIncidencia.count.mockResolvedValue(1);

      await expect(service.cambiarEstado('incidencia', 4, false)).rejects.toThrow(ConflictException);
      expect(prismaMock.categoriaIncidencia.count).toHaveBeenCalledWith({
        where: { estado: true, origen: 'COMERCIO' },
      });
    });

    it('activar siempre está permitido', async () => {
      prismaMock.categoriaProducto.findUnique.mockResolvedValue({
        id_categoria_producto: 2,
        estado: false,
        _count: { productos: 0 },
      });

      await service.cambiarEstado('producto', 2, true);

      expect(prismaMock.categoriaProducto.count).not.toHaveBeenCalled();
      expect(prismaMock.categoriaProducto.update).toHaveBeenCalledWith({
        where: { id_categoria_producto: 2 },
        data: { estado: true },
      });
    });
  });
});