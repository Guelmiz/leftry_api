import { Test } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';
import { PrismaService } from '../prisma/prisma.service';

describe('AccesoEstablecimientoService', () => {
  let service: AccesoEstablecimientoService;

  const prismaMock: any = { establecimiento: { findUnique: jest.fn() } };

  const establecimiento = (cambios: Record<string, unknown> = {}) => ({
    id_encargado: 'enc-1',
    estado: 'ACTIVO',
    comercio: { id_representante: 'rep-1', estado: 'ACTIVO' },
    ...cambios,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [AccesoEstablecimientoService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();
    service = module.get(AccesoEstablecimientoService);
  });

  it('permite al encargado del establecimiento', async () => {
    prismaMock.establecimiento.findUnique.mockResolvedValue(establecimiento());

    await expect(service.verificarGestion('e-1', 'enc-1')).resolves.toBeDefined();
  });

  it('permite al representante del comercio', async () => {
    prismaMock.establecimiento.findUnique.mockResolvedValue(establecimiento());

    await expect(service.verificarGestion('e-1', 'rep-1')).resolves.toBeDefined();
  });

  it('responde 404 si el establecimiento no existe', async () => {
    prismaMock.establecimiento.findUnique.mockResolvedValue(null);

    await expect(service.verificarGestion('e-x', 'enc-1')).rejects.toThrow(NotFoundException);
  });

  it('responde 403 si el usuario no es encargado ni representante', async () => {
    prismaMock.establecimiento.findUnique.mockResolvedValue(establecimiento());

    await expect(service.verificarGestion('e-1', 'intruso')).rejects.toThrow(ForbiddenException);
  });

  it('por defecto exige que el comercio esté ACTIVO', async () => {
    prismaMock.establecimiento.findUnique.mockResolvedValue(
      establecimiento({ comercio: { id_representante: 'rep-1', estado: 'PENDIENTE_VALIDACION' } }),
    );

    await expect(service.verificarGestion('e-1', 'rep-1')).rejects.toThrow(ForbiddenException);
  });

  it('acepta otros estados del comercio cuando se indican', async () => {
    prismaMock.establecimiento.findUnique.mockResolvedValue(
      establecimiento({ comercio: { id_representante: 'rep-1', estado: 'PENDIENTE_VALIDACION' } }),
    );

    await expect(
      service.verificarGestion('e-1', 'rep-1', ['ACTIVO', 'PENDIENTE_VALIDACION']),
    ).resolves.toBeDefined();
  });

  it('responde 403 si el establecimiento está suspendido', async () => {
    prismaMock.establecimiento.findUnique.mockResolvedValue(establecimiento({ estado: 'SUSPENDIDO' }));

    await expect(service.verificarGestion('e-1', 'enc-1')).rejects.toThrow(ForbiddenException);
  });
});