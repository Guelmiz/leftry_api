import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { cajaDelimitadora, distanciaKm } from '../common/utils/geo';
import { horaDeColumna } from '../common/utils/fechas';
import { CatalogoQueryDto } from './dto/catalogo-query.dto';

const RADIO_POR_DEFECTO_KM = 5;
const HORAS_CANCELACION_SIN_PENALIZACION = 1;
const CANTIDAD_RESENAS_RECIENTES = 5;
/** Estados que se pueden abrir en la vista detallada (p. ej. desde un enlace compartido) */
const ESTADOS_VISIBLES_EN_DETALLE: string[] = ['ACTIVA', 'AGOTADA', 'PAUSADA'];
const POLITICA_CANCELACION =
  'Puede cancelar sin penalización hasta 1 hora antes del inicio de la ventana de retiro. ' +
  'Después de ese límite la cancelación se registra como tardía; al acumular 3 cancelaciones ' +
  'tardías o ausencias en 30 días, la cuenta se suspende por 7 días.';

/** Datos que necesita cada tarjeta del catálogo */
const INCLUDE_TARJETA = {
  producto: {
    select: {
      titulo: true,
      imagen_url: true,
      categoria: { select: { id_categoria_producto: true, nombre_categoria: true } },
      establecimiento: {
        select: {
          id_establecimiento: true,
          nombre_establecimiento: true,
          direccion: true,
          latitud: true,
          longitud: true,
        },
      },
    },
  },
} satisfies Prisma.PublicacionInclude;

/** Datos que necesita la vista detallada */
const INCLUDE_DETALLE = {
  producto: {
    include: {
      categoria: { select: { id_categoria_producto: true, nombre_categoria: true } },
      establecimiento: {
        include: {
          comercio: { select: { nombre_comercio: true, logo_url: true, estado: true } },
          municipio: { select: { nombre_municipio: true } },
          horarios: {
            where: { activo: true },
            orderBy: [{ dia_semana: 'asc' }, { hora_apertura: 'asc' }],
          },
        },
      },
    },
  },
} satisfies Prisma.PublicacionInclude;

type PublicacionTarjeta = Prisma.PublicacionGetPayload<{ include: typeof INCLUDE_TARJETA }>;
type Calificacion = { promedio: number | null; total: number };

/** "María José López" → "María L." (no se expone el nombre completo del autor) */
export function abreviarNombre(nombreCompleto: string): string {
  const partes = nombreCompleto.trim().split(/\s+/);
  if (partes.length === 1) return partes[0];
  return `${partes[0]} ${partes[partes.length - 1][0]}.`;
}

@Injectable()
export class OfertasService {
  constructor(private readonly prisma: PrismaService) {}

  // =========================================================== HU-013
  async listar(filtros: CatalogoQueryDto) {
    const { lat, lng } = filtros;
    const conUbicacion = lat !== undefined || lng !== undefined;
    if (conUbicacion && (lat === undefined || lng === undefined)) {
      throw new BadRequestException('Debe enviar latitud y longitud juntas');
    }

    const radio = filtros.radio_km ?? RADIO_POR_DEFECTO_KM;
    const caja = conUbicacion ? cajaDelimitadora(lat!, lng!, radio) : null;

    const publicaciones = await this.prisma.publicacion.findMany({
      where: {
        estado: 'ACTIVA',
        cantidad_disponible: { gt: 0 },
        fin_retiro: { gt: new Date() },
        producto: {
          estado: true,
          ...(filtros.categoria?.length ? { id_categoria_producto: { in: filtros.categoria } } : {}),
          establecimiento: {
            estado: 'ACTIVO',
            comercio: { estado: 'ACTIVO' },
            ...(caja
              ? {
                  latitud: { gte: caja.latMin, lte: caja.latMax },
                  longitud: { gte: caja.lngMin, lte: caja.lngMax },
                }
              : {}),
          },
        },
      },
      include: INCLUDE_TARJETA,
      orderBy: { fin_retiro: 'asc' },
    });

    let resultados = publicaciones.map((p) => ({
      p,
      distancia: conUbicacion
        ? distanciaKm(
            lat!,
            lng!,
            Number(p.producto.establecimiento.latitud),
            Number(p.producto.establecimiento.longitud),
          )
        : null,
    }));
    if (conUbicacion) {
      resultados = resultados
        .filter((r) => r.distancia! <= radio)
        .sort((a, b) => a.distancia! - b.distancia!);
    }

    const idsEstablecimiento = [...new Set(resultados.map((r) => r.p.producto.establecimiento.id_establecimiento))];
    const calificaciones = await this.calificacionesPorEstablecimiento(idsEstablecimiento);

    return resultados
      .map(({ p, distancia }) =>
        this.aTarjeta(
          p,
          distancia,
          calificaciones.get(p.producto.establecimiento.id_establecimiento) ?? { promedio: null, total: 0 },
        ),
      )
      .filter(
        (t) =>
          filtros.calificacion_min === undefined ||
          (t.calificacion.promedio !== null && t.calificacion.promedio >= filtros.calificacion_min),
      );
  }

