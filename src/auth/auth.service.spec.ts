import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcryptjs';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { RegistroConsumidorDto } from './dto/registro-consumidor.dto';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const MENSAJE_GENERICO = 'Correo o contraseña incorrectos';

describe('AuthService', () => {
  let service: AuthService;
  let hashValido: string;

  const prismaMock: any = {
    usuario: { findUnique: jest.fn(), update: jest.fn() },
    persona: { create: jest.fn() },
    tokenVerificacion: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    sesion: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const mailMock = { enviarActivacion: jest.fn(), enviarRecuperacion: jest.fn() };
  const jwtMock = { signAsync: jest.fn().mockResolvedValue('jwt-falso') };

  const dto: RegistroConsumidorDto = {
    nombre_completo: 'María José López',
    correo: 'maria.lopez@gmail.com',
    telefono: '88887777',
    contrasena: 'Leftry2026',
    acepta_terminos: true,
  };

  const credenciales = { correo: 'maria.lopez@gmail.com', contrasena: 'Leftry2026' };

  const usuarioActivo = (cambios: Record<string, unknown> = {}) => ({
    id_usuario: 'u-1',
    correo: 'maria.lopez@gmail.com',
    contrasena_hash: hashValido,
    rol: 'CONSUMIDOR',
    estado_cuenta: 'ACTIVA',
    intentos_fallidos: 0,
    bloqueado_hasta: null,
    persona: { nombre_completo: 'María José López' },
    ...cambios,
  });

  beforeAll(async () => {
    hashValido = await hash('Leftry2026', 4);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: MailService, useValue: mailMock },
        { provide: JwtService, useValue: jwtMock },
      ],
    }).compile();
    service = module.get(AuthService);
  });

  // ============================================================= HU-002
  describe('registrarConsumidor (HU-002)', () => {
    it('crea la cuenta con rol CONSUMIDOR en estado PENDIENTE_ACTIVACION', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(null);
      prismaMock.persona.create.mockResolvedValue({ id_persona: 'u-1' });

      await service.registrarConsumidor(dto);

      const data = prismaMock.persona.create.mock.calls[0][0].data;
      expect(data.nombre_completo).toBe(dto.nombre_completo);
      expect(data.telefono).toBe(dto.telefono);
      expect(data.usuario.create.correo).toBe(dto.correo);
      expect(data.usuario.create.rol).toBe('CONSUMIDOR');
      expect(data.usuario.create.estado_cuenta).toBe('PENDIENTE_ACTIVACION');
      expect(data.usuario.create.acepto_terminos_at).toBeInstanceOf(Date);
    });

    it('guarda la contraseña cifrada con bcrypt, nunca en texto plano', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(null);
      prismaMock.persona.create.mockResolvedValue({ id_persona: 'u-1' });

      await service.registrarConsumidor(dto);

      const hashGuardado = prismaMock.persona.create.mock.calls[0][0].data.usuario.create.contrasena_hash;
      expect(hashGuardado).not.toBe(dto.contrasena);
      expect(await compare(dto.contrasena, hashGuardado)).toBe(true);
    });

    it('genera un token de activación, guarda solo su hash y envía el correo', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(null);
      prismaMock.persona.create.mockResolvedValue({ id_persona: 'u-1' });

      await service.registrarConsumidor(dto);

      const tokenPlano = mailMock.enviarActivacion.mock.calls[0][2];
      const guardado = prismaMock.tokenVerificacion.create.mock.calls[0][0].data;

      expect(mailMock.enviarActivacion).toHaveBeenCalledWith(dto.correo, dto.nombre_completo, expect.any(String));
      expect(guardado.id_usuario).toBe('u-1');
      expect(guardado.tipo).toBe('VERIFICAR_CORREO');
      expect(guardado.token_hash).toBe(sha256(tokenPlano));
      expect(guardado.token_hash).not.toBe(tokenPlano);
      expect(guardado.expira_at.getTime()).toBeGreaterThan(Date.now());
    });

    it('rechaza un correo ya registrado con 409 Conflict y no crea nada', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue({ id_usuario: 'existente' });

      await expect(service.registrarConsumidor(dto)).rejects.toThrow(ConflictException);
      expect(prismaMock.persona.create).not.toHaveBeenCalled();
      expect(mailMock.enviarActivacion).not.toHaveBeenCalled();
    });
  });

  describe('activarCuenta (HU-002)', () => {
    it('activa la cuenta y marca el token como usado', async () => {
      prismaMock.tokenVerificacion.findFirst.mockResolvedValue({
        id_token: 't-1',
        id_usuario: 'u-1',
        expira_at: new Date(Date.now() + 60 * 60 * 1000),
      });

      await service.activarCuenta('token-de-prueba');

      expect(prismaMock.tokenVerificacion.findFirst).toHaveBeenCalledWith({
        where: { token_hash: sha256('token-de-prueba'), tipo: 'VERIFICAR_CORREO', usado: false },
      });
      expect(prismaMock.usuario.update).toHaveBeenCalledWith({
        where: { id_usuario: 'u-1' },
        data: { estado_cuenta: 'ACTIVA' },
      });
      expect(prismaMock.tokenVerificacion.update).toHaveBeenCalledWith({
        where: { id_token: 't-1' },
        data: { usado: true },
      });
    });

    it('rechaza un token inexistente o ya usado', async () => {
      prismaMock.tokenVerificacion.findFirst.mockResolvedValue(null);

      await expect(service.activarCuenta('token-invalido')).rejects.toThrow(BadRequestException);
      expect(prismaMock.usuario.update).not.toHaveBeenCalled();
    });

    it('rechaza un token vencido', async () => {
      prismaMock.tokenVerificacion.findFirst.mockResolvedValue({
        id_token: 't-1',
        id_usuario: 'u-1',
        expira_at: new Date(Date.now() - 1000),
      });

      await expect(service.activarCuenta('token-vencido')).rejects.toThrow(BadRequestException);
      expect(prismaMock.usuario.update).not.toHaveBeenCalled();
    });
  });

  // ============================================================= HU-003
  describe('login (HU-003)', () => {
    it('con credenciales válidas crea la sesión y devuelve tokens y rol', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(usuarioActivo());
      prismaMock.sesion.create.mockResolvedValue({ id_sesion: 's-1' });

      const r = await service.login(credenciales);

      expect(r.access_token).toBe('jwt-falso');
      expect(r.usuario).toEqual({
        id_usuario: 'u-1',
        nombre_completo: 'María José López',
        correo: 'maria.lopez@gmail.com',
        rol: 'CONSUMIDOR',
      });
      expect(jwtMock.signAsync).toHaveBeenCalledWith({ sub: 'u-1', rol: 'CONSUMIDOR', sid: 's-1' });

      const sesion = prismaMock.sesion.create.mock.calls[0][0].data;
      expect(sesion.id_usuario).toBe('u-1');
      expect(sesion.refresh_token_hash).toBe(sha256(r.refresh_token));
      expect(sesion.expira_at.getTime()).toBeGreaterThan(Date.now());
    });

    it('al iniciar sesión reinicia el contador de intentos fallidos', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(usuarioActivo({ intentos_fallidos: 3 }));
      prismaMock.sesion.create.mockResolvedValue({ id_sesion: 's-1' });

      await service.login(credenciales);

      expect(prismaMock.usuario.update).toHaveBeenCalledWith({
        where: { id_usuario: 'u-1' },
        data: { intentos_fallidos: 0, bloqueado_hasta: null, ultima_sesion: expect.any(Date) },
      });
    });

    it('con un correo inexistente responde con el mensaje genérico', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(null);

      const error = await service.login(credenciales).catch((e) => e);

      expect(error).toBeInstanceOf(UnauthorizedException);
      expect(error.message).toBe(MENSAJE_GENERICO);
    });

    it('con contraseña incorrecta responde con el mensaje genérico y suma un intento', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(usuarioActivo());
      prismaMock.usuario.update.mockResolvedValue({ intentos_fallidos: 1 });

      const error = await service.login({ ...credenciales, contrasena: 'Incorrecta1' }).catch((e) => e);

      expect(error).toBeInstanceOf(UnauthorizedException);
      expect(error.message).toBe(MENSAJE_GENERICO);
      expect(prismaMock.usuario.update).toHaveBeenCalledWith({
        where: { id_usuario: 'u-1' },
        data: { intentos_fallidos: { increment: 1 } },
      });
      expect(prismaMock.sesion.create).not.toHaveBeenCalled();
    });

    it('al 5.º intento fallido consecutivo bloquea la cuenta temporalmente', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(usuarioActivo({ intentos_fallidos: 4 }));
      prismaMock.usuario.update.mockResolvedValue({ intentos_fallidos: 5 });

      await service.login({ ...credenciales, contrasena: 'Incorrecta1' }).catch(() => null);

      expect(prismaMock.usuario.update).toHaveBeenCalledWith({
        where: { id_usuario: 'u-1' },
        data: { intentos_fallidos: 0, bloqueado_hasta: expect.any(Date) },
      });
    });

    it('rechaza a una cuenta bloqueada aunque la contraseña sea correcta', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(
        usuarioActivo({ bloqueado_hasta: new Date(Date.now() + 10 * 60 * 1000) }),
      );

      await expect(service.login(credenciales)).rejects.toThrow(ForbiddenException);
      expect(prismaMock.sesion.create).not.toHaveBeenCalled();
    });

    it('rechaza una cuenta pendiente de activación', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(usuarioActivo({ estado_cuenta: 'PENDIENTE_ACTIVACION' }));

      await expect(service.login(credenciales)).rejects.toThrow(ForbiddenException);
      expect(prismaMock.sesion.create).not.toHaveBeenCalled();
    });

    it('rechaza una cuenta suspendida por el administrador', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(usuarioActivo({ estado_cuenta: 'SUSPENDIDA' }));

      await expect(service.login(credenciales)).rejects.toThrow(ForbiddenException);
      expect(prismaMock.sesion.create).not.toHaveBeenCalled();
    });
  });

  describe('logout (HU-003)', () => {
    it('revoca la sesión actual', async () => {
      await service.logout('s-1');

      expect(prismaMock.sesion.update).toHaveBeenCalledWith({
        where: { id_sesion: 's-1' },
        data: { revocada: true },
      });
    });
  });

  describe('refrescar (HU-003)', () => {
    it('con un refresh token válido entrega tokens nuevos y rota el refresh token', async () => {
      prismaMock.sesion.findFirst.mockResolvedValue({
        id_sesion: 's-1',
        expira_at: new Date(Date.now() + 60 * 60 * 1000),
        usuario: usuarioActivo(),
      });

      const r = await service.refrescar('refresh-viejo');

      expect(prismaMock.sesion.findFirst).toHaveBeenCalledWith({
        where: { refresh_token_hash: sha256('refresh-viejo'), revocada: false },
        include: { usuario: true },
      });
      expect(r.access_token).toBe('jwt-falso');
      expect(r.refresh_token).not.toBe('refresh-viejo');
      expect(prismaMock.sesion.update).toHaveBeenCalledWith({
        where: { id_sesion: 's-1' },
        data: { refresh_token_hash: sha256(r.refresh_token), expira_at: expect.any(Date) },
      });
    });

    it('rechaza un refresh token inexistente, revocado o vencido', async () => {
      prismaMock.sesion.findFirst.mockResolvedValue(null);
      await expect(service.refrescar('falso')).rejects.toThrow(UnauthorizedException);

      prismaMock.sesion.findFirst.mockResolvedValue({
        id_sesion: 's-1',
        expira_at: new Date(Date.now() - 1000),
        usuario: usuarioActivo(),
      });
      await expect(service.refrescar('vencido')).rejects.toThrow(UnauthorizedException);
    });
    
  });
  // ============================================================= HU-006
  describe('solicitarRecuperacion (HU-006)', () => {
    const MENSAJE_RECUPERACION =
      'Si el correo está registrado, recibirá un enlace para restablecer su contraseña.';

    it('con una cuenta activa invalida enlaces anteriores, crea un token de 30 minutos y envía el correo', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(usuarioActivo());

      const r = await service.solicitarRecuperacion('maria.lopez@gmail.com');

      expect(r.mensaje).toBe(MENSAJE_RECUPERACION);
      expect(prismaMock.tokenVerificacion.updateMany).toHaveBeenCalledWith({
        where: { id_usuario: 'u-1', tipo: 'RECUPERAR_CONTRASENA', usado: false },
        data: { usado: true },
      });

      const tokenPlano = mailMock.enviarRecuperacion.mock.calls[0][2];
      const guardado = prismaMock.tokenVerificacion.create.mock.calls[0][0].data;
      expect(mailMock.enviarRecuperacion).toHaveBeenCalledWith(
        'maria.lopez@gmail.com',
        'María José López',
        expect.any(String),
      );
      expect(guardado.id_usuario).toBe('u-1');
      expect(guardado.tipo).toBe('RECUPERAR_CONTRASENA');
      expect(guardado.token_hash).toBe(sha256(tokenPlano));

      const minutos = (guardado.expira_at.getTime() - Date.now()) / 60000;
      expect(minutos).toBeGreaterThan(29);
      expect(minutos).toBeLessThanOrEqual(30);
    });

    it('con un correo inexistente responde lo mismo y no envía nada', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(null);

      const r = await service.solicitarRecuperacion('nadie@gmail.com');

      expect(r.mensaje).toBe(MENSAJE_RECUPERACION);
      expect(prismaMock.tokenVerificacion.create).not.toHaveBeenCalled();
      expect(mailMock.enviarRecuperacion).not.toHaveBeenCalled();
    });

    it('con una cuenta no activa responde lo mismo y no envía nada', async () => {
      prismaMock.usuario.findUnique.mockResolvedValue(usuarioActivo({ estado_cuenta: 'PENDIENTE_ACTIVACION' }));

      const r = await service.solicitarRecuperacion('maria.lopez@gmail.com');

      expect(r.mensaje).toBe(MENSAJE_RECUPERACION);
      expect(prismaMock.tokenVerificacion.create).not.toHaveBeenCalled();
      expect(mailMock.enviarRecuperacion).not.toHaveBeenCalled();
    });
  });

  describe('restablecerContrasena (HU-006)', () => {
    const tokenValido = () => ({
      id_token: 't-9',
      id_usuario: 'u-1',
      expira_at: new Date(Date.now() + 10 * 60 * 1000),
    });

    it('cambia la contraseña, desbloquea la cuenta, consume el token y cierra todas las sesiones', async () => {
      prismaMock.tokenVerificacion.findFirst.mockResolvedValue(tokenValido());

      await service.restablecerContrasena('token-recuperacion', 'NuevaClave2026');

      expect(prismaMock.tokenVerificacion.findFirst).toHaveBeenCalledWith({
        where: { token_hash: sha256('token-recuperacion'), tipo: 'RECUPERAR_CONTRASENA', usado: false },
      });

      const actualizacion = prismaMock.usuario.update.mock.calls[0][0];
      expect(actualizacion.where).toEqual({ id_usuario: 'u-1' });
      expect(await compare('NuevaClave2026', actualizacion.data.contrasena_hash)).toBe(true);
      expect(actualizacion.data.intentos_fallidos).toBe(0);
      expect(actualizacion.data.bloqueado_hasta).toBeNull();

      expect(prismaMock.tokenVerificacion.update).toHaveBeenCalledWith({
        where: { id_token: 't-9' },
        data: { usado: true },
      });
      expect(prismaMock.sesion.updateMany).toHaveBeenCalledWith({
        where: { id_usuario: 'u-1', revocada: false },
        data: { revocada: true },
      });
    });

    it('rechaza un token inexistente o ya usado', async () => {
      prismaMock.tokenVerificacion.findFirst.mockResolvedValue(null);

      await expect(service.restablecerContrasena('falso', 'NuevaClave2026')).rejects.toThrow(BadRequestException);
      expect(prismaMock.usuario.update).not.toHaveBeenCalled();
    });

    it('rechaza un token vencido', async () => {
      prismaMock.tokenVerificacion.findFirst.mockResolvedValue({
        ...tokenValido(),
        expira_at: new Date(Date.now() - 1000),
      });

      await expect(service.restablecerContrasena('vencido', 'NuevaClave2026')).rejects.toThrow(BadRequestException);
      expect(prismaMock.usuario.update).not.toHaveBeenCalled();
    });
  });  
});
