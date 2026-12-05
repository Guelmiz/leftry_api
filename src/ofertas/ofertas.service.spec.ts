import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { OfertasService } from './ofertas.service';
import { PrismaService } from '../prisma/prisma.service';

const AHORA = new Date('2026-12-07T20:00:00.000Z');
const METROCENTRO = { lat: 12.1286, lng: -86.2655 };

/** Publicación tal como la devuelve Prisma con sus relaciones incluidas */
const publicacion = (id: string, idEst: string, latitud: number, longitud: number) => ({
  id_publicacion: id,
  precio_original: 120,
  precio_oferta: 80,
  cantidad_disponible: 5,
  inicio_retiro: new Date('2026-12-07T23:00:00.000Z'),
  fin_retiro: new Date('2026-12-08T02:00:00.000Z'),
  producto: {
    titulo: `Producto ${id}`,
    imagen_url: null,
    categoria: { id_categoria_producto: 1, nombre_categoria: 'Buffet' },
    establecimiento: {
      id_establecimiento: idEst,
      nombre_establecimiento: `Local ${idEst}`,
      direccion: 'Managua',
      latitud,
      longitud,
    },
  },
});

describe('OfertasService', () => {
  let service: OfertasService;

  const prismaMock: any = {
    publicacion: { findMany: jest.fn(), findUnique: jest.fn() },
    resena: { groupBy: jest.fn(), findMany: jest.fn() },
  };

  beforeEach(async () => {
    jest.useFakeTimers({ now: AHORA, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();

    prismaMock.publicacion.findMany.mockResolvedValue([
      publicacion('A', 'e-A', 12.1286, -86.2655), // Metrocentro
      publicacion('B', 'e-B', 12.1197, -86.2689), // Los Robles, a ~1.06 km
    ]);
    prismaMock.resena.groupBy.mockResolvedValue([]);

    const module = await Test.createTestingModule({
      providers: [OfertasService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();
    service = module.get(OfertasService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('listar (HU-013)', () => {
    it('solo muestra publicaciones ACTIVA, con stock, ventana vigente y de comercios y locales activos', async () => {
      await service.listar({});

      const where = prismaMock.publicacion.findMany.mock.calls[0][0].where;
      expect(where.estado).toBe('ACTIVA');
      expect(where.cantidad_disponible).toEqual({ gt: 0 });
      expect(where.fin_retiro).toEqual({ gt: AHORA });
      expect(where.producto.estado).toBe(true);
      expect(where.producto.establecimiento.estado).toBe('ACTIVO');
      expect(where.producto.establecimiento.comercio).toEqual({ estado: 'ACTIVO' });
    });

    it('arma la tarjeta con precios, porcentaje de ahorro, stock y datos del local', async () => {
      const [tarjeta] = await service.listar({});

      expect(tarjeta).toMatchObject({
        id_publicacion: 'A',
        titulo: 'Producto A',
        precio_original: 120,
        precio_oferta: 80,
        porcentaje_descuento: 33,
        cantidad_disponible: 5,
        establecimiento: { id_establecimiento: 'e-A', nombre_establecimiento: 'Local e-A', latitud: 12.1286 },
      });
    });

    it('con ubicación descarta lo que queda fuera del radio y ordena por distancia', async () => {
      prismaMock.publicacion.findMany.mockResolvedValue([
        publicacion('C', 'e-C', 12.1536, -86.2405), // esquina del cuadrado, a ~3.9 km
        publicacion('B', 'e-B', 12.1197, -86.2689), // ~1.06 km
        publicacion('A', 'e-A', 12.1286, -86.2655), // 0 km
      ]);

      const r = await service.listar({ ...METROCENTRO, radio_km: 3 });

      expect(r.map((t) => t.id_publicacion)).toEqual(['A', 'B']);
      expect(r[0].distancia_km).toBe(0);
      expect(r[1].distancia_km).toBe(1.1);

      const filtro = prismaMock.publicacion.findMany.mock.calls[0][0].where.producto.establecimiento;
      expect(filtro.latitud.gte).toBeCloseTo(12.1286 - 3 / 111.32, 4);
      expect(filtro.latitud.lte).toBeCloseTo(12.1286 + 3 / 111.32, 4);
    });

    it('usa 5 km como radio por defecto cuando se envía la ubicación', async () => {
      await service.listar({ ...METROCENTRO });

      const filtro = prismaMock.publicacion.findMany.mock.calls[0][0].where.producto.establecimiento;
      expect(filtro.latitud.gte).toBeCloseTo(12.1286 - 5 / 111.32, 4);
    });

    it('exige latitud y longitud juntas', async () => {
      await expect(service.listar({ lat: 12.1286 })).rejects.toThrow(BadRequestException);
    });

    it('filtra por categorías', async () => {
      await service.listar({ categoria: [1, 3] });

      const where = prismaMock.publicacion.findMany.mock.calls[0][0].where;
      expect(where.producto.id_categoria_producto).toEqual({ in: [1, 3] });
    });

    it('incluye la calificación promedio calculada solo con reseñas publicadas', async () => {
      prismaMock.resena.groupBy.mockResolvedValue([
        { id_establecimiento: 'e-A', _avg: { calificacion: 4.333 }, _count: { _all: 3 } },
      ]);

      const r = await service.listar({});

      expect(prismaMock.resena.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id_establecimiento: { in: ['e-A', 'e-B'] }, estado: 'PUBLICADA' } }),
      );
      expect(r[0].calificacion).toEqual({ promedio: 4.3, total: 3 });
      expect(r[1].calificacion).toEqual({ promedio: null, total: 0 });
    });

    it('filtra por calificación mínima del comercio', async () => {
      prismaMock.resena.groupBy.mockResolvedValue([
        { id_establecimiento: 'e-A', _avg: { calificacion: 4.5 }, _count: { _all: 2 } },
        { id_establecimiento: 'e-B', _avg: { calificacion: 3.0 }, _count: { _all: 1 } },
      ]);

      const r = await service.listar({ calificacion_min: 4 });

      expect(r.map((t) => t.id_publicacion)).toEqual(['A']);
    });
  });
    // ============================================================= HU-014
  describe('obtenerDetalle (HU-014)', () => {
    /** Publicación con todas las relaciones que usa la vista detallada */
    const detalle = (cambios: Record<string, unknown> = {}, cambiosEst: Record<string, unknown> = {}) => ({
      id_publicacion: 'pub-1',
      estado: 'ACTIVA',
      precio_original: 120,
      precio_oferta: 80,
      cantidad_disponible: 5,
      fecha_elaboracion: new Date('2026-12-07T18:00:00.000Z'),
      inicio_retiro: new Date('2026-12-07T23:00:00.000Z'), // 17:00 Managua
      fin_retiro: new Date('2026-12-08T02:00:00.000Z'),    // 20:00 Managua
      producto: {
        titulo: 'Pan de coco',
        descripcion: 'Paquete de 6 unidades',
        ingredientes: 'Harina de trigo, coco rallado',
        alergenos: ['GLUTEN', 'LACTEOS'],
        imagen_url: null,
        estado: true,
        categoria: { id_categoria_producto: 4, nombre_categoria: 'Panadería y Repostería' },
        establecimiento: {
          id_establecimiento: 'e-A',
          nombre_establecimiento: 'Don Pepe Metrocentro',
          descripcion: null,
          direccion: 'Centro Comercial Metrocentro, módulo 12',
          telefono_contacto: '22785678',
          latitud: 12.1286,
          longitud: -86.2655,
          estado: 'ACTIVO',
          comercio: { nombre_comercio: 'Restaurante Don Pepe', logo_url: null, estado: 'ACTIVO' },
          municipio: { nombre_municipio: 'Managua' },
          horarios: [
            {
              dia_semana: 1,
              hora_apertura: new Date('1970-01-01T11:00:00.000Z'),
              hora_cierre: new Date('1970-01-01T21:00:00.000Z'),
            },
          ],
          ...cambiosEst,
        },
      },
      ...cambios,
    });

    beforeEach(() => {
      prismaMock.publicacion.findUnique.mockResolvedValue(detalle());
      prismaMock.resena.findMany.mockResolvedValue([]);
    });

    it('devuelve el detalle completo, disponible para reservar y con la política de cancelación', async () => {
      const r = await service.obtenerDetalle('pub-1');

      expect(r.disponible_para_reservar).toBe(true);
      expect(r.porcentaje_descuento).toBe(33);
      expect(r.cantidad_disponible).toBe(5);
      expect(r.producto.alergenos).toEqual(['GLUTEN', 'LACTEOS']);
      expect(r.politica_cancelacion.limite_sin_penalizacion).toEqual(new Date('2026-12-07T22:00:00.000Z'));
      expect(r.establecimiento.direccion).toBe('Centro Comercial Metrocentro, módulo 12');
      expect(r.establecimiento.horarios).toEqual([{ dia_semana: 1, hora_apertura: '11:00', hora_cierre: '21:00' }]);
    });

    it('incluye la calificación y las reseñas recientes publicadas, con el autor abreviado', async () => {
      prismaMock.resena.groupBy.mockResolvedValue([
        { id_establecimiento: 'e-A', _avg: { calificacion: 5 }, _count: { _all: 1 } },
      ]);
      prismaMock.resena.findMany.mockResolvedValue([
        {
          id_resena: 'r-1',
          calificacion: 5,
          comentario: 'Muy rico y a buen precio',
          respuesta: null,
          fecha_respuesta: null,
          fecha_creacion: new Date('2026-12-06T20:00:00.000Z'),
          autor: { persona: { nombre_completo: 'María José López' } },
          fotos: [{ url: 'https://ejemplo.com/foto-1.jpg' }],
        },
      ]);

      const r = await service.obtenerDetalle('pub-1');

      expect(prismaMock.resena.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id_establecimiento: 'e-A', estado: 'PUBLICADA' },
          orderBy: { fecha_creacion: 'desc' },
          take: 5,
        }),
      );
      expect(r.calificacion).toEqual({ promedio: 5, total: 1 });
      expect(r.resenas_recientes[0]).toMatchObject({
        calificacion: 5,
        autor: 'María L.',
        fotos: ['https://ejemplo.com/foto-1.jpg'],
      });
    });

    it('una publicación agotada se muestra pero no está disponible para reservar', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(detalle({ estado: 'AGOTADA', cantidad_disponible: 0 }));

      const r = await service.obtenerDetalle('pub-1');

      expect(r.disponible_para_reservar).toBe(false);
    });

    it('si la ventana ya terminó no está disponible para reservar', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(
        detalle({ fin_retiro: new Date('2026-12-07T19:00:00.000Z') }), // 13:00 Managua, antes de "ahora"
      );

      const r = await service.obtenerDetalle('pub-1');

      expect(r.disponible_para_reservar).toBe(false);
    });

    it('responde 404 para publicaciones expiradas o canceladas', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(detalle({ estado: 'EXPIRADA' }));
      await expect(service.obtenerDetalle('pub-1')).rejects.toThrow(NotFoundException);

      prismaMock.publicacion.findUnique.mockResolvedValue(detalle({ estado: 'CANCELADA' }));
      await expect(service.obtenerDetalle('pub-1')).rejects.toThrow(NotFoundException);
    });

    it('responde 404 si el comercio está suspendido', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(
        detalle({}, { comercio: { nombre_comercio: 'Restaurante Don Pepe', logo_url: null, estado: 'SUSPENDIDO' } }),
      );

      await expect(service.obtenerDetalle('pub-1')).rejects.toThrow(NotFoundException);
    });

    it('responde 404 si la publicación no existe', async () => {
      prismaMock.publicacion.findUnique.mockResolvedValue(null);

      await expect(service.obtenerDetalle('pub-x')).rejects.toThrow(NotFoundException);
    });
  });
});