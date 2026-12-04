import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { RegistroConsumidorDto } from './dto/registro-consumidor.dto';
import { LoginDto } from './dto/login.dto';

const COSTO_BCRYPT = 12;
const VERSION_TERMINOS = '1.0';
const HORAS_VIGENCIA_ACTIVACION = 24;
const MAX_INTENTOS_FALLIDOS = 5;
const MINUTOS_BLOQUEO = 15;
const DIAS_VIGENCIA_REFRESH = 7;
const MENSAJE_GENERICO = 'Correo o contraseña incorrectos';
const MINUTOS_VIGENCIA_RECUPERACION = 30;
const MENSAJE_RECUPERACION =
  'Si el correo está registrado, recibirá un enlace para restablecer su contraseña.';
  
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly jwt: JwtService,
  ) {}

  // =========================================================== HU-002
  async registrarConsumidor(dto: RegistroConsumidorDto) {
    const existente = await this.prisma.usuario.findUnique({ where: { correo: dto.correo } });
    if (existente) {
      throw new ConflictException('El correo ya está registrado');
    }

    const contrasena_hash = await hash(dto.contrasena, COSTO_BCRYPT);
    const token = this.generarToken(32);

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

  // =========================================================== HU-003
  async login(dto: LoginDto, meta: { dispositivo?: string; ip?: string } = {}) {
    const usuario = await this.prisma.usuario.findUnique({
      where: { correo: dto.correo },
      include: { persona: true },
    });
    if (!usuario) {
      throw new UnauthorizedException(MENSAJE_GENERICO);
    }

    // 1. Cuenta bloqueada por intentos fallidos: ni siquiera se evalúa la contraseña
    if (usuario.bloqueado_hasta && usuario.bloqueado_hasta > new Date()) {
      const minutos = Math.ceil((usuario.bloqueado_hasta.getTime() - Date.now()) / 60000);
      throw new ForbiddenException(
        `Cuenta bloqueada temporalmente por intentos fallidos. Intente de nuevo en ${minutos} minuto(s).`,
      );
    }

    // 2. Contraseña incorrecta: mensaje genérico y se suma un intento
    const contrasenaValida = await compare(dto.contrasena, usuario.contrasena_hash);
    if (!contrasenaValida) {
      await this.registrarIntentoFallido(usuario.id_usuario);
      throw new UnauthorizedException(MENSAJE_GENERICO);
    }

    // 3. Credenciales correctas pero la cuenta no está activa
    if (usuario.estado_cuenta !== 'ACTIVA') {
      throw new ForbiddenException(this.mensajeEstadoCuenta(usuario.estado_cuenta));
    }

    // 4. Éxito: se reinicia el contador y se abre una sesión
    await this.prisma.usuario.update({
      where: { id_usuario: usuario.id_usuario },
      data: { intentos_fallidos: 0, bloqueado_hasta: null, ultima_sesion: new Date() },
    });

    const refresh_token = this.generarToken(64);
    const sesion = await this.prisma.sesion.create({
      data: {
        id_usuario: usuario.id_usuario,
        refresh_token_hash: this.hashToken(refresh_token),
        dispositivo: meta.dispositivo?.slice(0, 150),
        ip: meta.ip,
        expira_at: this.vencimientoRefresh(),
      },
    });

    const access_token = await this.jwt.signAsync({
      sub: usuario.id_usuario,
      rol: usuario.rol,
      sid: sesion.id_sesion,
    });

    return {
      access_token,
      refresh_token,
      usuario: {
        id_usuario: usuario.id_usuario,
        nombre_completo: usuario.persona.nombre_completo,
        correo: usuario.correo,
        rol: usuario.rol,
      },
    };
  }

  async logout(idSesion: string) {
    await this.prisma.sesion.update({
      where: { id_sesion: idSesion },
      data: { revocada: true },
    });
  }

  async refrescar(refreshToken: string) {
    const sesion = await this.prisma.sesion.findFirst({
      where: { refresh_token_hash: this.hashToken(refreshToken), revocada: false },
      include: { usuario: true },
    });

    if (!sesion || sesion.expira_at < new Date() || sesion.usuario.estado_cuenta !== 'ACTIVA') {
      throw new UnauthorizedException('La sesión es inválida o ha expirado');
    }

    // Rotación: cada refresh token sirve una sola vez
    const refresh_token = this.generarToken(64);
    await this.prisma.sesion.update({
      where: { id_sesion: sesion.id_sesion },
      data: { refresh_token_hash: this.hashToken(refresh_token), expira_at: this.vencimientoRefresh() },
    });

    const access_token = await this.jwt.signAsync({
      sub: sesion.usuario.id_usuario,
      rol: sesion.usuario.rol,
      sid: sesion.id_sesion,
    });

    return { access_token, refresh_token };
  }
  // =========================================================== HU-006
  async solicitarRecuperacion(correo: string) {
    const usuario = await this.prisma.usuario.findUnique({
      where: { correo },
      include: { persona: true },
    });

    // Misma respuesta exista o no la cuenta: no se revela qué correos están registrados
    if (!usuario || usuario.estado_cuenta !== 'ACTIVA') {
      return { mensaje: MENSAJE_RECUPERACION };
    }

    const token = this.generarToken(32);

    await this.prisma.$transaction(async (tx) => {
      // Un enlace nuevo invalida los anteriores que no se hayan usado
      await tx.tokenVerificacion.updateMany({
        where: { id_usuario: usuario.id_usuario, tipo: 'RECUPERAR_CONTRASENA', usado: false },
        data: { usado: true },
      });
      await tx.tokenVerificacion.create({
        data: {
          id_usuario: usuario.id_usuario,
          tipo: 'RECUPERAR_CONTRASENA',
          token_hash: this.hashToken(token),
          expira_at: new Date(Date.now() + MINUTOS_VIGENCIA_RECUPERACION * 60 * 1000),
        },
      });
    });

    await this.mail.enviarRecuperacion(usuario.correo, usuario.persona.nombre_completo, token);

    return { mensaje: MENSAJE_RECUPERACION };
  }

  async restablecerContrasena(token: string, nuevaContrasena: string) {
    const registro = await this.prisma.tokenVerificacion.findFirst({
      where: { token_hash: this.hashToken(token), tipo: 'RECUPERAR_CONTRASENA', usado: false },
    });

    if (!registro || registro.expira_at < new Date()) {
      throw new BadRequestException('El enlace de recuperación es inválido o ha expirado');
    }

    const contrasena_hash = await hash(nuevaContrasena, COSTO_BCRYPT);

    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id_usuario: registro.id_usuario },
        data: { contrasena_hash, intentos_fallidos: 0, bloqueado_hasta: null },
      });
      await tx.tokenVerificacion.update({
        where: { id_token: registro.id_token },
        data: { usado: true },
      });
      // Se cierran todas las sesiones abiertas en cualquier dispositivo
      await tx.sesion.updateMany({
        where: { id_usuario: registro.id_usuario, revocada: false },
        data: { revocada: true },
      });
    });

    return { mensaje: 'Contraseña restablecida. Inicie sesión con su nueva contraseña.' };
  }

  // =========================================================== Auxiliares
  private async registrarIntentoFallido(idUsuario: string) {
    const { intentos_fallidos } = await this.prisma.usuario.update({
      where: { id_usuario: idUsuario },
      data: { intentos_fallidos: { increment: 1 } },
    });

    if (intentos_fallidos >= MAX_INTENTOS_FALLIDOS) {
      await this.prisma.usuario.update({
        where: { id_usuario: idUsuario },
        data: {
          intentos_fallidos: 0,
          bloqueado_hasta: new Date(Date.now() + MINUTOS_BLOQUEO * 60 * 1000),
        },
      });
    }
  }

  private mensajeEstadoCuenta(estado: string): string {
    switch (estado) {
      case 'PENDIENTE_ACTIVACION':
        return 'Debe activar su cuenta desde el enlace enviado a su correo electrónico';
      case 'SUSPENDIDA':
        return 'Su cuenta está suspendida. Contacte al administrador';
      default:
        return 'Su cuenta está bloqueada. Contacte al administrador';
    }
  }

  private vencimientoRefresh(): Date {
    return new Date(Date.now() + DIAS_VIGENCIA_REFRESH * 24 * 60 * 60 * 1000);
  }

  private generarToken(bytes: number): string {
    return randomBytes(bytes).toString('hex');
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}