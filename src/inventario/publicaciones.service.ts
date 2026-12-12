import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { CrearPublicacionDto } from './dto/crear-publicacion.dto';
import { horaDeColumna, partesLocales } from '../common/utils/fechas';
import { ActualizarPublicacionDto } from './dto/actualizar-publicacion.dto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EVENTOS } from '../tiempo-real/evento';
import { ListarPublicacionesQueryDto } from './dto/listar-publicaciones-query.dto';
const NOMBRES_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// ---------------------------------------------------------------- Historial del comercio (HU-009)
const ESTADOS_COMERCIO_CONSULTA = ['ACTIVO', 'SUSPENDIDO']; // un comercio suspendido aún consulta su historial
const POR_PAGINA_DEFECTO = 20;
const ESTADOS_PEDIDO_ENTREGADO = ['ENTREGADA', 'EN_INCIDENCIA'];
const ESTADOS_PEDIDO_CANCELADO = ['CANCELADA_USUARIO', 'CANCELADA_COMERCIO'];

interface FilaPedidosAgrupados {
  id_publicacion: string;
  estado: string;
  _sum: { cantidad: number | null; total: unknown };
}

/** Rango de días calendario de Managua → filtro UTC sobre inicio_retiro */
function filtroRangoRetiro(desde?: string, hasta?: string) {
  if (!desde && !hasta) return undefined;
  const UN_DIA = 24 * 3_600_000;
  const gte = desde ? new Date(`${desde}T00:00:00.000-06:00`) : undefined;
  const lt = hasta ? new Date(new Date(`${hasta}T00:00:00.000-06:00`).getTime() + UN_DIA) : undefined;
  if (gte && lt && gte >= lt) {
    throw new BadRequestException('La fecha "desde" no puede ser posterior a "hasta"');
  }
  return { ...(gte ? { gte } : {}), ...(lt ? { lt } : {}) };
}

/** Métricas de resultado de una publicación a partir de sus pedidos agrupados por estado */
function calcularMetricas(cantidadInicial: number, filas: FilaPedidosAgrupados[]) {
  let reservadas = 0;
  let entregadas = 0;
  let pendientes = 0;
  let canceladas = 0;
  let noRetiradas = 0;
  let ingresos = 0;

  for (const f of filas) {
    const unidades = f._sum.cantidad ?? 0;
    if (ESTADOS_PEDIDO_CANCELADO.includes(f.estado)) {
      canceladas += unidades;
      continue;
    }
    reservadas += unidades;
    if (ESTADOS_PEDIDO_ENTREGADO.includes(f.estado)) {
      entregadas += unidades;
      ingresos += Number(f._sum.total ?? 0);
    }
    if (f.estado === 'PENDIENTE_RETIRO') pendientes += unidades;
    if (f.estado === 'NO_RETIRADA') noRetiradas += unidades;
  }

  return {
    unidades_reservadas: reservadas,
    unidades_entregadas: entregadas,
    unidades_pendientes: pendientes,
    unidades_canceladas: canceladas,
    unidades_no_retiradas: noRetiradas,
    ingresos: Math.round(ingresos * 100) / 100,
    porcentaje_rescatado: cantidadInicial > 0 ? Math.round((entregadas / cantidadInicial) * 1000) / 10 : 0,
  };
}

/** Campos comunes del listado y del detalle */
const SELECT_PUBLICACION_COMERCIO = {
  id_publicacion: true,
  estado: true,
  precio_original: true,
  precio_oferta: true,
  cantidad_inicial: true,
  cantidad_disponible: true,
  fecha_elaboracion: true,
  inicio_retiro: true,
  fin_retiro: true,
  fecha_creacion: true,
  producto: {
    select: {
      id_establecimiento: true,
      titulo: true,
      imagen_url: true,
      categoria: { select: { nombre_categoria: true } },
    },
  },
} as const;

