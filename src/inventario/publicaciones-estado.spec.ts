import { Test } from '@nestjs/testing';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PublicacionesService } from './publicaciones.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from './acceso-establecimiento.service';

const AHORA = new Date('2026-12-07T20:00:00.000Z'); // lunes 14:00 Managua
const FIN = new Date('2026-12-08T02:00:00.000Z');    // 20:00 Managua

describe('PublicacionesService · pausar y reanudar (HU-012)', () => {
  let service: PublicacionesService;

  const prismaMock: any = {
    publicacion: { findUnique: jest.fn(), updateMany: jest.fn() },
    historialPublicacion: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const accesoMock = { verificarGestion: jest.fn() };
  const eventosMock = { emit: jest.fn() };

  const pub = (cambios: Record<string, unknown> = {}) => ({
    id_publicacion: 'pub-1',
    estado: 'ACTIVA',
    cantidad_disponible: 5,
    fin_retiro: FIN,
    producto: { id_establecimiento: 'e-1' },
    ...cambios,
  });

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.publicacion.findUnique.mockResolvedValue(pub());
    prismaMock.publicacion.updateMany.mockResolvedValue({ count: 1 });
    accesoMock.verificarGestion.mockResolvedValue(undefined);

    const module = await Test.createTestingModule({
      providers: [
        PublicacionesService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AccesoEstablecimientoService, useValue: accesoMock },
        { provide: EventEmitter2, useValue: eventosMock },
      ],
    }).compile();
    service = module.get(PublicacionesService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ============================================================= Pausar
  describe('pausar', () => {
    it('verifica el acceso y pasa la publicación de ACTIVA a PAUSADA dejando constancia', async () => {
      const r = await service.pausar('pub-1', 'u-1');

      expect(accesoMock.verificarGestion).toHaveBeenCalledWith('e-1', 'u-1');
      expect(prismaMock.publicacion.updateMany).toHaveBeenCalledWith({
        where: { id_publicacion: 'pub-1', estado: 'ACTIVA' },
        data: { estado: 'PAUSADA' },
      });
      expect(prismaMock.historialPublicacion.create).toHaveBeenCalledWith({
        data: {
          id_publicacion: 'pub-1',
          id_usuario: 'u-1',
          estado_anterior: 'ACTIVA',
          estado_nuevo: 'PAUSADA',
          observacion: 'Pausada por el comercio',
        },
      });
      expect(r).toMatchObject({ id_publicacion: 'pub-1', estado: 'PAUSADA' });
    });

    it('guarda el motivo de la pausa en el historial', async () => {
      await service.pausar('pub-1', 'u-1', 'Se terminó el turno de cocina');

      expect(prismaMock.historialPublicacion.create.mock.calls[0][0].data.observacion).toBe(
        'Pausada: Se terminó el turno de cocina',
      );
    });

    it('solo pausa publicaciones activas', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(pub({ estado: 'AGOTADA' }));

      await expect(service.pausar('pub-1', 'u-1')).rejects.toThrow(ConflictException);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('responde 404 si la publicación no existe', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(null);

      await expect(service.pausar('pub-x', 'u-1')).rejects.toThrow(NotFoundException);
    });

    it('no permite pausar publicaciones de un establecimiento ajeno', async () => {
      accesoMock.verificarGestion.mockRejectedValue(new ForbiddenException());

      await expect(service.pausar('pub-1', 'u-9')).rejects.toThrow(ForbiddenException);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('si la publicación cambió de estado en ese instante responde 409 sin avisar', async () => {
      prismaMock.publicacion.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.pausar('pub-1', 'u-1')).rejects.toThrow(ConflictException);
      expect(eventosMock.emit).not.toHaveBeenCalled();
    });

    it('después de pausar avisa para retirarla del catálogo en vivo', async () => {
      await service.pausar('pub-1', 'u-1');

      expect(eventosMock.emit).toHaveBeenCalledWith('publicacion.stock-cambiado', { id_publicacion: 'pub-1' });
    });
  });

  // ============================================================= Reanudar
  describe('reanudar', () => {
    it('con stock disponible la publicación vuelve a ACTIVA', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(pub({ estado: 'PAUSADA' }));

      const r = await service.reanudar('pub-1', 'u-1');

      expect(prismaMock.publicacion.updateMany).toHaveBeenCalledWith({
        where: { id_publicacion: 'pub-1', estado: 'PAUSADA' },
        data: { estado: 'ACTIVA' },
      });
      expect(prismaMock.historialPublicacion.create.mock.calls[0][0].data).toMatchObject({
        estado_anterior: 'PAUSADA',
        estado_nuevo: 'ACTIVA',
        observacion: 'Reanudada por el comercio',
      });
      expect(r).toMatchObject({ estado: 'ACTIVA' });
      expect(eventosMock.emit).toHaveBeenCalledWith('publicacion.stock-cambiado', { id_publicacion: 'pub-1' });
    });

    it('sin stock disponible la publicación pasa a AGOTADA', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(pub({ estado: 'PAUSADA', cantidad_disponible: 0 }));

      const r = await service.reanudar('pub-1', 'u-1');

      expect(prismaMock.publicacion.updateMany.mock.calls[0][0].data).toEqual({ estado: 'AGOTADA' });
      expect(r).toMatchObject({ estado: 'AGOTADA' });
    });

    it('no reanuda si la ventana de retiro ya terminó', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(
        pub({ estado: 'PAUSADA', fin_retiro: new Date('2026-12-07T19:00:00.000Z') }),
      );

      await expect(service.reanudar('pub-1', 'u-1')).rejects.toThrow(ConflictException);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });

    it('solo reanuda publicaciones pausadas', async () => {
      await expect(service.reanudar('pub-1', 'u-1')).rejects.toThrow(ConflictException);
      expect(prismaMock.publicacion.updateMany).not.toHaveBeenCalled();
    });
  });
});