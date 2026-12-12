import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EncargadosService } from './encargados.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { VERSION_TERMINOS } from '../common/utils/seguridad';
// La contraseña aleatoria no se usa nunca: se evita el costo de bcrypt en las pruebas
jest.mock('bcryptjs', () => ({ hash: jest.fn().mockResolvedValue('hash-aleatorio') }));

const AHORA = new Date('2026-12-12T20:00:00.000Z');

describe('EncargadosService (HU-004)', () => {
  let service: EncargadosService;

  const prismaMock: any = {
    establecimiento: { findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn() },
    usuario: { findUnique: jest.fn() },
    persona: { create: jest.fn() },
    tokenVerificacion: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const mailMock = { enviarInvitacionEncargado: jest.fn() };

  const nuevo = { correo: 'jose.martinez@gmail.com', nombre_completo: 'José Martínez Ruiz', telefono: '87654321' };

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.establecimiento.findUnique.mockResolvedValue({
      id_establecimiento: 'e-1',
      nombre_establecimiento: 'Don Pepe Metrocentro',
      id_comercio: 'c-1',
      comercio: {
        estado: 'ACTIVO',
        id_representante: 'u-rep',
        representante: { correo: 'carlos.mendoza@gmail.com' },
      },
    });
    prismaMock.usuario.findUnique.mockResolvedValue(null); // por defecto el correo es nuevo
    prismaMock.persona.create.mockResolvedValue({ id_persona: 'u-nuevo' });
    prismaMock.establecimiento.update.mockResolvedValue({});

    const module = await Test.createTestingModule({
      providers: [
        EncargadosService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: MailService, useValue: mailMock },
      ],
    }).compile();
    service = module.get(EncargadosService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('con un correo nuevo crea la cuenta ENCARGADO, el enlace de 72 h, la asigna y envía la invitación', async () => {
    const r = await service.asignar('e-1', 'u-rep', nuevo);

      expect(prismaMock.persona.create).toHaveBeenCalledWith({
      data: {
        nombre_completo: 'José Martínez Ruiz',
        telefono: '87654321',
        usuario: {
          create: {
            correo: 'jose.martinez@gmail.com',
            contrasena_hash: 'hash-aleatorio',
            rol: 'ENCARGADO',
            estado_cuenta: 'ACTIVA',
            acepto_terminos_at: AHORA,
            version_terminos: VERSION_TERMINOS,
          },
        },
      },
      select: { id_persona: true },
    });
    expect(prismaMock.tokenVerificacion.create).toHaveBeenCalledWith({
      data: {
        id_usuario: 'u-nuevo',
        tipo: 'RECUPERAR_CONTRASENA',
        token_hash: expect.any(String),
        expira_at: new Date('2026-12-15T20:00:00.000Z'),
      },
    });
    expect(prismaMock.establecimiento.update).toHaveBeenCalledWith({
      where: { id_establecimiento: 'e-1' },
      data: { id_encargado: 'u-nuevo' },
    });
    expect(mailMock.enviarInvitacionEncargado).toHaveBeenCalledWith(
      'jose.martinez@gmail.com',
      'José Martínez Ruiz',
      'Don Pepe Metrocentro',
      expect.any(String),
    );
    expect(r).toMatchObject({ id_encargado: 'u-nuevo', cuenta_nueva: true });
  });

  it('guarda solo el hash del token, nunca el token que viaja en el correo', async () => {
    await service.asignar('e-1', 'u-rep', nuevo);

    const tokenEnviado = mailMock.enviarInvitacionEncargado.mock.calls[0][3];
    const hashGuardado = prismaMock.tokenVerificacion.create.mock.calls[0][0].data.token_hash;
    expect(hashGuardado).not.toBe(tokenEnviado);
  });

  it('para crear la cuenta exige nombre y teléfono', async () => {
    await expect(service.asignar('e-1', 'u-rep', { correo: 'nuevo@gmail.com' })).rejects.toThrow(
      BadRequestException,
    );
    expect(prismaMock.persona.create).not.toHaveBeenCalled();
  });

  it('reasigna a un encargado que ya atiende locales del mismo comercio, sin crear cuenta ni enviar correo', async () => {
    prismaMock.usuario.findUnique.mockResolvedValue({ id_usuario: 'u-enc', rol: 'ENCARGADO' });
    prismaMock.establecimiento.findMany.mockResolvedValue([{ id_comercio: 'c-1' }]);

    const r = await service.asignar('e-1', 'u-rep', { correo: ' Jose.Martinez@Gmail.com ' });

    expect(prismaMock.usuario.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { correo: 'jose.martinez@gmail.com' } }),
    );
    expect(prismaMock.persona.create).not.toHaveBeenCalled();
    expect(mailMock.enviarInvitacionEncargado).not.toHaveBeenCalled();
    expect(prismaMock.establecimiento.update).toHaveBeenCalledWith({
      where: { id_establecimiento: 'e-1' },
      data: { id_encargado: 'u-enc' },
    });
    expect(r).toMatchObject({ id_encargado: 'u-enc', cuenta_nueva: false });
  });

  it('el representante puede volver a encargarse del local', async () => {
    prismaMock.usuario.findUnique.mockResolvedValue({ id_usuario: 'u-rep', rol: 'REPRESENTANTE' });

    const r = await service.asignar('e-1', 'u-rep', { correo: 'carlos.mendoza@gmail.com' });

    expect(prismaMock.establecimiento.update).toHaveBeenCalledWith({
      where: { id_establecimiento: 'e-1' },
      data: { id_encargado: 'u-rep' },
    });
    expect(r).toMatchObject({ id_encargado: 'u-rep', cuenta_nueva: false });
  });

  it('no reutiliza cuentas de otro rol ni encargados de otro comercio', async () => {
    prismaMock.usuario.findUnique.mockResolvedValue({ id_usuario: 'u-maria', rol: 'CONSUMIDOR' });
    await expect(service.asignar('e-1', 'u-rep', { correo: 'maria.lopez@gmail.com' })).rejects.toThrow(
      ConflictException,
    );

    prismaMock.usuario.findUnique.mockResolvedValue({ id_usuario: 'u-enc2', rol: 'ENCARGADO' });
    prismaMock.establecimiento.findMany.mockResolvedValue([{ id_comercio: 'c-otro' }]);
    await expect(service.asignar('e-1', 'u-rep', { correo: 'otro@gmail.com' })).rejects.toThrow(
      ConflictException,
    );

    expect(prismaMock.establecimiento.update).not.toHaveBeenCalled();
  });

  it('solo el representante del comercio puede asignar el encargado', async () => {
    await expect(service.asignar('e-1', 'u-otro', nuevo)).rejects.toThrow(ForbiddenException);
    expect(prismaMock.usuario.findUnique).not.toHaveBeenCalled();
  });

  it('responde 404 si el establecimiento no existe', async () => {
    prismaMock.establecimiento.findUnique.mockResolvedValue(null);

    await expect(service.asignar('e-x', 'u-rep', nuevo)).rejects.toThrow(NotFoundException);
  });
});