import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Catálogos de solo lectura para los formularios del frontend.
 * Devuelven únicamente los registros activos (HU-022: borrado lógico).
 */
@Injectable()
export class CatalogosService {
  constructor(private readonly prisma: PrismaService) {}

  categoriasProducto() {
    return this.prisma.categoriaProducto.findMany({
      where: { estado: true },
      select: { id_categoria_producto: true, nombre_categoria: true, descripcion: true, icono_url: true },
      orderBy: { nombre_categoria: 'asc' },
    });
  }

  categoriasComercio() {
    return this.prisma.categoriaComercio.findMany({
      where: { estado: true },
      select: { id_categoria_comercio: true, nombre_categoria: true },
      orderBy: { nombre_categoria: 'asc' },
    });
  }

  departamentos() {
    return this.prisma.departamento.findMany({
      where: { estado: true },
      select: { id_departamento: true, nombre_departamento: true },
      orderBy: { nombre_departamento: 'asc' },
    });
  }

  municipios(idDepartamento?: number) {
    return this.prisma.municipio.findMany({
      where: { estado: true, ...(idDepartamento ? { id_departamento: idDepartamento } : {}) },
      select: { id_municipio: true, nombre_municipio: true, id_departamento: true },
      orderBy: { nombre_municipio: 'asc' },
    });
  }
}