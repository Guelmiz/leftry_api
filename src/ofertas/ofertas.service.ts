import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { cajaDelimitadora, distanciaKm } from '../common/utils/geo';
import { CatalogoQueryDto } from './dto/catalogo-query.dto';

const RADIO_POR_DEFECTO_KM = 5;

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

type PublicacionTarjeta = Prisma.PublicacionGetPayload<{ include: typeof INCLUDE_TARJETA }>;
type Calificacion = { promedio: number | null; total: number };

@Injectable()
export class OfertasService {
  constructor(private readonly prisma: PrismaService) {}

  /** HU-013: catálogo de ofertas vigentes con filtros por distancia, categoría y calificación */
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
      orderBy: { fin_retiro: 'asc' }, // sin ubicación: primero las que vencen antes
    });

    // Distancia exacta (Haversine): descarta las esquinas del cuadrado y ordena por cercanía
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

  /** Promedio y total de reseñas PUBLICADAS por establecimiento (las ocultas no cuentan, HU-025) */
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