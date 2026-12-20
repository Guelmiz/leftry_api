import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';
import { abreviarNombre } from '../ofertas/ofertas.service';
import { GuardarResenaDto, ListarResenasQueryDto } from './dto/resenas.dto';

/** Pedidos que cuentan como "retirado" para poder reseñar */
const ESTADOS_PEDIDO_RETIRADO = ['ENTREGADA', 'EN_INCIDENCIA'] as const;
const ESTADOS_COMERCIO_RESPUESTA = ['ACTIVO', 'SUSPENDIDO'];
const POR_PAGINA_DEFECTO = 10;

const SELECT_RESENA = {
  id_resena: true,
  calificacion: true,
  comentario: true,
  estado: true,
  fecha_creacion: true,
  fecha_edicion: true,
  respuesta: true,
  fecha_respuesta: true,
  motivo_moderacion: true,
  fotos: { orderBy: { orden: 'asc' as const }, select: { url: true, orden: true } },
} as const;

/** Reseña propia, tal como la ve su autor (incluye el estado de moderación) */
function aResenaPropia(r: {
  id_resena: string;
  calificacion: number;
  comentario: string | null;
  estado: string;
  fecha_creacion: Date;
  fecha_edicion: Date | null;
  respuesta: string | null;
  fecha_respuesta: Date | null;
  motivo_moderacion: string | null;
  fotos: { url: string }[];
}) {
  return {
    id_resena: r.id_resena,
    calificacion: r.calificacion,
    comentario: r.comentario,
    estado: r.estado,
    motivo_moderacion: r.motivo_moderacion,
    fecha_creacion: r.fecha_creacion,
    fecha_edicion: r.fecha_edicion,
    respuesta: r.respuesta,
    fecha_respuesta: r.fecha_respuesta,
    fotos: r.fotos.map((f) => f.url),
  };
}

