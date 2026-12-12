import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';
import { ActualizarComercioDto, ActualizarEstablecimientoDto, HorarioDiaDto } from './dto/perfil-comercio.dto';

/** Se puede editar el local de un comercio activo o aún pendiente de validación */
const ESTADOS_COMERCIO_EDITABLES = ['ACTIVO', 'PENDIENTE_VALIDACION'];
const DIAS_SEMANA = [0, 1, 2, 3, 4, 5, 6];

/** Quita las claves no enviadas para actualizar solo lo que cambió */
function soloEnviados<T extends object>(dto: T): Partial<T> {
  return Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** "HH:mm" → valor de una columna TIME (1970-01-01THH:mm:00Z) */
const aColumnaTime = (hora: string) => new Date(`1970-01-01T${hora}:00.000Z`);

/** HU-004: perfil del comercio y de sus establecimientos */
@Injectable()
export class PerfilComercioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
  ) {}

  // ============================================================= Comercio
  async actualizarComercio(idComercio: string, idUsuario: string, dto: ActualizarComercioDto) {
    const cambios = soloEnviados(dto);
    if (Object.keys(cambios).length === 0) {
      throw new BadRequestException('Indique al menos un dato a modificar');
    }
    if (cambios.correo_contacto) {
      cambios.correo_contacto = cambios.correo_contacto.trim().toLowerCase();
    }

    const comercio = await this.prisma.comercio.findUnique({
      where: { id_comercio: idComercio },
      select: { id_representante: true, estado: true },
    });
    if (!comercio) throw new NotFoundException('El comercio no existe');
    if (comercio.id_representante !== idUsuario) {
      throw new ForbiddenException('Solo el representante puede modificar los datos del comercio');
    }
    if (comercio.estado === 'RECHAZADO') {
      throw new ConflictException('Un comercio rechazado no puede modificarse; debe registrarse nuevamente');
    }

    try {
      return await this.prisma.comercio.update({
        where: { id_comercio: idComercio },
        data: cambios,
        select: {
          id_comercio: true,
          nombre_comercio: true,
          razon_social: true,
          ruc: true,
          telefono_contacto: true,
          correo_contacto: true,
          logo_url: true,
          estado: true,
        },
      });
    } catch (e: any) {
      if (e?.code === 'P2002') {
        throw new ConflictException('El correo de contacto ya está registrado por otro comercio');
      }
      throw e;
    }
  }

  // ============================================================= Establecimiento
  async actualizarEstablecimiento(idEstablecimiento: string, idUsuario: string, dto: ActualizarEstablecimientoDto) {
    const cambios = soloEnviados(dto);
    if (Object.keys(cambios).length === 0) {
      throw new BadRequestException('Indique al menos un dato a modificar');
    }
    if ((cambios.latitud === undefined) !== (cambios.longitud === undefined)) {
      throw new BadRequestException('Debe indicar latitud y longitud juntas');
    }

    await this.acceso.verificarGestion(idEstablecimiento, idUsuario, ESTADOS_COMERCIO_EDITABLES as any);

    if (cambios.id_municipio !== undefined) {
      const municipio = await this.prisma.municipio.findUnique({ where: { id_municipio: cambios.id_municipio } });
      if (!municipio || municipio.estado === false) {
        throw new BadRequestException('El municipio no existe');
      }
    }

    return this.prisma.establecimiento.update({
      where: { id_establecimiento: idEstablecimiento },
      data: cambios,
      select: {
        id_establecimiento: true,
        nombre_establecimiento: true,
        descripcion: true,
        telefono_contacto: true,
        portada_url: true,
        direccion: true,
        latitud: true,
        longitud: true,
        id_municipio: true,
        estado: true,
      },
    });
  }

  // ============================================================= Horario semanal
  async reemplazarHorarios(idEstablecimiento: string, idUsuario: string, horarios: HorarioDiaDto[]) {
    if (horarios.length === 0) {
      throw new BadRequestException('Debe indicar al menos un día de atención');
    }
    const dias = new Set<number>();
    for (const h of horarios) {
      if (dias.has(h.dia_semana)) {
        throw new BadRequestException(`El día ${h.dia_semana} está repetido: indique un solo horario por día`);
      }
      dias.add(h.dia_semana);
      // "HH:mm" se compara correctamente como texto
      if (h.hora_cierre <= h.hora_apertura) {
        throw new BadRequestException(`El cierre debe ser posterior a la apertura (día ${h.dia_semana})`);
      }
    }

    await this.acceso.verificarGestion(idEstablecimiento, idUsuario, ESTADOS_COMERCIO_EDITABLES as any);

    const ordenados = [...horarios].sort((a, b) => a.dia_semana - b.dia_semana);

    await this.prisma.$transaction(async (tx) => {
      await tx.horarioEstablecimiento.deleteMany({ where: { id_establecimiento: idEstablecimiento } });
      await tx.horarioEstablecimiento.createMany({
        data: ordenados.map((h) => ({
          id_establecimiento: idEstablecimiento,
          dia_semana: h.dia_semana,
          hora_apertura: aColumnaTime(h.hora_apertura),
          hora_cierre: aColumnaTime(h.hora_cierre),
          activo: true,
        })),
      });
    });

    return {
      id_establecimiento: idEstablecimiento,
      horarios: ordenados.map((h) => ({
        dia_semana: h.dia_semana,
        hora_apertura: h.hora_apertura,
        hora_cierre: h.hora_cierre,
      })),
      dias_cerrados: DIAS_SEMANA.filter((d) => !dias.has(d)),
    };
  }
}