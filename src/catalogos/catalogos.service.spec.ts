import { Test } from '@nestjs/testing';
import { CatalogosService } from './catalogos.service';
import { PrismaService } from '../prisma/prisma.service';

describe('CatalogosService', () => {
  let service: CatalogosService;

  const prismaMock: any = {
    categoriaProducto: { findMany: jest.fn() },
    categoriaComercio: { findMany: jest.fn() },
    departamento: { findMany: jest.fn() },
    municipio: { findMany: jest.fn() },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [CatalogosService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();
    service = module.get(CatalogosService);
  });

  it('categorías de producto: solo las activas, ordenadas por nombre', async () => {
    await service.categoriasProducto();

    expect(prismaMock.categoriaProducto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { estado: true }, orderBy: { nombre_categoria: 'asc' } }),
    );
  });

  it('categorías de comercio: solo las activas, ordenadas por nombre', async () => {
    await service.categoriasComercio();

    expect(prismaMock.categoriaComercio.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { estado: true }, orderBy: { nombre_categoria: 'asc' } }),
    );
  });

  it('departamentos: solo los activos, ordenados por nombre', async () => {
    await service.departamentos();

    expect(prismaMock.departamento.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { estado: true }, orderBy: { nombre_departamento: 'asc' } }),
    );
  });

  it('municipios: todos los activos cuando no se indica departamento', async () => {
    await service.municipios();

    expect(prismaMock.municipio.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { estado: true }, orderBy: { nombre_municipio: 'asc' } }),
    );
  });

  it('municipios: filtra por departamento cuando se indica', async () => {
    await service.municipios(1);

    expect(prismaMock.municipio.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { estado: true, id_departamento: 1 } }),
    );
  });
});