import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { CrearPublicacionDto } from './dto/crear-publicacion.dto';
import { horaDeColumna, partesLocales } from '../common/utils/fechas';
import { ActualizarPublicacionDto } from './dto/actualizar-publicacion.dto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EVENTOS } from '../tiempo-real/evento';
const NOMBRES_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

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
}