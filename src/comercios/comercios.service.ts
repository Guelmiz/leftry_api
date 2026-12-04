import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { hash } from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import {
  aHora,
  COSTO_BCRYPT,
  generarToken,
  hashToken,
  HORAS_VIGENCIA_ACTIVACION,
  VERSION_TERMINOS,
} from '../common/utils/seguridad';
import {
  DatosComercioDto,
  DatosEstablecimientoDto,
  HorarioDto,
  RegistroComercioDto,
} from './dto/registro-comercio.dto';

/** Estados del comercio en los que no se permite agregar sucursales */
const ESTADOS_SIN_SUCURSALES = ['RECHAZADO', 'SUSPENDIDO'];

@Injectable()
export class ComerciosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  // =========================================================== HU-001: registro
  async registrarComercio(dto: RegistroComercioDto) {
    const { representante: rep, comercio: com, establecimiento: est } = dto;

    const usuarioExistente = await this.prisma.usuario.findUnique({ where: { correo: rep.correo } });
    if (usuarioExistente) {
      throw new ConflictException('El correo del representante ya está registrado');
    }

    const duplicado = await this.prisma.comercio.findFirst({
      where: {
        OR: [
          { ruc: com.ruc },
          { razon_social: { equals: com.razon_social, mode: 'insensitive' } },
          { correo_contacto: com.correo_contacto },
        ],
      },
      select: { ruc: true, razon_social: true, correo_contacto: true },
    });
    if (duplicado) {
      throw new ConflictException(this.mensajeDuplicado(duplicado, com));
    }

    const categoria = await this.prisma.categoriaComercio.findUnique({
      where: { id_categoria_comercio: com.id_categoria_comercio },
    });
    if (!categoria || !categoria.estado) {
      throw new BadRequestException('La categoría de comercio no existe o está inactiva');
    }

    await this.validarMunicipio(est.id_municipio);
    this.validarHorarios(est.horarios);

    const contrasena_hash = await hash(rep.contrasena, COSTO_BCRYPT);
    const token = generarToken();

    try {
      await this.prisma.$transaction(async (tx) => {
        const persona = await tx.persona.create({
          data: {
            nombre_completo: rep.nombre_completo,
            telefono: rep.telefono,
            usuario: {
              create: {
                correo: rep.correo,
                contrasena_hash,
                rol: 'REPRESENTANTE',
                estado_cuenta: 'PENDIENTE_ACTIVACION',
                acepto_terminos_at: new Date(),
                version_terminos: VERSION_TERMINOS,
              },
            },
          },
        });

        const comercio = await tx.comercio.create({
          data: {
            id_categoria_comercio: com.id_categoria_comercio,
            id_representante: persona.id_persona,
            nombre_comercio: com.nombre_comercio,
            razon_social: com.razon_social,
            ruc: com.ruc,
            correo_contacto: com.correo_contacto,
            telefono_contacto: com.telefono_contacto,
            estado: 'PENDIENTE_VALIDACION',
          },
        });

        await tx.establecimiento.create({
          data: {
            id_comercio: comercio.id_comercio,
            id_encargado: persona.id_persona, // hasta que asigne un encargado (HU-004)
            tipo_sede: 'CASA_MATRIZ',
            ...this.datosEstablecimiento(est),
          },
        });

        await tx.tokenVerificacion.create({
          data: {
            id_usuario: persona.id_persona,
            tipo: 'VERIFICAR_CORREO',
            token_hash: hashToken(token),
            expira_at: new Date(Date.now() + HORAS_VIGENCIA_ACTIVACION * 60 * 60 * 1000),
          },
        });
      });
    } catch (e: any) {
      if (e?.code === 'P2002') {
        throw new ConflictException('Ya existe un registro con alguno de los datos únicos indicados');
      }
      throw e;
    }

    await this.mail.enviarActivacion(rep.correo, rep.nombre_completo, token);

    return {
      mensaje:
        'Comercio registrado. Active su cuenta desde el correo enviado. ' +
        'El comercio quedará pendiente de validación por el administrador.',
    };
  }

  // =========================================================== HU-001: sucursales
  async agregarSucursal(idComercio: string, idUsuario: string, dto: DatosEstablecimientoDto) {
    const comercio = await this.prisma.comercio.findUnique({
      where: { id_comercio: idComercio },
      select: { id_representante: true, estado: true },
    });

    if (!comercio) {
      throw new NotFoundException('El comercio no existe');
    }
    if (comercio.id_representante !== idUsuario) {
      throw new ForbiddenException('Solo el representante del comercio puede agregar sucursales');
    }
    if (ESTADOS_SIN_SUCURSALES.includes(comercio.estado)) {
      throw new BadRequestException(`No se pueden agregar sucursales a un comercio en estado ${comercio.estado}`);
    }

    await this.validarMunicipio(dto.id_municipio);
    this.validarHorarios(dto.horarios);

    return this.prisma.establecimiento.create({
      data: {
        id_comercio: idComercio,
        id_encargado: idUsuario, // hasta que asigne un encargado (HU-004)
        tipo_sede: 'SUCURSAL',
        ...this.datosEstablecimiento(dto),
      },
      include: { horarios: true },
    });
  }

  async listarMisComercios(idUsuario: string) {
    return this.prisma.comercio.findMany({
      where: { id_representante: idUsuario },
      include: {
        categoria: true,
        establecimientos: { include: { municipio: true, horarios: true } },
      },
      orderBy: { nombre_comercio: 'asc' },
    });
  }
  // =========================================================== HU-021: administración
  async listarPendientes() {
    return this.prisma.comercio.findMany({
      where: { estado: 'PENDIENTE_VALIDACION' },
      select: {
        id_comercio: true,
        nombre_comercio: true,
        razon_social: true,
        ruc: true,
        categoria: { select: { nombre_categoria: true } },
        representante: {
          select: {
            correo: true,
            fecha_registro: true,
            persona: { select: { nombre_completo: true } },
          },
        },
        _count: { select: { establecimientos: true } },
      },
      // Los más antiguos primero: se atienden en orden de llegada
      orderBy: { representante: { fecha_registro: 'asc' } },
    });
  }

  async obtenerDetalle(idComercio: string) {
    const comercio = await this.prisma.comercio.findUnique({
      where: { id_comercio: idComercio },
      include: {
        categoria: true,
        representante: {
          select: {
            correo: true,
            estado_cuenta: true,
            fecha_registro: true,
            persona: { select: { nombre_completo: true, telefono: true } },
          },
        },
        establecimientos: {
          include: { municipio: true, horarios: { orderBy: { dia_semana: 'asc' } } },
        },
      },
    });

    if (!comercio) {
      throw new NotFoundException('El comercio no existe');
    }
    return comercio;
  }

  async aprobarComercio(idComercio: string) {
    const comercio = await this.buscarPendiente(idComercio);

    await this.cambiarEstadoPendiente(idComercio, {
      estado: 'ACTIVO',
      motivo_estado: null,
      fecha_cambio_estado: new Date(),
    });

    await this.mail.enviarComercioAprobado(
      comercio.representante.correo,
      comercio.representante.persona.nombre_completo,
      comercio.nombre_comercio,
    );

    return { mensaje: `El comercio "${comercio.nombre_comercio}" fue aprobado` };
  }

  async rechazarComercio(idComercio: string, motivo: string) {
    const motivoLimpio = motivo?.trim();
    if (!motivoLimpio) {
      throw new BadRequestException('Debe indicar el motivo del rechazo');
    }

    const comercio = await this.buscarPendiente(idComercio);

    await this.cambiarEstadoPendiente(idComercio, {
      estado: 'RECHAZADO',
      motivo_estado: motivoLimpio,
      fecha_cambio_estado: new Date(),
    });

    await this.mail.enviarComercioRechazado(
      comercio.representante.correo,
      comercio.representante.persona.nombre_completo,
      comercio.nombre_comercio,
      motivoLimpio,
    );

    return { mensaje: `El comercio "${comercio.nombre_comercio}" fue rechazado` };
  }

  private async buscarPendiente(idComercio: string) {
    const comercio = await this.prisma.comercio.findUnique({
      where: { id_comercio: idComercio },
      select: {
        estado: true,
        nombre_comercio: true,
        representante: {
          select: { correo: true, persona: { select: { nombre_completo: true } } },
        },
      },
    });

    if (!comercio) {
      throw new NotFoundException('El comercio no existe');
    }
    if (comercio.estado !== 'PENDIENTE_VALIDACION') {
      throw new BadRequestException(
        `El comercio no está pendiente de validación (estado actual: ${comercio.estado})`,
      );
    }
    return comercio;
  }

  /**
   * Actualiza solo si el comercio sigue pendiente. Si dos administradores
   * lo procesan a la vez, el segundo no encuentra filas que actualizar.
   */
  private async cambiarEstadoPendiente(
    idComercio: string,
    data: { estado: 'ACTIVO' | 'RECHAZADO'; motivo_estado: string | null; fecha_cambio_estado: Date },
  ) {
    const { count } = await this.prisma.comercio.updateMany({
      where: { id_comercio: idComercio, estado: 'PENDIENTE_VALIDACION' },
      data,
    });
    if (count === 0) {
      throw new ConflictException('El comercio ya fue procesado por otro administrador');
    }
  }
  // =========================================================== Auxiliares
  private async validarMunicipio(idMunicipio: number) {
    const municipio = await this.prisma.municipio.findUnique({ where: { id_municipio: idMunicipio } });
    if (!municipio || !municipio.estado) {
      throw new BadRequestException('El municipio indicado no existe');
    }
  }

  private validarHorarios(horarios: HorarioDto[]) {
    for (const h of horarios) {
      if (h.hora_cierre <= h.hora_apertura) {
        throw new BadRequestException(
          `El horario del día ${h.dia_semana} debe tener la hora de cierre posterior a la de apertura`,
        );
      }
    }
  }

  /** Campos comunes a la casa matriz y a las sucursales */
  private datosEstablecimiento(est: DatosEstablecimientoDto) {
    return {
      id_municipio: est.id_municipio,
      nombre_establecimiento: est.nombre_establecimiento,
      descripcion: est.descripcion,
      telefono_contacto: est.telefono_contacto,
      direccion: est.direccion,
      latitud: est.latitud,
      longitud: est.longitud,
      horarios: {
        create: est.horarios.map((h) => ({
          dia_semana: h.dia_semana,
          hora_apertura: aHora(h.hora_apertura),
          hora_cierre: aHora(h.hora_cierre),
        })),
      },
    };
  }

  private mensajeDuplicado(
    existente: { ruc: string; razon_social: string; correo_contacto: string },
    nuevo: DatosComercioDto,
  ): string {
    if (existente.ruc === nuevo.ruc) return 'Ya existe un comercio registrado con ese RUC o cédula';
    if (existente.razon_social.toLowerCase() === nuevo.razon_social.toLowerCase()) {
      return 'Ya existe un comercio registrado con esa razón social';
    }
    return 'Ya existe un comercio registrado con ese correo de contacto';
  }
}