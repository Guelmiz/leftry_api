import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { COSTO_BCRYPT, VERSION_TERMINOS, generarToken, hashToken } from '../common/utils/seguridad';
import { AsignarEncargadoDto } from './dto/asignar-encargado.dto';

const HORAS_VIGENCIA_INVITACION = 72;
const ESTADOS_COMERCIO_PERMITIDOS = ['ACTIVO', 'PENDIENTE_VALIDACION'];

/** HU-004: asignación del encargado que opera un establecimiento */
@Injectable()
export class EncargadosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async asignar(idEstablecimiento: string, idUsuario: string, dto: AsignarEncargadoDto) {
    const correo = dto.correo.trim().toLowerCase();

    // 1. El establecimiento existe y quien asigna es el representante de su comercio
    const est = await this.prisma.establecimiento.findUnique({
      where: { id_establecimiento: idEstablecimiento },
      select: {
        id_establecimiento: true,
        nombre_establecimiento: true,
        id_comercio: true,
        comercio: {
          select: { estado: true, id_representante: true, representante: { select: { correo: true } } },
        },
      },
    });
    if (!est) throw new NotFoundException('El establecimiento no existe');
    if (est.comercio.id_representante !== idUsuario) {
      throw new ForbiddenException('Solo el representante del comercio puede asignar al encargado');
    }
    if (!ESTADOS_COMERCIO_PERMITIDOS.includes(est.comercio.estado)) {
      throw new ForbiddenException('El comercio no está habilitado para gestionar sus establecimientos');
    }

    // 2. ¿El correo ya tiene cuenta?
    const existente = await this.prisma.usuario.findUnique({
      where: { correo },
      select: { id_usuario: true, rol: true },
    });

    if (existente) {
      await this.validarCuentaReutilizable(existente, est.id_comercio, est.comercio.id_representante);
      await this.prisma.establecimiento.update({
        where: { id_establecimiento: idEstablecimiento },
        data: { id_encargado: existente.id_usuario },
      });
      return {
        id_establecimiento: idEstablecimiento,
        id_encargado: existente.id_usuario,
        correo,
        cuenta_nueva: false,
        mensaje: 'Encargado asignado. Ya puede gestionar el establecimiento con su cuenta actual.',
      };
    }

    // 3. Cuenta nueva: se crea con contraseña aleatoria y se invita a establecer la suya
    if (!dto.nombre_completo || !dto.telefono) {
      throw new BadRequestException('Para crear la cuenta del encargado indique su nombre completo y teléfono');
    }

    const token = generarToken();
    const contrasenaAleatoria = await bcrypt.hash(randomBytes(32).toString('hex'), COSTO_BCRYPT);
    const expiraAt = new Date(Date.now() + HORAS_VIGENCIA_INVITACION * 3_600_000);

    const idEncargado = await this.prisma.$transaction(async (tx) => {
      const persona = await tx.persona.create({
        data: {
          nombre_completo: dto.nombre_completo!,
          telefono: dto.telefono!,
          usuario: {
            create: {
              correo,
              contrasena_hash: contrasenaAleatoria,
              rol: 'ENCARGADO',
              estado_cuenta: 'ACTIVA',
              // Acepta los términos al establecer su contraseña desde la invitación
              acepto_terminos_at: new Date(),
              version_terminos: VERSION_TERMINOS,
            },
          },
        },
        select: { id_persona: true },
      });

      await tx.tokenVerificacion.create({
        data: {
          id_usuario: persona.id_persona,
          tipo: 'RECUPERAR_CONTRASENA',
          token_hash: hashToken(token),
          expira_at: expiraAt,
        },
      });

      await tx.establecimiento.update({
        where: { id_establecimiento: idEstablecimiento },
        data: { id_encargado: persona.id_persona },
      });

      return persona.id_persona;
    });

    // Solo después de confirmar la transacción
    await this.mail.enviarInvitacionEncargado(correo, dto.nombre_completo, est.nombre_establecimiento, token);

    return {
      id_establecimiento: idEstablecimiento,
      id_encargado: idEncargado,
      correo,
      cuenta_nueva: true,
      mensaje: `Se creó la cuenta del encargado y se le envió un enlace para establecer su contraseña (válido ${HORAS_VIGENCIA_INVITACION} h).`,
    };
  }

  /** Solo se reutiliza al propio representante o a un encargado del mismo comercio */
  private async validarCuentaReutilizable(
    cuenta: { id_usuario: string; rol: string },
    idComercio: string,
    idRepresentante: string,
  ) {
    if (cuenta.id_usuario === idRepresentante) return;

    if (cuenta.rol === 'ENCARGADO') {
      const locales = await this.prisma.establecimiento.findMany({
        where: { id_encargado: cuenta.id_usuario },
        select: { id_comercio: true },
      });
      if (locales.every((l) => l.id_comercio === idComercio)) return;
    }

    throw new ConflictException(
      'El correo pertenece a una cuenta que no puede asignarse como encargado de este comercio',
    );
  }
}