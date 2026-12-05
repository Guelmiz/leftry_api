import { Test } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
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
    publicacion: { findMany: jest.fn() },
    resena: { groupBy: jest.fn() },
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
});