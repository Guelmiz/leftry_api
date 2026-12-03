import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { hash } from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { RegistroConsumidorDto } from './dto/registro-consumidor.dto';

const COSTO_BCRYPT = 12;
const VERSION_TERMINOS = '1.0';
const HORAS_VIGENCIA_ACTIVACION = 24;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /** HU-002: registro de consumidor final */
  async registrarConsumidor(dto: RegistroConsumidorDto) {
    const existente = await this.prisma.usuario.findUnique({ where: { correo: dto.correo } });
    if (existente) {
      throw new ConflictException('El correo ya está registrado');
    }

    const contrasena_hash = await hash(dto.contrasena, COSTO_BCRYPT);
    const token = randomBytes(32).toString('hex');

    try {
      await this.prisma.$transaction(async (tx) => {
        const persona = await tx.persona.create({
          data: {
            nombre_completo: dto.nombre_completo,
            telefono: dto.telefono,
            usuario: {
              create: {
                correo: dto.correo,
                contrasena_hash,
                rol: 'CONSUMIDOR',
                estado_cuenta: 'PENDIENTE_ACTIVACION',
                acepto_terminos_at: new Date(),
                version_terminos: VERSION_TERMINOS,
              },
            },
          },
        });

        await tx.tokenVerificacion.create({
          data: {
            id_usuario: persona.id_persona,
            tipo: 'VERIFICAR_CORREO',
            token_hash: this.hashToken(token),
            expira_at: new Date(Date.now() + HORAS_VIGENCIA_ACTIVACION * 60 * 60 * 1000),
          },
        });
      });
    } catch (e: any) {
      if (e?.code === 'P2002') {
        throw new ConflictException('El correo ya está registrado');
      }
      throw e;
    }

    await this.mail.enviarActivacion(dto.correo, dto.nombre_completo, token);

    return { mensaje: 'Cuenta creada. Revise su correo electrónico para activarla.' };
  }

  /** HU-002: activación de la cuenta mediante el enlace enviado por correo */
  async activarCuenta(token: string) {
    const registro = await this.prisma.tokenVerificacion.findFirst({
      where: { token_hash: this.hashToken(token), tipo: 'VERIFICAR_CORREO', usado: false },
    });

    if (!registro || registro.expira_at < new Date()) {
      throw new BadRequestException('El enlace de activación es inválido o ha expirado');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id_usuario: registro.id_usuario },
        data: { estado_cuenta: 'ACTIVA' },
      });
      await tx.tokenVerificacion.update({
        where: { id_token: registro.id_token },
        data: { usado: true },
      });
    });

    return { mensaje: 'Cuenta activada correctamente. Ya puede iniciar sesión.' };
  }

  /** El token real solo viaja en el correo; en la base de datos se guarda su hash SHA-256 */
  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}