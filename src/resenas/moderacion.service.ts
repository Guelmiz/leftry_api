import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ListarResenasQueryDto, ModerarResenaDto, ReportarResenaDto } from './dto/resenas.dto';

const POR_PAGINA_DEFECTO = 20;

/** HU-025: reportes de reseñas y moderación del administrador */
@Injectable()
export class ModeracionService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================= Reportar
  async reportar(idResena: string, idUsuario: string, dto: ReportarResenaDto) {
    const r = await this.prisma.resena.findUnique({
      where: { id_resena: idResena },
      select: { id_usuario: true, estado: true },
    });
    if (!r) throw new NotFoundException('La reseña no existe');
    if (r.id_usuario === idUsuario) throw new BadRequestException('No puede reportar su propia reseña');
    if (r.estado !== 'PUBLICADA') throw new ConflictException('La reseña ya no está publicada');

    try {
      return await this.prisma.reporteResena.create({
        data: {
          id_resena: idResena,
          id_usuario: idUsuario,
          motivo: dto.motivo,
          descripcion: dto.descripcion?.trim() || null,
        },
        select: { id_reporte: true, estado: true, fecha_creacion: true },
      });
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException('Ya reportó esta reseña');
      throw e;
    }
  }

  // ============================================================= Bandeja del administrador
  async listarReportadas(q: ListarResenasQueryDto) {
    const pagina = q.pagina ?? 1;
    const porPagina = q.por_pagina ?? POR_PAGINA_DEFECTO;
    const where = { reportes: { some: { estado: 'PENDIENTE' as const } } };

    const [resenas, total] = await Promise.all([
      this.prisma.resena.findMany({
        where,
        orderBy: [{ reportes: { _count: 'desc' } }, { fecha_creacion: 'asc' }],
        skip: (pagina - 1) * porPagina,
        take: porPagina,
        select: {
          id_resena: true,
          calificacion: true,
          comentario: true,
          estado: true,
          fecha_creacion: true,
          autor: { select: { persona: { select: { nombre_completo: true } } } },
          establecimiento: { select: { nombre_establecimiento: true } },
          fotos: { orderBy: { orden: 'asc' }, select: { url: true } },
          reportes: {
            where: { estado: 'PENDIENTE' },
            orderBy: { fecha_creacion: 'asc' },
            select: {
              motivo: true,
              descripcion: true,
              fecha_creacion: true,
              reportante: { select: { persona: { select: { nombre_completo: true } } } },
            },
          },
        },
      }),
      this.prisma.resena.count({ where }),
    ]);

    return {
      total,
      pagina,
      por_pagina: porPagina,
      datos: resenas.map((r) => ({
        id_resena: r.id_resena,
        calificacion: r.calificacion,
        comentario: r.comentario,
        estado: r.estado,
        fecha_creacion: r.fecha_creacion,
        autor: r.autor.persona.nombre_completo, // el administrador ve el nombre completo
        establecimiento: r.establecimiento.nombre_establecimiento,
        fotos: r.fotos.map((f) => f.url),
        reportes_pendientes: r.reportes.length,
        motivos: [...new Set(r.reportes.map((rep) => rep.motivo))],
        reportes: r.reportes.map((rep) => ({
          motivo: rep.motivo,
          descripcion: rep.descripcion,
          fecha: rep.fecha_creacion,
          reportante: rep.reportante.persona.nombre_completo,
        })),
      })),
    };
  }

  // ============================================================= Moderar
  async moderar(idResena: string, idAdmin: string, dto: ModerarResenaDto) {
    if (dto.decision === 'OCULTAR' && !dto.motivo?.trim()) {
      throw new BadRequestException('Indique el motivo para ocultar la reseña');
    }

    const r = await this.prisma.resena.findUnique({
      where: { id_resena: idResena },
      select: {
        id_usuario: true,
        estado: true,
        establecimiento: { select: { nombre_establecimiento: true } },
      },
    });
    if (!r) throw new NotFoundException('La reseña no existe');

    const ahora = new Date();
    const local = r.establecimiento.nombre_establecimiento;

    const reportesAtendidos = await this.prisma.$transaction(async (tx) => {
      if (dto.decision === 'OCULTAR') {
        const motivo = dto.motivo!.trim();
        const { count } = await tx.resena.updateMany({
          where: { id_resena: idResena, estado: 'PUBLICADA' },
          data: { estado: 'OCULTA', motivo_moderacion: motivo, id_moderador: idAdmin, fecha_moderacion: ahora },
        });
        if (count === 0) throw new ConflictException('La reseña ya no está publicada');
        await tx.notificacion.create({
          data: {
            id_usuario: r.id_usuario,
            tipo: 'RESENA_MODERADA',
            titulo: 'Tu reseña fue ocultada',
            mensaje: `Tu reseña de ${local} fue ocultada por moderación. Motivo: ${motivo}`,
          },
        });
      } else if (dto.decision === 'MANTENER') {
        const { count } = await tx.resena.updateMany({
          where: { id_resena: idResena, estado: 'PUBLICADA' },
          data: { id_moderador: idAdmin, fecha_moderacion: ahora },
        });
        if (count === 0) throw new ConflictException('Solo se puede mantener una reseña publicada');
      } else {
        const { count } = await tx.resena.updateMany({
          where: { id_resena: idResena, estado: 'OCULTA' },
          data: { estado: 'PUBLICADA', motivo_moderacion: null, id_moderador: idAdmin, fecha_moderacion: ahora },
        });
        if (count === 0) throw new ConflictException('La reseña no está oculta');
        await tx.notificacion.create({
          data: {
            id_usuario: r.id_usuario,
            tipo: 'RESENA_MODERADA',
            titulo: 'Tu reseña fue restaurada',
            mensaje: `Tu reseña de ${local} volvió a publicarse tras la revisión de la administración.`,
          },
        });
      }

      // En los tres casos, los reportes pendientes quedan atendidos
      const { count } = await tx.reporteResena.updateMany({
        where: { id_resena: idResena, estado: 'PENDIENTE' },
        data: { estado: 'ATENDIDO' },
      });
      return count;
    });

    return {
      id_resena: idResena,
      decision: dto.decision,
      estado: dto.decision === 'OCULTAR' ? 'OCULTA' : 'PUBLICADA',
      reportes_atendidos: reportesAtendidos,
    };
  }
}