@Injectable()
export class PublicacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
    private readonly eventos: EventEmitter2,
  ) {}

  /** HU-007: registro de publicación de excedentes */
  async crear(idUsuario: string, dto: CrearPublicacionDto) {
    // 1. Producto existente y activo
    const producto = await this.prisma.producto.findUnique({
      where: { id_producto: dto.id_producto },
      select: { id_establecimiento: true, estado: true },
    });
    if (!producto || !producto.estado) {
      throw new NotFoundException('El producto no existe o está desactivado');
    }

    // 2. Usuario autorizado y comercio ACTIVO (solo comercios aprobados publican)
    await this.acceso.verificarGestion(producto.id_establecimiento, idUsuario);

    // 3. Precios
    if (dto.precio_oferta >= dto.precio_original) {
      throw new BadRequestException('El precio de oferta debe ser estrictamente menor al precio original');
    }

    // 4. Fechas
    const ahora = new Date();
    if (dto.fecha_elaboracion > ahora) {
      throw new BadRequestException('La hora de preparación no puede ser posterior a la publicación');
    }
    if (dto.fin_retiro <= dto.inicio_retiro) {
      throw new BadRequestException('La hora de fin de recolección debe ser posterior a la de inicio');
    }
    if (dto.fin_retiro <= ahora) {
      throw new BadRequestException('La ventana de retiro ya terminó');
    }

    // 5. El fin de la ventana no puede superar el cierre del local ese día (hora de Managua)
    await this.validarCierreDelLocal(producto.id_establecimiento, dto.fin_retiro);

    // 6. Creación: publicación + primer registro del historial
    const publicacion = await this.prisma.$transaction(async (tx) => {
      const creada = await tx.publicacion.create({
        data: {
          id_producto: dto.id_producto,
          precio_original: dto.precio_original,
          precio_oferta: dto.precio_oferta,
          cantidad_inicial: dto.cantidad,
          cantidad_disponible: dto.cantidad,
          fecha_elaboracion: dto.fecha_elaboracion,
          inicio_retiro: dto.inicio_retiro,
          fin_retiro: dto.fin_retiro,
          estado: 'ACTIVA',
        },
      });

      await tx.historialPublicacion.create({
        data: {
          id_publicacion: creada.id_publicacion,
          id_usuario: idUsuario,
          estado_anterior: null,
          estado_nuevo: 'ACTIVA',
          observacion: 'Publicación creada',
        },
      });

      return creada;
    });

    return {
      ...publicacion,
      porcentaje_descuento: Math.round((1 - dto.precio_oferta / dto.precio_original) * 100),
    };
  }
  /** HU-008: edición de stock, precios y ventana de una publicación activa */
  async actualizar(idPublicacion: string, idUsuario: string, dto: ActualizarPublicacionDto) {
    if (Object.values(dto).every((valor) => valor === undefined)) {
      throw new BadRequestException('Debe indicar al menos un campo para actualizar');
    }

    const pub = await this.prisma.publicacion.findUnique({
      where: { id_publicacion: idPublicacion },
      include: { producto: { select: { id_establecimiento: true } } },
    });
    if (!pub) {
      throw new NotFoundException('La publicación no existe');
    }

    const idEstablecimiento = pub.producto.id_establecimiento;
    await this.acceso.verificarGestion(idEstablecimiento, idUsuario);

    if (pub.estado !== 'ACTIVA') {
      throw new BadRequestException(`Solo se pueden editar publicaciones activas (estado actual: ${pub.estado})`);
    }

    const reservadas = pub.cantidad_inicial - pub.cantidad_disponible;

    // ---------- Precios: se valida contra los valores que quedarán vigentes
    const precioOriginal = dto.precio_original ?? Number(pub.precio_original);
    const precioOferta = dto.precio_oferta ?? Number(pub.precio_oferta);
    if (precioOferta >= precioOriginal) {
      throw new BadRequestException('El precio de oferta debe ser estrictamente menor al precio original');
    }

    // ---------- Ventana de retiro: solo editable sin reservas
    const cambiaVentana = dto.inicio_retiro !== undefined || dto.fin_retiro !== undefined;
    const inicio = dto.inicio_retiro ?? pub.inicio_retiro;
    const fin = dto.fin_retiro ?? pub.fin_retiro;
    if (cambiaVentana) {
      if (reservadas > 0) {
        throw new BadRequestException('No se puede modificar la ventana de retiro porque ya hay reservas');
      }
      if (fin <= inicio) {
        throw new BadRequestException('La hora de fin de recolección debe ser posterior a la de inicio');
      }
      if (fin <= new Date()) {
        throw new BadRequestException('La ventana de retiro ya terminó');
      }
      await this.validarCierreDelLocal(idEstablecimiento, fin);
    }

    // ---------- Stock: nunca por debajo de lo ya reservado
    if (dto.cantidad_total !== undefined && dto.cantidad_total < reservadas) {
      throw new BadRequestException(
        `El stock total no puede ser menor a las ${reservadas} unidades ya reservadas`,
      );
    }
    const delta = dto.cantidad_total !== undefined ? dto.cantidad_total - pub.cantidad_inicial : 0;

    const resultado = await this.prisma.$transaction(async (tx) => {      // Actualización condicional: solo se aplica si nadie cambió la publicación mientras tanto.
      // "cantidad_disponible >= -delta" garantiza que una reducción no deje el disponible en negativo,
      // aunque haya entrado una reserva entre la lectura y esta instrucción.
      const { count } = await tx.publicacion.updateMany({
        where: {
          id_publicacion: idPublicacion,
          estado: 'ACTIVA',
          cantidad_inicial: pub.cantidad_inicial,
          cantidad_disponible: { gte: -delta },
        },
        data: {
          cantidad_inicial: pub.cantidad_inicial + delta,
          cantidad_disponible: { increment: delta },
          precio_original: precioOriginal,
          precio_oferta: precioOferta,
          ...(cambiaVentana ? { inicio_retiro: inicio, fin_retiro: fin } : {}),
        },
      });

      if (count === 0) {
        throw new ConflictException(
          'La publicación cambió mientras la editaba (por ejemplo, entró una reserva). Intente de nuevo.',
        );
      }

      const actualizada = await tx.publicacion.findUniqueOrThrow({ where: { id_publicacion: idPublicacion } });

      if (actualizada.cantidad_disponible === 0) {
        await tx.historialPublicacion.create({
          data: {
            id_publicacion: idPublicacion,
            id_usuario: idUsuario,
            estado_anterior: 'ACTIVA',
            estado_nuevo: 'AGOTADA',
            observacion: 'Stock agotado al editar la publicación',
          },
        });
        return tx.publicacion.update({
          where: { id_publicacion: idPublicacion },
          data: { estado: 'AGOTADA' },
        });
      }

      return actualizada;
    });
    this.eventos.emit(EVENTOS.STOCK_CAMBIADO, { id_publicacion: idPublicacion });
    return resultado;
  }
  private async validarCierreDelLocal(idEstablecimiento: string, finRetiro: Date) {
    const { dia, hora } = partesLocales(finRetiro);

    const horarios = await this.prisma.horarioEstablecimiento.findMany({
      where: { id_establecimiento: idEstablecimiento, dia_semana: dia, activo: true },
    });

    if (horarios.length === 0) {
      throw new BadRequestException(`El establecimiento no atiende el día ${NOMBRES_DIA[dia]}`);
    }

    const dentroDeHorario = horarios.some(
      (h) => hora > horaDeColumna(h.hora_apertura) && hora <= horaDeColumna(h.hora_cierre),
    );
    if (!dentroDeHorario) {
      const cierres = horarios.map((h) => horaDeColumna(h.hora_cierre)).join(', ');
      throw new BadRequestException(
        `La hora de fin de recolección (${hora}) supera la hora de cierre del local (${cierres})`,
      );
    }
  }
    // ============================================================= HU-012
  /** Oculta la oferta del catálogo; las reservas ya hechas se mantienen */
  async pausar(idPublicacion: string, idUsuario: string, motivo?: string) {
    const pub = await this.obtenerGestionable(idPublicacion, idUsuario);
    if (pub.estado !== 'ACTIVA') {
      throw new ConflictException(`Solo se puede pausar una publicación activa (estado actual: ${pub.estado})`);
    }

    await this.cambiarEstado(
      pub.id_publicacion,
      idUsuario,
      'ACTIVA',
      'PAUSADA',
      motivo ? `Pausada: ${motivo}` : 'Pausada por el comercio',
    );

    return {
      id_publicacion: pub.id_publicacion,
      estado: 'PAUSADA',
      mensaje: 'La oferta dejó de mostrarse en el catálogo. Las reservas existentes se mantienen.',
    };
  }

  /** Vuelve a publicar la oferta (o la deja AGOTADA si ya no tiene stock) */
  async reanudar(idPublicacion: string, idUsuario: string) {
    const pub = await this.obtenerGestionable(idPublicacion, idUsuario);
    if (pub.estado !== 'PAUSADA') {
      throw new ConflictException(`Solo se puede reanudar una publicación pausada (estado actual: ${pub.estado})`);
    }
    if (pub.fin_retiro.getTime() <= Date.now()) {
      throw new ConflictException('La ventana de retiro ya terminó; la publicación no puede reanudarse');
    }

    const nuevoEstado = pub.cantidad_disponible > 0 ? 'ACTIVA' : 'AGOTADA';
    await this.cambiarEstado(
      pub.id_publicacion,
      idUsuario,
      'PAUSADA',
      nuevoEstado,
      nuevoEstado === 'ACTIVA' ? 'Reanudada por el comercio' : 'Reanudada sin stock disponible',
    );

    return {
      id_publicacion: pub.id_publicacion,
      estado: nuevoEstado,
      mensaje:
        nuevoEstado === 'ACTIVA'
          ? 'La oferta volvió a mostrarse en el catálogo.'
          : 'La oferta se reanudó, pero no tiene unidades disponibles.',
    };
  }

  /** Publicación existente cuyo establecimiento gestiona el usuario */
  private async obtenerGestionable(idPublicacion: string, idUsuario: string) {
    const pub = await this.prisma.publicacion.findUnique({
      where: { id_publicacion: idPublicacion },
      select: {
        id_publicacion: true,
        estado: true,
        cantidad_disponible: true,
        fin_retiro: true,
        producto: { select: { id_establecimiento: true } },
      },
    });
    if (!pub) throw new NotFoundException('La publicación no existe');

    await this.acceso.verificarGestion(pub.producto.id_establecimiento, idUsuario);
    return pub;
  }

  /** Transición atómica condicionada al estado esperado, con historial y aviso en vivo */
  private async cambiarEstado(
    idPublicacion: string,
    idUsuario: string,
    desde: 'ACTIVA' | 'PAUSADA',
    hacia: 'ACTIVA' | 'PAUSADA' | 'AGOTADA',
    observacion: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.publicacion.updateMany({
        where: { id_publicacion: idPublicacion, estado: desde },
        data: { estado: hacia },
      });
      if (count === 0) {
        throw new ConflictException('La publicación cambió de estado; actualice la vista');
      }

      await tx.historialPublicacion.create({
        data: {
          id_publicacion: idPublicacion,
          id_usuario: idUsuario,
          estado_anterior: desde,
          estado_nuevo: hacia,
          observacion,
        },
      });
    });

    this.eventos.emit(EVENTOS.STOCK_CAMBIADO, { id_publicacion: idPublicacion });
  }
    // ============================================================= HU-009
  /** Panel del comercio: todas sus publicaciones con filtros, paginación y métricas */
  async listarPorEstablecimiento(idEstablecimiento: string, idUsuario: string, q: ListarPublicacionesQueryDto) {
    await this.acceso.verificarGestion(idEstablecimiento, idUsuario, ESTADOS_COMERCIO_CONSULTA as any);

    const rango = filtroRangoRetiro(q.desde, q.hasta);
    const pagina = q.pagina ?? 1;
    const porPagina = q.por_pagina ?? POR_PAGINA_DEFECTO;

    const where = {
      producto: { id_establecimiento: idEstablecimiento },
      ...(q.estado ? { estado: q.estado as any } : {}),
      ...(rango ? { inicio_retiro: rango } : {}),
    };

    const [total, publicaciones] = await Promise.all([
      this.prisma.publicacion.count({ where }),
      this.prisma.publicacion.findMany({
        where,
        select: SELECT_PUBLICACION_COMERCIO,
        orderBy: { inicio_retiro: 'desc' },
        skip: (pagina - 1) * porPagina,
        take: porPagina,
      }),
    ]);

    if (publicaciones.length === 0) {
      return { total, pagina, por_pagina: porPagina, datos: [] };
    }

    const filas = await this.pedidosAgrupados(publicaciones.map((p) => p.id_publicacion));

    return {
      total,
      pagina,
      por_pagina: porPagina,
      datos: publicaciones.map((p) =>
        this.aResumenComercio(p, filas.filter((f) => f.id_publicacion === p.id_publicacion)),
      ),
    };
  }

  /** Detalle de una publicación para el comercio, con su historial de estados */
  async detalleParaComercio(idPublicacion: string, idUsuario: string) {
    const pub = await this.prisma.publicacion.findUnique({
      where: { id_publicacion: idPublicacion },
      select: {
        ...SELECT_PUBLICACION_COMERCIO,
        historial: {
          orderBy: { fecha: 'asc' },
          select: {
            estado_anterior: true,
            estado_nuevo: true,
            fecha: true,
            observacion: true,
            cambiado_por: { select: { persona: { select: { nombre_completo: true } } } },
          },
        },
      },
    });
    if (!pub) throw new NotFoundException('La publicación no existe');

    await this.acceso.verificarGestion(
      pub.producto.id_establecimiento,
      idUsuario,
      ESTADOS_COMERCIO_CONSULTA as any,
    );

    const filas = await this.pedidosAgrupados([pub.id_publicacion]);

    return {
      ...this.aResumenComercio(pub, filas),
      fecha_elaboracion: pub.fecha_elaboracion,
      historial: pub.historial.map((h) => ({
        estado_anterior: h.estado_anterior,
        estado_nuevo: h.estado_nuevo,
        fecha: h.fecha,
        observacion: h.observacion,
        autor: h.cambiado_por.persona.nombre_completo,
      })),
    };
  }

  /** Una sola consulta agregada para las métricas de varias publicaciones */
  private async pedidosAgrupados(ids: string[]): Promise<FilaPedidosAgrupados[]> {
    const filas = await this.prisma.pedido.groupBy({
      by: ['id_publicacion', 'estado'],
      where: { id_publicacion: { in: ids } },
      _sum: { cantidad: true, total: true },
    });
    return filas as unknown as FilaPedidosAgrupados[];
  }

  private aResumenComercio(
    p: {
      id_publicacion: string;
      estado: string;
      precio_original: unknown;
      precio_oferta: unknown;
      cantidad_inicial: number;
      cantidad_disponible: number;
      inicio_retiro: Date;
      fin_retiro: Date;
      fecha_creacion: Date;
      producto: { titulo: string; imagen_url: string | null; categoria: { nombre_categoria: string } };
    },
    filas: FilaPedidosAgrupados[],
  ) {
    const original = Number(p.precio_original);
    const oferta = Number(p.precio_oferta);
    return {
      id_publicacion: p.id_publicacion,
      titulo: p.producto.titulo,
      imagen_url: p.producto.imagen_url,
      categoria: p.producto.categoria.nombre_categoria,
      estado: p.estado,
      precio_original: original,
      precio_oferta: oferta,
      descuento_pct: Math.round((1 - oferta / original) * 100),
      cantidad_inicial: p.cantidad_inicial,
      cantidad_disponible: p.cantidad_disponible,
      inicio_retiro: p.inicio_retiro,
      fin_retiro: p.fin_retiro,
      fecha_creacion: p.fecha_creacion,
      metricas: calcularMetricas(p.cantidad_inicial, filas),
    };
  }
}