  // =========================================================== HU-014
  async obtenerDetalle(idPublicacion: string) {
    const p = await this.prisma.publicacion.findUnique({
      where: { id_publicacion: idPublicacion },
      include: INCLUDE_DETALLE,
    });
    if (!p) {
      throw new NotFoundException('La oferta no existe o ya no está disponible');
    }

    const est = p.producto.establecimiento;
    const visible =
      ESTADOS_VISIBLES_EN_DETALLE.includes(p.estado) &&
      p.producto.estado &&
      est.estado === 'ACTIVO' &&
      est.comercio.estado === 'ACTIVO';
    if (!visible) {
      throw new NotFoundException('La oferta no existe o ya no está disponible');
    }

    const ahora = new Date();
    const calificaciones = await this.calificacionesPorEstablecimiento([est.id_establecimiento]);
    const resenas = await this.prisma.resena.findMany({
      where: { id_establecimiento: est.id_establecimiento, estado: 'PUBLICADA' },
      orderBy: { fecha_creacion: 'desc' },
      take: CANTIDAD_RESENAS_RECIENTES,
      select: {
        id_resena: true,
        calificacion: true,
        comentario: true,
        respuesta: true,
        fecha_respuesta: true,
        fecha_creacion: true,
        autor: { select: { persona: { select: { nombre_completo: true } } } },
        fotos: { select: { url: true }, orderBy: { orden: 'asc' } },
      },
    });

    const original = Number(p.precio_original);
    const oferta = Number(p.precio_oferta);

    return {
      id_publicacion: p.id_publicacion,
      estado: p.estado,
      // El frontend usa este campo para habilitar o deshabilitar "Reservar ahora"
      disponible_para_reservar: p.estado === 'ACTIVA' && p.cantidad_disponible > 0 && p.fin_retiro > ahora,
      producto: {
        titulo: p.producto.titulo,
        descripcion: p.producto.descripcion,
        ingredientes: p.producto.ingredientes,
        alergenos: p.producto.alergenos,
        imagen_url: p.producto.imagen_url,
        categoria: p.producto.categoria,
      },
      precio_original: original,
      precio_oferta: oferta,
      porcentaje_descuento: Math.round((1 - oferta / original) * 100),
      cantidad_disponible: p.cantidad_disponible,
      fecha_elaboracion: p.fecha_elaboracion,
      inicio_retiro: p.inicio_retiro,
      fin_retiro: p.fin_retiro,
      politica_cancelacion: {
        limite_sin_penalizacion: new Date(
          p.inicio_retiro.getTime() - HORAS_CANCELACION_SIN_PENALIZACION * 60 * 60 * 1000,
        ),
        descripcion: POLITICA_CANCELACION,
      },
      establecimiento: {
        id_establecimiento: est.id_establecimiento,
        nombre_establecimiento: est.nombre_establecimiento,
        descripcion: est.descripcion,
        direccion: est.direccion,
        telefono_contacto: est.telefono_contacto,
        latitud: Number(est.latitud),
        longitud: Number(est.longitud),
        municipio: est.municipio.nombre_municipio,
        comercio: { nombre_comercio: est.comercio.nombre_comercio, logo_url: est.comercio.logo_url },
        horarios: est.horarios.map((h) => ({
          dia_semana: h.dia_semana,
          hora_apertura: horaDeColumna(h.hora_apertura),
          hora_cierre: horaDeColumna(h.hora_cierre),
        })),
      },
      calificacion: calificaciones.get(est.id_establecimiento) ?? { promedio: null, total: 0 },
      resenas_recientes: resenas.map((r) => ({
        id_resena: r.id_resena,
        calificacion: r.calificacion,
        comentario: r.comentario,
        respuesta: r.respuesta,
        fecha_respuesta: r.fecha_respuesta,
        fecha_creacion: r.fecha_creacion,
        autor: abreviarNombre(r.autor.persona.nombre_completo),
        fotos: r.fotos.map((f) => f.url),
      })),
    };
  }

  // =========================================================== Auxiliares
  private async calificacionesPorEstablecimiento(ids: string[]) {
    const mapa = new Map<string, Calificacion>();
    if (ids.length === 0) return mapa;

    const grupos = await this.prisma.resena.groupBy({
      by: ['id_establecimiento'],
      where: { id_establecimiento: { in: ids }, estado: 'PUBLICADA' },
      _avg: { calificacion: true },
      _count: { _all: true },
    });

    for (const g of grupos) {
      const promedio = g._avg.calificacion;
      mapa.set(g.id_establecimiento, {
        promedio: promedio === null ? null : Math.round(promedio * 10) / 10,
        total: g._count._all,
      });
    }
    return mapa;
  }

  private aTarjeta(p: PublicacionTarjeta, distancia: number | null, calificacion: Calificacion) {
    const original = Number(p.precio_original);
    const oferta = Number(p.precio_oferta);
    const est = p.producto.establecimiento;

    return {
      id_publicacion: p.id_publicacion,
      titulo: p.producto.titulo,
      imagen_url: p.producto.imagen_url,
      categoria: p.producto.categoria,
      precio_original: original,
      precio_oferta: oferta,
      porcentaje_descuento: Math.round((1 - oferta / original) * 100),
      cantidad_disponible: p.cantidad_disponible,
      inicio_retiro: p.inicio_retiro,
      fin_retiro: p.fin_retiro,
      establecimiento: {
        id_establecimiento: est.id_establecimiento,
        nombre_establecimiento: est.nombre_establecimiento,
        direccion: est.direccion,
        latitud: Number(est.latitud),
        longitud: Number(est.longitud),
      },
      distancia_km: distancia === null ? null : Math.round(distancia * 10) / 10,
      calificacion,
    };
  }
}