import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PerfilComercioService } from './perfil-comercio.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';

describe('PerfilComercioService (HU-004)', () => {
  let service: PerfilComercioService;

  const prismaMock: any = {
    comercio: { findUnique: jest.fn(), update: jest.fn() },
    establecimiento: { update: jest.fn() },
    municipio: { findUnique: jest.fn() },
    horarioEstablecimiento: { deleteMany: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const accesoMock = { verificarGestion: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    prismaMock.comercio.findUnique.mockResolvedValue({ id_representante: 'u-rep', estado: 'ACTIVO' });
    prismaMock.comercio.update.mockResolvedValue({ id_comercio: 'c-1' });
    prismaMock.establecimiento.update.mockResolvedValue({ id_establecimiento: 'e-1' });
    prismaMock.municipio.findUnique.mockResolvedValue({ id_municipio: 1, estado: true });
    accesoMock.verificarGestion.mockResolvedValue(undefined);

    const module = await Test.createTestingModule({
      providers: [
        PerfilComercioService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
      ],
    }).compile();
    service = module.get(PerfilComercioService);
  });

  // ============================================================= Comercio
  describe('actualizarComercio', () => {
    it('el representante actualiza solo los campos enviados (correo normalizado)', async () => {
      await service.actualizarComercio('c-1', 'u-rep', {
        telefono_contacto: '22785678',
        correo_contacto: '  Contacto@DonPepe.com.ni ',
      });

      expect(prismaMock.comercio.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id_comercio: 'c-1' },
          data: { telefono_contacto: '22785678', correo_contacto: 'contacto@donpepe.com.ni' },
        }),
      );
    });

    it('solo el representante del comercio puede editarlo', async () => {
      await expect(service.actualizarComercio('c-1', 'u-otro', { nombre_comercio: 'X' })).rejects.toThrow(
        ForbiddenException,
      );
      expect(prismaMock.comercio.update).not.toHaveBeenCalled();
    });

    it('responde 404 si el comercio no existe', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue(null);

      await expect(service.actualizarComercio('c-x', 'u-rep', { nombre_comercio: 'X' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('un comercio rechazado no puede editarse', async () => {
      prismaMock.comercio.findUnique.mockResolvedValue({ id_representante: 'u-rep', estado: 'RECHAZADO' });

      await expect(service.actualizarComercio('c-1', 'u-rep', { nombre_comercio: 'X' })).rejects.toThrow(
        ConflictException,
      );
    });

    it('si el correo de contacto ya lo usa otro comercio responde 409', async () => {
      prismaMock.comercio.update.mockRejectedValue({ code: 'P2002' });

      await expect(
        service.actualizarComercio('c-1', 'u-rep', { correo_contacto: 'otro@comercio.com' }),
      ).rejects.toThrow('El correo de contacto ya está registrado por otro comercio');
    });

    it('rechaza una solicitud sin cambios', async () => {
      await expect(service.actualizarComercio('c-1', 'u-rep', {})).rejects.toThrow(BadRequestException);
      expect(prismaMock.comercio.findUnique).not.toHaveBeenCalled();
    });
  });

  // ============================================================= Establecimiento
  describe('actualizarEstablecimiento', () => {
    it('verifica el acceso y actualiza los datos, validando el municipio', async () => {
      await service.actualizarEstablecimiento('e-1', 'u-enc', {
        direccion: 'Metrocentro, módulo 14',
        latitud: 12.1290,
        longitud: -86.2660,
        id_municipio: 1,
      });

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-enc', ['ACTIVO', 'PENDIENTE_VALIDACION']);
      expect(prismaMock.municipio.findUnique).toHaveBeenCalledWith({ where: { id_municipio: 1 } });
      expect(prismaMock.establecimiento.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id_establecimiento: 'e-1' },
          data: { direccion: 'Metrocentro, módulo 14', latitud: 12.129, longitud: -86.266, id_municipio: 1 },
        }),
      );
    });

    it('exige latitud y longitud juntas', async () => {
      await expect(service.actualizarEstablecimiento('e-1', 'u-enc', { latitud: 12.13 })).rejects.toThrow(
        BadRequestException,
      );
      expect(prismaMock.establecimiento.update).not.toHaveBeenCalled();
    });

    it('rechaza un municipio inexistente', async () => {
      prismaMock.municipio.findUnique.mockResolvedValue(null);

      await expect(service.actualizarEstablecimiento('e-1', 'u-enc', { id_municipio: 99 })).rejects.toThrow(
        BadRequestException,
      );
      expect(prismaMock.establecimiento.update).not.toHaveBeenCalled();
    });

    it('no permite editar un establecimiento ajeno', async () => {
      accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

      await expect(
        service.actualizarEstablecimiento('e-1', 'u-9', { nombre_establecimiento: 'X' }),
      ).rejects.toThrow(ForbiddenException);
      expect(prismaMock.establecimiento.update).not.toHaveBeenCalled();
    });
  });

  // ============================================================= Horarios
  describe('reemplazarHorarios', () => {
    it('reemplaza el horario semanal de forma atómica y lo devuelve ordenado', async () => {
      const r = await service.reemplazarHorarios('e-1', 'u-enc', [
        { dia_semana: 5, hora_apertura: '11:00', hora_cierre: '22:00' },
        { dia_semana: 1, hora_apertura: '11:00', hora_cierre: '21:00' },
      ]);

      expect(prismaMock.horarioEstablecimiento.deleteMany).toHaveBeenCalledWith({
        where: { id_establecimiento: 'e-1' },
      });
      expect(prismaMock.horarioEstablecimiento.createMany).toHaveBeenCalledWith({
        data: [
          {
            id_establecimiento: 'e-1',
            dia_semana: 1,
            hora_apertura: new Date('1970-01-01T11:00:00.000Z'),
            hora_cierre: new Date('1970-01-01T21:00:00.000Z'),
            activo: true,
          },
          {
            id_establecimiento: 'e-1',
            dia_semana: 5,
            hora_apertura: new Date('1970-01-01T11:00:00.000Z'),
            hora_cierre: new Date('1970-01-01T22:00:00.000Z'),
            activo: true,
          },
        ],
      });
      expect(r.horarios.map((h) => h.dia_semana)).toEqual([1, 5]);
      expect(r.dias_cerrados).toEqual([0, 2, 3, 4, 6]);
    });

    it('rechaza días repetidos o un cierre que no es posterior a la apertura', async () => {
      await expect(
        service.reemplazarHorarios('e-1', 'u-enc', [
          { dia_semana: 1, hora_apertura: '11:00', hora_cierre: '15:00' },
          { dia_semana: 1, hora_apertura: '17:00', hora_cierre: '21:00' },
        ]),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.reemplazarHorarios('e-1', 'u-enc', [{ dia_semana: 2, hora_apertura: '21:00', hora_cierre: '11:00' }]),
      ).rejects.toThrow(BadRequestException);

      expect(prismaMock.horarioEstablecimiento.deleteMany).not.toHaveBeenCalled();
    });

    it('no permite cambiar el horario de un establecimiento ajeno', async () => {
      accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

      await expect(
        service.reemplazarHorarios('e-1', 'u-9', [{ dia_semana: 1, hora_apertura: '11:00', hora_cierre: '21:00' }]),
      ).rejects.toThrow(ForbiddenException);
      expect(prismaMock.horarioEstablecimiento.deleteMany).not.toHaveBeenCalled();
    });
  });
});