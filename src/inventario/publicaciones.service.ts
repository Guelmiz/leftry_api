import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { CrearPublicacionDto } from './dto/crear-publicacion.dto';
import { horaDeColumna, partesLocales } from '../common/utils/fechas';

const NOMBRES_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

@Injectable()
export class PublicacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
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
}