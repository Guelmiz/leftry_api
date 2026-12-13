import { Test } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { NotificacionesService } from './notificaciones.service';
import { PrismaService } from '../prisma/prisma.service';

describe('NotificacionesService', () => {
  let service: NotificacionesService;

  const prismaMock: any = {
    notificacion: { findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
  };

  const notificacion = {
    id_notificacion: 'n-1',
    id_pedido: 'ped-1',
    tipo: 'PEDIDO_ENTREGADO',
    titulo: 'Pedido entregado',
    mensaje: 'Retiraste 2 × Pan de coco en Don Pepe Metrocentro.',
    leida: false,
    fecha_creacion: new Date('2026-12-12T20:00:00.000Z'),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prismaMock.notificacion.findMany.mockResolvedValue([notificacion]);
    prismaMock.notificacion.count.mockResolvedValueOnce(5).mockResolvedValueOnce(2); // total, no leídas
    prismaMock.notificacion.updateMany.mockResolvedValue({ count: 1 });

    const module = await Test.createTestingModule({
      providers: [NotificacionesService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();
    service = module.get(NotificacionesService);
  });

  it('lista solo las notificaciones del usuario, las más recientes primero, con totales', async () => {
    const r = await service.listar('u-1', {});

    expect(prismaMock.notificacion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id_usuario: 'u-1' },
        orderBy: { fecha_creacion: 'desc' },
        skip: 0,
        take: 20,
      }),
    );
    expect(prismaMock.notificacion.count).toHaveBeenNthCalledWith(1, { where: { id_usuario: 'u-1' } });
    expect(prismaMock.notificacion.count).toHaveBeenNthCalledWith(2, { where: { id_usuario: 'u-1', leida: false } });
    expect(r).toEqual({ total: 5, no_leidas: 2, pagina: 1, por_pagina: 20, datos: [notificacion] });
  });

  it('puede filtrar solo las no leídas y paginar', async () => {
    await service.listar('u-1', { solo_no_leidas: true, pagina: 3, por_pagina: 10 });

    const args = prismaMock.notificacion.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ id_usuario: 'u-1', leida: false });
    expect(args.skip).toBe(20);
    expect(args.take).toBe(10);
  });

  it('cuenta las no leídas del usuario', async () => {
    prismaMock.notificacion.count.mockReset().mockResolvedValue(3);

    const r = await service.contarNoLeidas('u-1');

    expect(prismaMock.notificacion.count).toHaveBeenCalledWith({ where: { id_usuario: 'u-1', leida: false } });
    expect(r).toEqual({ no_leidas: 3 });
  });

  it('marca como leída una notificación propia', async () => {
    const r = await service.marcarLeida('n-1', 'u-1');

    expect(prismaMock.notificacion.updateMany).toHaveBeenCalledWith({
      where: { id_notificacion: 'n-1', id_usuario: 'u-1' },
      data: { leida: true },
    });
    expect(r).toEqual({ id_notificacion: 'n-1', leida: true });
  });

  it('una notificación ajena o inexistente responde 404', async () => {
    prismaMock.notificacion.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.marcarLeida('n-ajena', 'u-1')).rejects.toThrow(NotFoundException);
  });

  it('marca todas las no leídas del usuario', async () => {
    prismaMock.notificacion.updateMany.mockResolvedValue({ count: 4 });

    const r = await service.marcarTodas('u-1');

    expect(prismaMock.notificacion.updateMany).toHaveBeenCalledWith({
      where: { id_usuario: 'u-1', leida: false },
      data: { leida: true },
    });
    expect(r).toEqual({ actualizadas: 4 });
  });
});