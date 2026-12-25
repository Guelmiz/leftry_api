import { Test } from '@nestjs/testing';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ExpiracionService } from './expiracion.service';
import { PrismaService } from '../prisma/prisma.service';

const AHORA = new Date('2026-12-08T03:00:00.000Z'); // lunes 21:00 Managua

describe('ExpiracionService (HU-011)', () => {
  let service: ExpiracionService;

  const prismaMock: any = {
    usuario: { findUnique: jest.fn() },
    publicacion: { findMany: jest.fn(), updateMany: jest.fn() },
    historialPublicacion: { create: jest.fn() },
    pedido: { findMany: jest.fn(), updateMany: jest.fn() },
    historialPedido: { createMany: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };
  const eventosMock = { emit: jest.fn() };

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.usuario.findUnique.mockResolvedValue({ id_usuario: 'sys' });
    prismaMock.publicacion.findMany.mockResolvedValue([{ id_publicacion: 'pub-1', estado: 'ACTIVA' }]);
    prismaMock.publicacion.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.pedido.findMany.mockResolvedValue([{ id_pedido: 'ped-1' }, { id_pedido: 'ped-2' }]);
    prismaMock.pedido.updateMany.mockResolvedValue({ count: 2 });

    const module = await Test.createTestingModule({
      providers: [
        ExpiracionService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: EventEmitter2, useValue: eventosMock },
      ],
    }).compile();
    service = module.get(ExpiracionService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('busca las publicaciones vigentes cuya ventana de retiro ya terminó, las más antiguas primero', async () => {
    await service.procesarVencidas();

    expect(prismaMock.publicacion.findMany).toHaveBeenCalledWith({
      where: { estado: { in: ['ACTIVA', 'AGOTADA', 'PAUSADA'] }, fin_retiro: { lte: AHORA } },
      select: { id_publicacion: true, estado: true },
      orderBy: { fin_retiro: 'asc' },
      take: 100,
    });
  });

  it('expira la publicación con una actualización condicionada y lo registra a nombre del sistema', async () => {
    await service.procesarVencidas();

    expect(prismaMock.publicacion.updateMany).toHaveBeenCalledWith({
      where: {
        id_publicacion: 'pub-1',
        estado: { in: ['ACTIVA', 'AGOTADA', 'PAUSADA'] },
        fin_retiro: { lte: AHORA },
      },
      data: { estado: 'EXPIRADA' },
    });
    expect(prismaMock.historialPublicacion.create).toHaveBeenCalledWith({
      data: {
        id_publicacion: 'pub-1',
        id_usuario: 'sys',
        estado_anterior: 'ACTIVA',
        estado_nuevo: 'EXPIRADA',
        observacion: 'Expirada automáticamente al vencer la ventana de retiro',
      },
    });
  });

  it('marca como NO_RETIRADA las reservas pendientes y deja constancia de cada una', async () => {
    const r = await service.procesarVencidas();

    expect(prismaMock.pedido.updateMany).toHaveBeenCalledWith({
      where: { id_pedido: { in: ['ped-1', 'ped-2'] }, estado: 'PENDIENTE_RETIRO' },
      data: { estado: 'NO_RETIRADA' },
    });
    expect(prismaMock.historialPedido.createMany).toHaveBeenCalledWith({
      data: ['ped-1', 'ped-2'].map((id) => ({
        id_pedido: id,
        id_usuario: 'sys',
        estado_anterior: 'PENDIENTE_RETIRO',
        estado_nuevo: 'NO_RETIRADA',
        observacion: 'No retirada dentro de la ventana de retiro',
      })),
    });
    expect(r).toEqual({ expiradas: 1, no_retiradas: 2, errores: 0 });
  });

  it('después de expirar avisa el cambio para retirar la oferta del catálogo en vivo', async () => {
    await service.procesarVencidas();

    expect(eventosMock.emit).toHaveBeenCalledWith('publicacion.stock-cambiado', { id_publicacion: 'pub-1' });
  });

  it('si otro proceso ya la expiró no toca sus reservas ni avisa', async () => {
    prismaMock.publicacion.updateMany.mockResolvedValue({ count: 0 });

    const r = await service.procesarVencidas();

    expect(prismaMock.pedido.findMany).not.toHaveBeenCalled();
    expect(eventosMock.emit).not.toHaveBeenCalled();
    expect(r).toEqual({ expiradas: 0, no_retiradas: 0, errores: 0 });
  });

  it('un error en una publicación no detiene el procesamiento de las demás', async () => {
    prismaMock.publicacion.findMany.mockResolvedValue([
      { id_publicacion: 'pub-1', estado: 'ACTIVA' },
      { id_publicacion: 'pub-2', estado: 'AGOTADA' },
    ]);
    prismaMock.$transaction.mockImplementationOnce(() => Promise.reject(new Error('fallo de BD')));

    const r = await service.procesarVencidas();

    expect(eventosMock.emit).toHaveBeenCalledTimes(1);
    expect(eventosMock.emit).toHaveBeenCalledWith('publicacion.stock-cambiado', { id_publicacion: 'pub-2' });
    expect(r).toEqual({ expiradas: 1, no_retiradas: 2, errores: 1 });
  });

  it('sin el usuario técnico del sistema no procesa nada', async () => {
    prismaMock.usuario.findUnique.mockResolvedValue(null);

    const r = await service.procesarVencidas();

    expect(prismaMock.publicacion.findMany).not.toHaveBeenCalled();
    expect(r).toEqual({ expiradas: 0, no_retiradas: 0, errores: 0 });
  });
});