/** HU-024: reseñas de establecimientos (una editable por consumidor y local) */
@Injectable()
export class ResenasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
  ) {}

  // ============================================================= Consumidor
  async guardarMia(idEstablecimiento: string, idUsuario: string, dto: GuardarResenaDto) {
    const est = await this.prisma.establecimiento.findUnique({
      where: { id_establecimiento: idEstablecimiento },
      select: { id_establecimiento: true },
    });
    if (!est) throw new NotFoundException('El establecimiento no existe');

    // Solo reseña quien retiró al menos un pedido en este local
    const retirados = await this.prisma.pedido.count({
      where: {
        id_usuario: idUsuario,
        estado: { in: [...ESTADOS_PEDIDO_RETIRADO] },
        publicacion: { producto: { id_establecimiento: idEstablecimiento } },
      },
    });
    if (retirados === 0) {
      throw new ForbiddenException('Solo puede reseñar un local donde haya retirado al menos un pedido');
    }

    const existente = await this.prisma.resena.findUnique({
      where: { id_usuario_id_establecimiento: { id_usuario: idUsuario, id_establecimiento: idEstablecimiento } },
      select: { id_resena: true, estado: true },
    });
    if (existente?.estado === 'OCULTA') {
      throw new ConflictException('Su reseña fue ocultada por moderación y no puede editarse');
    }

    const comentario = dto.comentario?.trim() || null;
    const fotos = { create: (dto.fotos ?? []).map((url, i) => ({ url, orden: i + 1 })) };

    const guardada = await this.prisma.$transaction(async (tx) => {
      if (!existente) {
        return tx.resena.create({
          data: {
            id_usuario: idUsuario,
            id_establecimiento: idEstablecimiento,
            calificacion: dto.calificacion,
            comentario,
            fotos,
          },
          select: SELECT_RESENA,
        });
      }

      // PUT reemplaza la reseña completa; la respuesta del local se conserva
      await tx.fotoResena.deleteMany({ where: { id_resena: existente.id_resena } });
      return tx.resena.update({
        where: { id_resena: existente.id_resena },
        data: { calificacion: dto.calificacion, comentario, fecha_edicion: new Date(), fotos },
        select: SELECT_RESENA,
      });
    });

    return { ...aResenaPropia(guardada), nueva: !existente };
  }

  async obtenerMia(idEstablecimiento: string, idUsuario: string) {
    const r = await this.prisma.resena.findUnique({
      where: { id_usuario_id_establecimiento: { id_usuario: idUsuario, id_establecimiento: idEstablecimiento } },
      select: SELECT_RESENA,
    });
    if (!r) throw new NotFoundException('Aún no ha reseñado este establecimiento');
    return aResenaPropia(r);
  }

  async eliminarMia(idEstablecimiento: string, idUsuario: string) {
    // Las fotos y los reportes se eliminan en cascada
    const { count } = await this.prisma.resena.deleteMany({
      where: { id_usuario: idUsuario, id_establecimiento: idEstablecimiento },
    });
    if (count === 0) throw new NotFoundException('Aún no ha reseñado este establecimiento');
    return { eliminada: true };
  }

  // ============================================================= Público
  async listarPublicas(idEstablecimiento: string, q: ListarResenasQueryDto) {
    const pagina = q.pagina ?? 1;
    const porPagina = q.por_pagina ?? POR_PAGINA_DEFECTO;
    const where = { id_establecimiento: idEstablecimiento, estado: 'PUBLICADA' as const };

    const [resenas, resumen, porEstrellas] = await Promise.all([
      this.prisma.resena.findMany({
        where,
        orderBy: { fecha_creacion: 'desc' },
        skip: (pagina - 1) * porPagina,
        take: porPagina,
        select: {
          id_resena: true,
          calificacion: true,
          comentario: true,
          fecha_creacion: true,
          fecha_edicion: true,
          respuesta: true,
          fecha_respuesta: true,
          fotos: { orderBy: { orden: 'asc' }, select: { url: true } },
          autor: { select: { persona: { select: { nombre_completo: true } } } },
        },
      }),
      this.prisma.resena.aggregate({ where, _avg: { calificacion: true }, _count: { _all: true } }),
      this.prisma.resena.groupBy({ by: ['calificacion'], where, _count: { _all: true } }),
    ]);

    const distribucion: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const g of porEstrellas) distribucion[g.calificacion] = g._count._all;

    const promedio = resumen._avg.calificacion;

    return {
      resumen: {
        promedio: promedio == null ? null : Math.round(promedio * 10) / 10,
        total: resumen._count._all,
        distribucion,
      },
      pagina,
      por_pagina: porPagina,
      datos: resenas.map((r) => ({
        id_resena: r.id_resena,
        calificacion: r.calificacion,
        comentario: r.comentario,
        autor: abreviarNombre(r.autor.persona.nombre_completo),
        fecha_creacion: r.fecha_creacion,
        editada: r.fecha_edicion !== null,
        fotos: r.fotos.map((f) => f.url),
        respuesta: r.respuesta,
        fecha_respuesta: r.fecha_respuesta,
      })),
    };
  }

  // ============================================================= Comercio
  async responder(idResena: string, idUsuario: string, respuesta: string) {
    const r = await this.prisma.resena.findUnique({
      where: { id_resena: idResena },
      select: {
        id_resena: true,
        id_usuario: true,
        id_establecimiento: true,
        estado: true,
        respuesta: true,
        establecimiento: { select: { nombre_establecimiento: true } },
      },
    });
    if (!r) throw new NotFoundException('La reseña no existe');

    await this.acceso.verificarGestion(r.id_establecimiento, idUsuario, ESTADOS_COMERCIO_RESPUESTA as any);

    if (r.estado !== 'PUBLICADA') {
      throw new ConflictException('No se puede responder una reseña ocultada por moderación');
    }

    const texto = respuesta.trim();
    const fecha = new Date();
    const primeraRespuesta = r.respuesta === null;

    await this.prisma.$transaction(async (tx) => {
      await tx.resena.update({
        where: { id_resena: idResena },
        data: { respuesta: texto, fecha_respuesta: fecha },
      });
      if (primeraRespuesta) {
        await tx.notificacion.create({
          data: {
            id_usuario: r.id_usuario,
            tipo: 'RESENA_RESPONDIDA',
            titulo: 'Respondieron tu reseña',
            mensaje: `${r.establecimiento.nombre_establecimiento} respondió a tu reseña.`,
          },
        });
      }
    });

    return { id_resena: idResena, respuesta: texto, fecha_respuesta: fecha };
  }
}