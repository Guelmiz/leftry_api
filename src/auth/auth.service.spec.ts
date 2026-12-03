import { Test } from '@nestjs/testing';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { compare } from 'bcryptjs';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { RegistroConsumidorDto } from './dto/registro-consumidor.dto';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

describe('AuthService', () => {
  let service: AuthService;

  const prismaMock: any = {
    usuario: { findUnique: jest.fn(), update: jest.fn() },
    persona: { create: jest.fn() },
    tokenVerificacion: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const mailMock = { enviarActivacion: jest.fn() };

  const dto: RegistroConsumidorDto = {
    nombre_completo: 'María José López',
    correo: 'maria.lopez@gmail.com',
    telefono: '88887777',
    contrasena: 'Leftry2026',
    acepta_terminos: true,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: MailService, useValue: mailMock },
      ],
    }).compile();
    service = module.get(AuthService);
  });


  describe('registrarConsumidor', () => {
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

      const hash = prismaMock.persona.create.mock.calls[0][0].data.usuario.create.contrasena_hash;
      expect(hash).not.toBe(dto.contrasena);
      expect(await compare(dto.contrasena, hash)).toBe(true);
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

  // ------------------------------------------------------------- Activación
  describe('activarCuenta', () => {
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
});