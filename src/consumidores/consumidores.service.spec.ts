import { Test } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { ConsumidoresService } from './consumidores.service';
import { PrismaService } from '../prisma/prisma.service';

const AHORA = new Date('2026-12-12T20:00:00.000Z');

describe('ConsumidoresService (HU-005)', () => {
  let service: ConsumidoresService;

  const prismaMock: any = {
    categoriaProducto: { findMany: jest.fn() },
    preferenciaCategoria: { findMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    persona: { update: jest.fn() },
    usuario: { update: jest.fn(), findUnique: jest.fn() },
    $transaction: jest.fn((cb: (tx: any) => any) => cb(prismaMock)),
  };

  const categorias = [
    { id_categoria_producto: 1, nombre_categoria: 'Buffet', icono_url: null },
    { id_categoria_producto: 2, nombre_categoria: 'Panadería y Repostería', icono_url: null },
    { id_categoria_producto: 6, nombre_categoria: 'Vegetariano', icono_url: null },
  ];

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.categoriaProducto.findMany.mockResolvedValue(categorias);
    prismaMock.preferenciaCategoria.findMany.mockResolvedValue([{ id_categoria_producto: 2 }]);
    prismaMock.usuario.findUnique.mockResolvedValue({
      id_usuario: 'u-1',
      correo: 'maria.lopez@gmail.com',
      rol: 'CONSUMIDOR',
      direccion_referencia: null,
      persona: { nombre_completo: 'María José López', telefono: '88887777', fecha_nac: null },
    });

    const module = await Test.createTestingModule({
      providers: [ConsumidoresService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();
    service = module.get(ConsumidoresService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ============================================================= Preferencias
  describe('preferencias', () => {
    it('lista las categorías activas marcando las preferidas del consumidor', async () => {
      const r = await service.obtenerPreferencias('u-1');

      expect(prismaMock.categoriaProducto.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { estado: true } }),
      );
      expect(prismaMock.preferenciaCategoria.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id_usuario: 'u-1' } }),
      );
      expect(r).toEqual([
        { id_categoria_producto: 1, nombre_categoria: 'Buffet', icono_url: null, seleccionada: false },
        { id_categoria_producto: 2, nombre_categoria: 'Panadería y Repostería', icono_url: null, seleccionada: true },
        { id_categoria_producto: 6, nombre_categoria: 'Vegetariano', icono_url: null, seleccionada: false },
      ]);
    });

    it('reemplaza el conjunto de preferencias de forma atómica, ignorando duplicados', async () => {
      prismaMock.categoriaProducto.findMany
        .mockResolvedValueOnce([{ id_categoria_producto: 1 }, { id_categoria_producto: 6 }]) // validación
        .mockResolvedValueOnce(categorias); // respuesta
      prismaMock.preferenciaCategoria.findMany.mockResolvedValue([
        { id_categoria_producto: 1 },
        { id_categoria_producto: 6 },
      ]);

      const r = await service.reemplazarPreferencias('u-1', [6, 1, 6]);

      expect(prismaMock.categoriaProducto.findMany).toHaveBeenNthCalledWith(1, {
        where: { id_categoria_producto: { in: [6, 1] }, estado: true },
        select: { id_categoria_producto: true },
      });
      expect(prismaMock.preferenciaCategoria.deleteMany).toHaveBeenCalledWith({ where: { id_usuario: 'u-1' } });
      expect(prismaMock.preferenciaCategoria.createMany).toHaveBeenCalledWith({
        data: [
          { id_usuario: 'u-1', id_categoria_producto: 6 },
          { id_usuario: 'u-1', id_categoria_producto: 1 },
        ],
      });
      expect(r.filter((c) => c.seleccionada).map((c) => c.id_categoria_producto)).toEqual([1, 6]);
    });

    it('una lista vacía borra todas las preferencias (ver todo)', async () => {
      prismaMock.preferenciaCategoria.findMany.mockResolvedValue([]);

      await service.reemplazarPreferencias('u-1', []);

      expect(prismaMock.preferenciaCategoria.deleteMany).toHaveBeenCalledWith({ where: { id_usuario: 'u-1' } });
      expect(prismaMock.preferenciaCategoria.createMany).not.toHaveBeenCalled();
    });

    it('rechaza categorías inexistentes o inactivas sin modificar nada', async () => {
      prismaMock.categoriaProducto.findMany.mockResolvedValueOnce([{ id_categoria_producto: 1 }]);

      await expect(service.reemplazarPreferencias('u-1', [1, 99])).rejects.toThrow(BadRequestException);
      expect(prismaMock.preferenciaCategoria.deleteMany).not.toHaveBeenCalled();
    });
  });

  // ============================================================= Perfil
  describe('actualizarPerfil', () => {
    it('actualiza persona y usuario en una transacción, solo con los campos enviados', async () => {
      const r = await service.actualizarPerfil('u-1', {
        telefono: '88881111',
        fecha_nac: '1998-05-14',
        direccion_referencia: 'Los Robles 2 c. al sur',
      });

      expect(prismaMock.persona.update).toHaveBeenCalledWith({
        where: { id_persona: 'u-1' },
        data: { telefono: '88881111', fecha_nac: new Date('1998-05-14T00:00:00.000Z') },
      });
      expect(prismaMock.usuario.update).toHaveBeenCalledWith({
        where: { id_usuario: 'u-1' },
        data: { direccion_referencia: 'Los Robles 2 c. al sur' },
      });
      expect(r).toMatchObject({ id_usuario: 'u-1', correo: 'maria.lopez@gmail.com' });
    });

    it('si solo cambian datos de la persona no toca la tabla usuario', async () => {
      await service.actualizarPerfil('u-1', { nombre_completo: 'María José López Pérez' });

      expect(prismaMock.persona.update).toHaveBeenCalled();
      expect(prismaMock.usuario.update).not.toHaveBeenCalled();
    });

    it('rechaza una solicitud sin cambios', async () => {
      await expect(service.actualizarPerfil('u-1', {})).rejects.toThrow(BadRequestException);
    });

    it('rechaza una fecha de nacimiento futura', async () => {
      await expect(service.actualizarPerfil('u-1', { fecha_nac: '2030-01-01' })).rejects.toThrow(
        BadRequestException,
      );
      expect(prismaMock.persona.update).not.toHaveBeenCalled();
    });
  });
});