import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { CrearProductoDto } from './dto/crear-producto.dto';
import type { TE_Comercio } from '../generated/prisma/enums';

/** El catálogo de productos se puede preparar mientras el comercio espera su aprobación */
const ESTADOS_PARA_CATALOGO: TE_Comercio[] = ['ACTIVO', 'PENDIENTE_VALIDACION'];
const TODOS_LOS_ESTADOS: TE_Comercio[] = ['ACTIVO', 'PENDIENTE_VALIDACION', 'RECHAZADO', 'SUSPENDIDO'];

@Injectable()
export class ProductosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
  ) {}

  async crear(idEstablecimiento: string, idUsuario: string, dto: CrearProductoDto) {
    await this.acceso.verificarGestion(idEstablecimiento, idUsuario, ESTADOS_PARA_CATALOGO);

    const categoria = await this.prisma.categoriaProducto.findUnique({
      where: { id_categoria_producto: dto.id_categoria_producto },
    });
    if (!categoria || !categoria.estado) {
      throw new BadRequestException('La categoría no existe o está deshabilitada');
    }

    return this.prisma.producto.create({
      data: {
        id_establecimiento: idEstablecimiento,
        id_categoria_producto: dto.id_categoria_producto,
        titulo: dto.titulo,
        descripcion: dto.descripcion,
        ingredientes: dto.ingredientes,
        alergenos: [...new Set(dto.alergenos ?? [])],
        imagen_url: dto.imagen_url,
      },
      include: { categoria: { select: { id_categoria_producto: true, nombre_categoria: true } } },
    });
  }

  /** El comercio siempre puede consultar sus productos, sin importar su estado */
  async listar(idEstablecimiento: string, idUsuario: string) {
    await this.acceso.verificarGestion(idEstablecimiento, idUsuario, TODOS_LOS_ESTADOS);

    return this.prisma.producto.findMany({
      where: { id_establecimiento: idEstablecimiento, estado: true },
      include: { categoria: { select: { id_categoria_producto: true, nombre_categoria: true } } },
      orderBy: { titulo: 'asc' },
    });
  }
}