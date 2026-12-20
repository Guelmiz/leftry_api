import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CategoriaDto, TIPOS_CATALOGO, TipoCatalogo } from './dto/admin-catalogos.dto';

/** Configuración de cada catálogo maestro */
const CATALOGOS: Record<
  TipoCatalogo,
  { modelo: string; id: string; relacion: string; campos: (keyof CategoriaDto)[] }
> = {
  producto: {
    modelo: 'categoriaProducto',
    id: 'id_categoria_producto',
    relacion: 'productos',
    campos: ['nombre_categoria', 'descripcion', 'icono_url'],
  },
  comercio: {
    modelo: 'categoriaComercio',
    id: 'id_categoria_comercio',
    relacion: 'comercios',
    campos: ['nombre_categoria'],
  },
  incidencia: {
    modelo: 'categoriaIncidencia',
    id: 'id_categoria_incidencia',
    relacion: 'incidencias',
    campos: ['nombre_categoria', 'origen', 'prioridad'],
  },
};

/** HU-022: administración de los catálogos maestros (sin borrado: solo activar o desactivar) */
@Injectable()
export class AdminCatalogosService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(tipo: TipoCatalogo) {
    const cfg = this.config(tipo);
    const categorias = await this.delegado(tipo).findMany({
      orderBy: { nombre_categoria: 'asc' },
      include: { _count: { select: { [cfg.relacion]: true } } },
    });
    return categorias.map(({ _count, ...c }: any) => ({ ...c, en_uso: _count[cfg.relacion] }));
  }

  async crear(tipo: TipoCatalogo, dto: CategoriaDto) {
    const datos = this.datosPermitidos(tipo, dto);
    if (!datos.nombre_categoria) throw new BadRequestException('Indique el nombre de la categoría');
    if (tipo === 'incidencia' && !datos.origen) {
      throw new BadRequestException('Indique el origen de la categoría (COMERCIO o CONSUMIDOR)');
    }
    return this.guardar(() => this.delegado(tipo).create({ data: datos }));
  }

  async actualizar(tipo: TipoCatalogo, id: number, dto: CategoriaDto) {
    const datos = this.datosPermitidos(tipo, dto);
    if (Object.keys(datos).length === 0) throw new BadRequestException('Indique al menos un dato a modificar');

    const actual = await this.buscar(tipo, id);

    // Cambiar el origen alteraría el significado de los reportes ya registrados
    if (tipo === 'incidencia' && datos.origen && datos.origen !== actual.origen && actual._count.incidencias > 0) {
      throw new ConflictException('No se puede cambiar el origen de una categoría que ya tiene incidencias');
    }

    return this.guardar(() =>
      this.delegado(tipo).update({ where: { [this.config(tipo).id]: id }, data: datos }),
    );
  }

  async cambiarEstado(tipo: TipoCatalogo, id: number, activo: boolean) {
    const actual = await this.buscar(tipo, id);

    if (!activo && actual.estado) {
      // En incidencias, cada origen debe conservar al menos una categoría activa
      const where = tipo === 'incidencia' ? { estado: true, origen: actual.origen } : { estado: true };
      const activas = await this.delegado(tipo).count({ where });
      if (activas <= 1) {
        throw new ConflictException(
          tipo === 'incidencia'
            ? `No se puede desactivar la última categoría activa de origen ${actual.origen}`
            : 'No se puede desactivar la última categoría activa del catálogo',
        );
      }
    }

    return this.delegado(tipo).update({ where: { [this.config(tipo).id]: id }, data: { estado: activo } });
  }

  // ============================================================= Auxiliares
  private config(tipo: TipoCatalogo) {
    if (!TIPOS_CATALOGO.includes(tipo)) {
      throw new BadRequestException(`Tipo de catálogo inválido. Use: ${TIPOS_CATALOGO.join(', ')}`);
    }
    return CATALOGOS[tipo];
  }

  /** Los tres catálogos comparten forma; se accede al modelo de Prisma según el tipo */
  private delegado(tipo: TipoCatalogo): any {
    return (this.prisma as any)[this.config(tipo).modelo];
  }

  private async buscar(tipo: TipoCatalogo, id: number) {
    const cfg = this.config(tipo);
    const actual = await this.delegado(tipo).findUnique({
      where: { [cfg.id]: id },
      include: { _count: { select: { [cfg.relacion]: true } } },
    });
    if (!actual) throw new NotFoundException('La categoría no existe');
    return actual;
  }

  /** Solo los campos enviados y permitidos para el tipo; un campo ajeno al tipo es un error */
  private datosPermitidos(tipo: TipoCatalogo, dto: CategoriaDto): Partial<CategoriaDto> {
    const permitidos = this.config(tipo).campos;
    const datos: Partial<CategoriaDto> = {};

    for (const [campo, valor] of Object.entries(dto) as [keyof CategoriaDto, any][]) {
      if (valor === undefined) continue;
      if (!permitidos.includes(campo)) {
        throw new BadRequestException(`El campo "${campo}" no aplica a las categorías de ${tipo}`);
      }
      datos[campo] = typeof valor === 'string' ? (valor.trim() as any) : valor;
    }
    return datos;
  }

  private async guardar<T>(operacion: () => Promise<T>): Promise<T> {
    try {
      return await operacion();
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException('Ya existe una categoría con ese nombre');
      throw e;
    }
  }
}