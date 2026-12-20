import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { ReportarIncidenciaDto } from './dto/reportar-incidencia.dto';

const PLAZO_HORAS_REPORTE = 48;
const ESTADOS_INCIDENCIA_ACTIVA = ['ABIERTA', 'EN_REVISION'] as const;
const ESTADOS_COMERCIO_CONSULTA = ['ACTIVO', 'SUSPENDIDO']; // un comercio suspendido aún puede reportar

/** Estados del pedido sobre los que cada lado puede reportar */
const ESTADOS_REPORTABLES: Record<'CONSUMIDOR' | 'COMERCIO', string[]> = {
  CONSUMIDOR: ['ENTREGADA', 'EN_INCIDENCIA', 'NO_RETIRADA'],
  COMERCIO: ['ENTREGADA', 'EN_INCIDENCIA'],
};

const origenDe = (rol: string): 'CONSUMIDOR' | 'COMERCIO' => (rol === 'CONSUMIDOR' ? 'CONSUMIDOR' : 'COMERCIO');

/** HU-020: reporte de incidencias sobre pedidos (del comercio o del consumidor) */
@Injectable()
export class IncidenciasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
  ) {}

  /** Categorías activas que corresponden al lado de quien consulta */
  categorias(usuario: JwtPayload) {
    return this.prisma.categoriaIncidencia.findMany({
      where: { origen: origenDe(usuario.rol), estado: true },
      orderBy: { nombre_categoria: 'asc' },
      select: { id_categoria_incidencia: true, nombre_categoria: true, prioridad: true },
    });
  }

  async reportar(usuario: JwtPayload, dto: ReportarIncidenciaDto) {
    const origen = origenDe(usuario.rol);

    // 1. El pedido existe y quien reporta tiene relación con él
    const pedido = await this.prisma.pedido.findUnique({
      where: { id_pedido: dto.id_pedido },
      select: {
        id_pedido: true,
        id_usuario: true,
        estado: true,
        ticket: { select: { fecha_canje: true } },
        publicacion: { select: { fin_retiro: true, producto: { select: { id_establecimiento: true } } } },
      },
    });
    if (!pedido) throw new NotFoundException('El pedido no existe');

    if (origen === 'CONSUMIDOR') {
      // Un pedido ajeno se trata como inexistente: no se revela su existencia
      if (pedido.id_usuario !== usuario.sub) throw new NotFoundException('El pedido no existe');
    } else {
      await this.acceso.verificarGestion(
        pedido.publicacion.producto.id_establecimiento,
        usuario.sub,
        ESTADOS_COMERCIO_CONSULTA as any,
      );
    }

    // 2. Estado reportable y dentro del plazo
    if (!ESTADOS_REPORTABLES[origen].includes(pedido.estado)) {
      throw new ConflictException(
        origen === 'CONSUMIDOR'
          ? 'Solo se pueden reportar incidencias de pedidos entregados o no retirados'
          : 'Solo se pueden reportar incidencias de pedidos entregados',
      );
    }
    const referencia = pedido.estado === 'NO_RETIRADA' ? pedido.publicacion.fin_retiro : pedido.ticket?.fecha_canje;
    if (!referencia || Date.now() - referencia.getTime() > PLAZO_HORAS_REPORTE * 3_600_000) {
      throw new ConflictException(
        `El plazo de ${PLAZO_HORAS_REPORTE} horas para reportar una incidencia de este pedido ya venció`,
      );
    }

    // 3. Categoría activa y del mismo origen que quien reporta
    const categoria = await this.prisma.categoriaIncidencia.findUnique({
      where: { id_categoria_incidencia: dto.id_categoria_incidencia },
      select: { nombre_categoria: true, origen: true, prioridad: true, estado: true },
    });
    if (!categoria || !categoria.estado || categoria.origen !== origen) {
      throw new BadRequestException('La categoría no es válida para este tipo de reporte');
    }

    // 4. Una sola incidencia activa por pedido
    const activa = await this.prisma.incidencia.findFirst({
      where: { id_pedido: pedido.id_pedido, estado: { in: [...ESTADOS_INCIDENCIA_ACTIVA] } },
      select: { id_incidencia: true },
    });
    if (activa) {
      throw new ConflictException('Este pedido ya tiene una incidencia en revisión');
    }

    // 5. Registro atómico: incidencia + (si aplica) ENTREGADA → EN_INCIDENCIA con historial
    const incidencia = await this.prisma.$transaction(async (tx) => {
      const creada = await tx.incidencia.create({
        data: {
          id_pedido: pedido.id_pedido,
          id_categoria_incidencia: dto.id_categoria_incidencia,
          id_reportado_por: usuario.sub,
          descripcion: dto.descripcion.trim(),
          evidencia_url: dto.evidencia_url ?? null,
        },
        select: { id_incidencia: true, estado: true, fecha_creacion: true },
      });

      if (pedido.estado === 'ENTREGADA') {
        // Única excepción de inmutabilidad que permite el trigger (D4)
        const { count } = await tx.pedido.updateMany({
          where: { id_pedido: pedido.id_pedido, estado: 'ENTREGADA' },
          data: { estado: 'EN_INCIDENCIA' },
        });
        if (count > 0) {
          await tx.historialPedido.create({
            data: {
              id_pedido: pedido.id_pedido,
              id_usuario: usuario.sub,
              estado_anterior: 'ENTREGADA',
              estado_nuevo: 'EN_INCIDENCIA',
              observacion: `Incidencia reportada: ${categoria.nombre_categoria}`,
            },
          });
        }
      }

      return creada;
    });

    return {
      ...incidencia,
      id_pedido: pedido.id_pedido,
      categoria: categoria.nombre_categoria,
      prioridad: categoria.prioridad,
      mensaje: 'Incidencia registrada. El equipo de Leftry la revisará y le notificará la resolución.',
    };
  }

  /** Incidencias reportadas por el usuario, con su estado y resultado */
  listarMias(idUsuario: string) {
    return this.prisma.incidencia.findMany({
      where: { id_reportado_por: idUsuario },
      orderBy: { fecha_creacion: 'desc' },
      select: {
        id_incidencia: true,
        id_pedido: true,
        estado: true,
        resultado: true,
        descripcion: true,
        evidencia_url: true,
        fecha_creacion: true,
        fecha_resolucion: true,
        categoria: { select: { nombre_categoria: true, prioridad: true } },
        pedido: { select: { publicacion: { select: { producto: { select: { titulo: true } } } } } },
      },
    });
  }
}