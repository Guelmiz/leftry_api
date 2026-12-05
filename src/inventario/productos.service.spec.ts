import { Test } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ProductosService } from './productos.service';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { PrismaService } from '../prisma/prisma.service';
import { CrearProductoDto } from './dto/crear-producto.dto';

describe('ProductosService', () => {
  let service: ProductosService;

  const prismaMock: any = {
    categoriaProducto: { findUnique: jest.fn() },
    producto: { create: jest.fn(), findMany: jest.fn() },
  };
  const accesoMock = { verificarGestion: jest.fn() };

  const dto = (): CrearProductoDto => ({
    id_categoria_producto: 2,
    titulo: 'Pan de coco',
    descripcion: 'Pan dulce horneado del día',
    ingredientes: 'Harina de trigo, coco rallado, mantequilla, azúcar',
    alergenos: ['GLUTEN', 'LACTEOS', 'GLUTEN'],
    imagen_url: 'https://ejemplo.com/pan-de-coco.jpg',
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    accesoMock.verificarGestion.mockResolvedValue({});
    prismaMock.categoriaProducto.findUnique.mockResolvedValue({ id_categoria_producto: 2, estado: true });

    const module = await Test.createTestingModule({
      providers: [
        ProductosService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
      ],
    }).compile();
    service = module.get(ProductosService);
  });

  it('crea el producto en el establecimiento, con alérgenos sin repetir', async () => {
    await service.crear('e-1', 'u-1', dto());

    expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-1', ['ACTIVO', 'PENDIENTE_VALIDACION']);
    const data = prismaMock.producto.create.mock.calls[0][0].data;
    expect(data.id_establecimiento).toBe('e-1');
    expect(data.id_categoria_producto).toBe(2);
    expect(data.titulo).toBe('Pan de coco');
    expect(data.alergenos).toEqual(['GLUTEN', 'LACTEOS']);
  });

  it('rechaza una categoría inexistente o deshabilitada', async () => {
    prismaMock.categoriaProducto.findUnique.mockResolvedValue({ id_categoria_producto: 2, estado: false });

    await expect(service.crear('e-1', 'u-1', dto())).rejects.toThrow(BadRequestException);
    expect(prismaMock.producto.create).not.toHaveBeenCalled();
  });

  it('no crea nada si el usuario no puede gestionar el establecimiento', async () => {
    accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

    await expect(service.crear('e-1', 'intruso', dto())).rejects.toThrow(ForbiddenException);
    expect(prismaMock.producto.create).not.toHaveBeenCalled();
  });

  it('lista solo los productos activos del establecimiento', async () => {
    prismaMock.producto.findMany.mockResolvedValue([]);

    await service.listar('e-1', 'u-1');

    expect(prismaMock.producto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id_establecimiento: 'e-1', estado: true } }),
    );
  });
});