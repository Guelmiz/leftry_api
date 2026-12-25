/**
 * Datos de DEMOSTRACIÓN de Leftry (nombres ficticios).
 * Uso:        npm run seed:demo
 * Regenerar:  npm run demo:reset   (reinicia la base completa)
 * Requiere el seed base (npx prisma db seed). NUNCA ejecutar en producción.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../src/generated/prisma/client';

if (process.env.NODE_ENV === 'production') {
  console.error('✖ seed-demo no puede ejecutarse con NODE_ENV=production');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

// ---------------------------------------------------------------- Parámetros
const CLAVE_DEMO = 'Leftry2026';
const DOMINIO = 'demo.leftry.ni';
const COMISION = 10;
const HORA = 3_600_000;
const ahora = new Date();

type Tx = Prisma.TransactionClient;
type Rol = 'CONSUMIDOR' | 'REPRESENTANTE' | 'ENCARGADO';
type EstadoPub = 'ACTIVA' | 'AGOTADA' | 'PAUSADA' | 'EXPIRADA';
type EstadoPedido = 'PENDIENTE_RETIRO' | 'ENTREGADA' | 'CANCELADA_USUARIO' | 'NO_RETIRADA' | 'EN_INCIDENCIA';
type Alergeno = 'GLUTEN' | 'LACTEOS' | 'MANI' | 'MARISCOS' | 'HUEVO' | 'SOYA' | 'NUECES' | 'OTRO';
/** [estado anterior, estado nuevo, quién, cuándo, observación] */
type Paso = [EstadoPedido, EstadoPedido, string, Date, string];

// ---------------------------------------------------------------- Utilidades de fecha
const enHoras = (h: number) => new Date(ahora.getTime() + h * HORA);

/** Hora local de Managua (UTC-6) en el día relativo indicado: managua(-1, 18) = ayer a las 18:00 */
function managua(dias: number, hora: number, minuto = 0) {
  const local = new Date(ahora.getTime() - 6 * HORA);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dias, hora + 6, minuto));
}

const columnaTime = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00.000Z`);
const correo = (usuario: string) => `${usuario}@${DOMINIO}`;
const imagen = (texto: string) => `https://placehold.co/800x600/2e7d32/ffffff?text=${encodeURIComponent(texto)}`;
const centavos = (n: number) => Math.round(n * 100) / 100;
const comision = (total: number) => Math.round((Math.round(total * 100) * COMISION) / 100) / 100;

// ---------------------------------------------------------------- Constructores
async function crearUsuario(
  tx: Tx,
  hash: string,
  u: { usuario: string; nombre: string; telefono: string; rol: Rol; direccion?: string; suspendidoHasta?: Date },
) {
  const p = await tx.persona.create({
    data: {
      nombre_completo: u.nombre,
      telefono: u.telefono,
      usuario: {
        create: {
          correo: correo(u.usuario),
          contrasena_hash: hash,
          rol: u.rol,
          estado_cuenta: 'ACTIVA',
          acepto_terminos_at: ahora,
          version_terminos: '1.0',
          direccion_referencia: u.direccion ?? null,
          suspendido_hasta: u.suspendidoHasta ?? null,
        },
      },
    },
    select: { id_persona: true },
  });
  return p.id_persona;
}

async function crearComercio(
  tx: Tx,
  c: {
    representante: string;
    categoria: number;
    nombre: string;
    razon: string;
    ruc: string;
    correo: string;
    telefono: string;
    estado: 'ACTIVO' | 'PENDIENTE_VALIDACION';
  },
) {
  const r = await tx.comercio.create({
    data: {
      id_representante: c.representante,
      id_categoria_comercio: c.categoria,
      nombre_comercio: c.nombre,
      razon_social: c.razon,
      ruc: c.ruc,
      correo_contacto: c.correo,
      telefono_contacto: c.telefono,
      logo_url: `https://placehold.co/400x400/2e7d32/ffffff?text=${encodeURIComponent(c.nombre)}`,
      estado: c.estado,
      fecha_cambio_estado: c.estado === 'ACTIVO' ? managua(-30, 10) : null,
    },
    select: { id_comercio: true },
  });
  return r.id_comercio;
}

async function crearLocal(
  tx: Tx,
  l: {
    comercio: string;
    encargado: string;
    municipio: number;
    nombre: string;
    tipo: 'CASA_MATRIZ' | 'SUCURSAL';
    descripcion: string;
    telefono: string;
    direccion: string;
    lat: number;
    lng: number;
    dias: number[];
    abre: string;
    cierra: string;
  },
) {
  const e = await tx.establecimiento.create({
    data: {
      id_comercio: l.comercio,
      id_encargado: l.encargado,
      id_municipio: l.municipio,
      nombre_establecimiento: l.nombre,
      tipo_sede: l.tipo,
      descripcion: l.descripcion,
      telefono_contacto: l.telefono,
      portada_url: imagen(l.nombre),
      direccion: l.direccion,
      latitud: l.lat,
      longitud: l.lng,
      horarios: {
        create: l.dias.map((d) => ({
          dia_semana: d,
          hora_apertura: columnaTime(l.abre),
          hora_cierre: columnaTime(l.cierra),
        })),
      },
    },
    select: { id_establecimiento: true },
  });
  return e.id_establecimiento;
}

interface Oferta {
  id: string;
  fin: Date;
  precio: number;
}

/** Crea el producto y su publicación, con el historial de estados coherente */
async function crearOferta(
  tx: Tx,
  o: {
    local: string;
    autor: string;
    categoria: number;
    titulo: string;
    descripcion: string;
    ingredientes?: string;
    alergenos?: Alergeno[];
    original: number;
    oferta: number;
    inicial: number;
    disponible: number;
    elaboracion: Date;
    creacion: Date;
    inicio: Date;
    fin: Date;
    estado: EstadoPub;
    cambio?: { por: string; fecha: Date; observacion: string };
  },
): Promise<Oferta> {
  const producto = await tx.producto.create({
    data: {
      id_establecimiento: o.local,
      id_categoria_producto: o.categoria,
      titulo: o.titulo,
      descripcion: o.descripcion,
      ingredientes: o.ingredientes ?? null,
      alergenos: o.alergenos ?? [],
      imagen_url: imagen(o.titulo),
    },
    select: { id_producto: true },
  });

  const historial: Prisma.HistorialPublicacionUncheckedCreateWithoutPublicacionInput[] = [
    { id_usuario: o.autor, estado_anterior: null, estado_nuevo: 'ACTIVA', fecha: o.creacion, observacion: 'Publicación creada' },
  ];
  if (o.estado !== 'ACTIVA' && o.cambio) {
    historial.push({
      id_usuario: o.cambio.por,
      estado_anterior: 'ACTIVA',
      estado_nuevo: o.estado,
      fecha: o.cambio.fecha,
      observacion: o.cambio.observacion,
    });
  }

  const pub = await tx.publicacion.create({
    data: {
      id_producto: producto.id_producto,
      precio_original: o.original,
      precio_oferta: o.oferta,
      cantidad_inicial: o.inicial,
      cantidad_disponible: o.disponible,
      fecha_elaboracion: o.elaboracion,
      inicio_retiro: o.inicio,
      fin_retiro: o.fin,
      estado: o.estado,
      fecha_creacion: o.creacion,
      historial: { create: historial },
    },
    select: { id_publicacion: true },
  });
  return { id: pub.id_publicacion, fin: o.fin, precio: o.oferta };
}

/** Crea el pedido con su ticket (PIN), su historial y, si se entregó, la comisión */
async function crearPedido(
  tx: Tx,
  p: {
    consumidor: string;
    oferta: Oferta;
    cantidad: number;
    estado: EstadoPedido;
    emitido: Date;
    pin: string;
    canje?: Date;
    motivo?: string;
    tardia?: boolean;
    pasos?: Paso[];
  },
) {
  const total = centavos(p.oferta.precio * p.cantidad);
  const entregado = p.canje !== undefined;

  const r = await tx.pedido.create({
    data: {
      id_usuario: p.consumidor,
      id_publicacion: p.oferta.id,
      cantidad: p.cantidad,
      precio_unitario: p.oferta.precio,
      total,
      emitido: p.emitido,
      estado: p.estado,
      motivo_cancelacion: p.motivo ?? null,
      cancelacion_tardia: p.tardia ?? false,
      porcentaje_comision: entregado ? COMISION : null,
      monto_comision: entregado ? comision(total) : null,
      ticket: {
        create: {
          codigo: p.pin,
          fecha_emision: p.emitido,
          fecha_vencimiento: p.oferta.fin,
          fecha_canje: p.canje ?? null,
        },
      },
      historial: {
        create: [
          {
            id_usuario: p.consumidor,
            estado_anterior: null,
            estado_nuevo: 'PENDIENTE_RETIRO',
            fecha: p.emitido,
            observacion: 'Reserva creada',
          },
          ...(p.pasos ?? []).map(([anterior, nuevo, por, fecha, observacion]) => ({
            id_usuario: por,
            estado_anterior: anterior,
            estado_nuevo: nuevo,
            fecha,
            observacion,
          })),
        ],
      },
    },
    select: { id_pedido: true },
  });
  return r.id_pedido;
}

// ---------------------------------------------------------------- Datos
async function main() {
  const yaExiste = await prisma.usuario.findUnique({ where: { correo: correo('roberto.castillo') } });
  if (yaExiste) {
    console.log('ℹ Los datos de demostración ya existen. Para regenerarlos: npm run demo:reset');
    return;
  }

  // Referencias del seed base
  const admin = await prisma.usuario.findUnique({
    where: { correo: (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase() },
    select: { id_usuario: true },
  });
  const sistema = await prisma.usuario.findUnique({
    where: { correo: 'sistema@leftry.local' },
    select: { id_usuario: true },
  });
  if (!admin || !sistema) throw new Error('Falta el seed base: ejecute primero "npx prisma db seed"');

  const municipio =
    (await prisma.municipio.findFirst({ where: { nombre_municipio: 'Managua' }, select: { id_municipio: true } })) ??
    (await prisma.municipio.findFirst({ select: { id_municipio: true } }));
  if (!municipio) throw new Error('No hay municipios: ejecute primero "npx prisma db seed"');

  const catProducto = async (nombre: string) => {
    const c = await prisma.categoriaProducto.findUnique({ where: { nombre_categoria: nombre } });
    if (!c) throw new Error(`Falta la categoría de producto "${nombre}" del seed base`);
    return c.id_categoria_producto;
  };
  const catComercio = async (nombre: string) => {
    const c = await prisma.categoriaComercio.findUnique({ where: { nombre_categoria: nombre } });
    if (!c) throw new Error(`Falta la categoría de comercio "${nombre}" del seed base`);
    return c.id_categoria_comercio;
  };

  const CAT = {
    buffet: await catProducto('Buffet'),
    panaderia: await catProducto('Panadería y Repostería'),
    platos: await catProducto('Platos Preparados'),
    cafeteria: await catProducto('Cafetería'),
    bebidas: await catProducto('Bebidas'),
    vegetariano: await catProducto('Vegetariano'),
    hotel: await catComercio('Hotel'),
    restaurante: await catComercio('Restaurante'),
    cafeteriaComercio: await catComercio('Cafetería'),
  };

  const catIncidencia = await prisma.categoriaIncidencia.findFirst({
    where: { origen: 'CONSUMIDOR', estado: true },
    orderBy: { id_categoria_incidencia: 'asc' },
  });
  if (!catIncidencia) throw new Error('Falta una categoría de incidencia de origen CONSUMIDOR en el seed base');

  const hash = await bcrypt.hash(CLAVE_DEMO, 12);
  const ADMIN = admin.id_usuario;
  const SISTEMA = sistema.id_usuario;
  const MUNI = municipio.id_municipio;
  const TODOS = [0, 1, 2, 3, 4, 5, 6];
  const LUNES_A_SABADO = [1, 2, 3, 4, 5, 6];

  await prisma.$transaction(
    async (tx) => {
      // ============================================================= Usuarios
      const maria = await crearUsuario(tx, hash, {
        usuario: 'maria.lopez', nombre: 'María Fernanda López', telefono: '88881111', rol: 'CONSUMIDOR',
        direccion: 'Bolonia, de la Clínica Tiscapa 1 c. al sur',
      });
      const jose = await crearUsuario(tx, hash, {
        usuario: 'jose.ruiz', nombre: 'José Antonio Ruiz', telefono: '88882222', rol: 'CONSUMIDOR',
      });
      const karla = await crearUsuario(tx, hash, {
        usuario: 'karla.espinoza', nombre: 'Karla Espinoza Mairena', telefono: '88883333', rol: 'CONSUMIDOR',
      });
      const pedro = await crearUsuario(tx, hash, {
        usuario: 'pedro.sanchez', nombre: 'Pedro Sánchez Téllez', telefono: '88884444', rol: 'CONSUMIDOR',
        suspendidoHasta: enHoras(5 * 24),
      });

      const roberto = await crearUsuario(tx, hash, {
        usuario: 'roberto.castillo', nombre: 'Roberto Castillo Arana', telefono: '88885001', rol: 'REPRESENTANTE',
      });
      const lucia = await crearUsuario(tx, hash, {
        usuario: 'lucia.mena', nombre: 'Lucía Mena Rocha', telefono: '88885002', rol: 'ENCARGADO',
      });
      const sofia = await crearUsuario(tx, hash, {
        usuario: 'sofia.martinez', nombre: 'Sofía Martínez Guevara', telefono: '88886001', rol: 'REPRESENTANTE',
      });
      const diego = await crearUsuario(tx, hash, {
        usuario: 'diego.perez', nombre: 'Diego Pérez Soza', telefono: '88886002', rol: 'ENCARGADO',
      });
      const andres = await crearUsuario(tx, hash, {
        usuario: 'andres.rivas', nombre: 'Andrés Rivas Collado', telefono: '88887001', rol: 'REPRESENTANTE',
      });
      const elena = await crearUsuario(tx, hash, {
        usuario: 'elena.gomez', nombre: 'Elena Gómez Barrios', telefono: '88888001', rol: 'REPRESENTANTE',
      });

      // ============================================================= Comercios y locales
      const brisas = await crearComercio(tx, {
        representante: roberto, categoria: CAT.hotel, nombre: 'Hotel Brisas del Lago',
        razon: 'Inversiones Brisas del Lago, S.A.', ruc: 'J0310000000101',
        correo: 'contacto@brisasdellago.demo.ni', telefono: '22501001', estado: 'ACTIVO',
      });
      const fogon = await crearComercio(tx, {
        representante: sofia, categoria: CAT.restaurante, nombre: 'El Fogón Nica',
        razon: 'Restaurantes El Fogón, S.A.', ruc: 'J0310000000202',
        correo: 'contacto@elfogonnica.demo.ni', telefono: '22502002', estado: 'ACTIVO',
      });
      const grano = await crearComercio(tx, {
        representante: andres, categoria: CAT.cafeteriaComercio, nombre: 'Cafetería Grano de Oro',
        razon: 'Grano de Oro Café, S.A.', ruc: 'J0310000000303',
        correo: 'contacto@granodeoro.demo.ni', telefono: '22503003', estado: 'ACTIVO',
      });
      const espiga = await crearComercio(tx, {
        representante: elena, categoria: CAT.cafeteriaComercio, nombre: 'Panadería La Espiga',
        razon: 'Panificadora La Espiga, S.A.', ruc: 'J0310000000404',
        correo: 'contacto@laespiga.demo.ni', telefono: '22504004', estado: 'PENDIENTE_VALIDACION',
      });

      const localBrisas = await crearLocal(tx, {
        comercio: brisas, encargado: lucia, municipio: MUNI, nombre: 'Brisas del Lago — Bolonia',
        tipo: 'CASA_MATRIZ', descripcion: 'Restaurante del hotel: buffet, repostería y platos a la carta.',
        telefono: '22501010', direccion: 'Bolonia, de la rotonda El Güegüense 2 c. al lago',
        lat: 12.1455, lng: -86.2832, dias: TODOS, abre: '06:00', cierra: '22:00',
      });
      const fogonCentro = await crearLocal(tx, {
        comercio: fogon, encargado: sofia, municipio: MUNI, nombre: 'El Fogón Nica — Centro',
        tipo: 'CASA_MATRIZ', descripcion: 'Comida típica nicaragüense en el área de comidas.',
        telefono: '22502020', direccion: 'Metrocentro, área de comidas, módulo 8',
        lat: 12.1286, lng: -86.2655, dias: TODOS, abre: '11:00', cierra: '21:00',
      });
      const fogonGalerias = await crearLocal(tx, {
        comercio: fogon, encargado: diego, municipio: MUNI, nombre: 'El Fogón Nica — Galerías',
        tipo: 'SUCURSAL', descripcion: 'Sucursal con asados y platos típicos.',
        telefono: '22502030', direccion: 'Galerías Santo Domingo, segundo nivel, módulo 214',
        lat: 12.1032, lng: -86.249, dias: TODOS, abre: '10:00', cierra: '22:00',
      });
      const localGrano = await crearLocal(tx, {
        comercio: grano, encargado: andres, municipio: MUNI, nombre: 'Grano de Oro — Plaza España',
        tipo: 'CASA_MATRIZ', descripcion: 'Café de altura nicaragüense y repostería artesanal.',
        telefono: '22503030', direccion: 'Plaza España, de la rotonda 1 c. al oeste',
        lat: 12.1338, lng: -86.2805, dias: LUNES_A_SABADO, abre: '07:00', cierra: '20:00',
      });
      await crearLocal(tx, {
        comercio: espiga, encargado: elena, municipio: MUNI, nombre: 'La Espiga — Los Robles',
        tipo: 'CASA_MATRIZ', descripcion: 'Panadería artesanal (pendiente de aprobación).',
        telefono: '22504040', direccion: 'Los Robles, del Hotel Seminole 1 c. al sur',
        lat: 12.1205, lng: -86.265, dias: LUNES_A_SABADO, abre: '06:00', cierra: '18:00',
      });

      // ============================================================= Ofertas
      // --- Hotel Brisas del Lago
      const buffet = await crearOferta(tx, {
        local: localBrisas, autor: lucia, categoria: CAT.buffet, titulo: 'Buffet de desayuno continental',
        descripcion: 'Porción para llevar: huevos, frutas, panes, embutidos y jugo natural.',
        ingredientes: 'Huevo, pan, frutas de temporada, jamón, queso', alergenos: ['HUEVO', 'GLUTEN', 'LACTEOS'],
        original: 450, oferta: 180, inicial: 15, disponible: 14,
        elaboracion: enHoras(-2), creacion: enHoras(-1), inicio: enHoras(1), fin: enHoras(5), estado: 'ACTIVA',
      });
      const reposteriaAyer = await crearOferta(tx, {
        local: localBrisas, autor: lucia, categoria: CAT.panaderia, titulo: 'Selección de repostería del día',
        descripcion: 'Caja con 4 piezas surtidas: croissant, danés, muffin y brownie.',
        alergenos: ['GLUTEN', 'HUEVO', 'LACTEOS'],
        original: 250, oferta: 100, inicial: 6, disponible: 4,
        elaboracion: managua(-1, 6), creacion: managua(-1, 15), inicio: managua(-1, 17), fin: managua(-1, 20),
        estado: 'EXPIRADA',
        cambio: { por: SISTEMA, fecha: managua(-1, 20), observacion: 'Expirada automáticamente al vencer la ventana de retiro' },
      });
      await crearOferta(tx, {
        local: localBrisas, autor: lucia, categoria: CAT.vegetariano, titulo: 'Canasta de frutas tropicales',
        descripcion: 'Piña, papaya, mango y sandía picados, listos para consumir.',
        original: 180, oferta: 80, inicial: 8, disponible: 8,
        elaboracion: enHoras(-3), creacion: enHoras(-1), inicio: enHoras(2), fin: enHoras(6), estado: 'PAUSADA',
        cambio: { por: lucia, fecha: enHoras(-0.5), observacion: 'Pausada: revisión de calidad del lote' },
      });

      // --- El Fogón Nica — Centro
      const gallopinto = await crearOferta(tx, {
        local: fogonCentro, autor: sofia, categoria: CAT.platos, titulo: 'Bandeja de gallo pinto con carne asada',
        descripcion: 'Gallo pinto, carne asada, maduro frito, queso frito y tortilla.',
        ingredientes: 'Arroz, frijoles, carne de res, plátano, queso, maíz', alergenos: ['LACTEOS'],
        original: 220, oferta: 120, inicial: 10, disponible: 8,
        elaboracion: enHoras(-2), creacion: enHoras(-1.5), inicio: enHoras(1), fin: enHoras(4), estado: 'ACTIVA',
      });
      const sopa = await crearOferta(tx, {
        local: fogonCentro, autor: sofia, categoria: CAT.platos, titulo: 'Sopa de albóndigas',
        descripcion: 'Sopa tradicional con albóndigas de pollo y verduras.',
        alergenos: ['HUEVO'],
        original: 160, oferta: 90, inicial: 5, disponible: 4,
        elaboracion: managua(-3, 11), creacion: managua(-3, 15), inicio: managua(-3, 17), fin: managua(-3, 20),
        estado: 'EXPIRADA',
        cambio: { por: SISTEMA, fecha: managua(-3, 20), observacion: 'Expirada automáticamente al vencer la ventana de retiro' },
      });
      const fresco = await crearOferta(tx, {
        local: fogonCentro, autor: sofia, categoria: CAT.bebidas, titulo: 'Fresco de cacao (litro)',
        descripcion: 'Fresco de cacao preparado hoy, endulzado con azúcar de caña.',
        alergenos: ['LACTEOS'],
        original: 70, oferta: 35, inicial: 4, disponible: 0,
        elaboracion: enHoras(-3), creacion: enHoras(-1), inicio: enHoras(1), fin: enHoras(4), estado: 'AGOTADA',
        cambio: { por: jose, fecha: enHoras(-0.5), observacion: 'Agotada por reservas' },
      });

      // --- El Fogón Nica — Galerías
      const vigoron = await crearOferta(tx, {
        local: fogonGalerias, autor: diego, categoria: CAT.platos, titulo: 'Vigorón tradicional',
        descripcion: 'Yuca cocida, chicharrón y ensalada de repollo sobre hoja de chagüite.',
        original: 150, oferta: 75, inicial: 6, disponible: 6,
        elaboracion: enHoras(-2.5), creacion: enHoras(-2.2), inicio: enHoras(0.5), fin: enHoras(3.5), estado: 'ACTIVA',
      });
      const enchiladas = await crearOferta(tx, {
        local: fogonGalerias, autor: diego, categoria: CAT.platos, titulo: 'Enchiladas nicas',
        descripcion: 'Dos enchiladas de arroz y carne con ensalada.',
        alergenos: ['GLUTEN'],
        original: 140, oferta: 70, inicial: 5, disponible: 3,
        elaboracion: managua(-1, 9), creacion: managua(-1, 10), inicio: managua(-1, 12), fin: managua(-1, 15),
        estado: 'EXPIRADA',
        cambio: { por: SISTEMA, fecha: managua(-1, 15), observacion: 'Expirada automáticamente al vencer la ventana de retiro' },
      });
      const pollo = await crearOferta(tx, {
        local: fogonGalerias, autor: diego, categoria: CAT.platos, titulo: 'Pollo asado con tajadas',
        descripcion: 'Cuarto de pollo asado al carbón con tajadas y chilero.',
        original: 200, oferta: 110, inicial: 8, disponible: 7,
        elaboracion: managua(-6, 9), creacion: managua(-6, 10), inicio: managua(-6, 12), fin: managua(-6, 15),
        estado: 'EXPIRADA',
        cambio: { por: SISTEMA, fecha: managua(-6, 15), observacion: 'Expirada automáticamente al vencer la ventana de retiro' },
      });

      // --- Cafetería Grano de Oro
      const croissants = await crearOferta(tx, {
        local: localGrano, autor: andres, categoria: CAT.panaderia, titulo: 'Croissants de mantequilla (2 unidades)',
        descripcion: 'Croissants horneados esta mañana, ideales para el desayuno de mañana.',
        alergenos: ['GLUTEN', 'LACTEOS', 'HUEVO'],
        original: 120, oferta: 60, inicial: 10, disponible: 8,
        elaboracion: enHoras(-1), creacion: ahora, inicio: managua(1, 16), fin: managua(1, 19), estado: 'ACTIVA',
      });
      const pie = await crearOferta(tx, {
        local: localGrano, autor: andres, categoria: CAT.panaderia, titulo: 'Pie de limón (porción)',
        descripcion: 'Porción de pie de limón con merengue.',
        alergenos: ['GLUTEN', 'LACTEOS', 'HUEVO'],
        original: 90, oferta: 45, inicial: 6, disponible: 5,
        elaboracion: enHoras(-8), creacion: enHoras(-6), inicio: enHoras(-4), fin: enHoras(-1), estado: 'EXPIRADA',
        cambio: { por: SISTEMA, fecha: enHoras(-1), observacion: 'Expirada automáticamente al vencer la ventana de retiro' },
      });
      await crearOferta(tx, {
        local: localGrano, autor: andres, categoria: CAT.cafeteria, titulo: 'Café de altura Jinotega (250 g)',
        descripcion: 'Café molido de lotes con empaque próximo a vencer, en perfecto estado.',
        original: 280, oferta: 150, inicial: 12, disponible: 12,
        elaboracion: enHoras(-24), creacion: enHoras(-1), inicio: enHoras(1), fin: enHoras(6), estado: 'ACTIVA',
      });

      // ============================================================= Pedidos
      const entrega = (por: string, fecha: Date): Paso => ['PENDIENTE_RETIRO', 'ENTREGADA', por, fecha, 'Entrega confirmada con PIN'];

      // Pendientes de retiro (PIN conocidos para probar la HU-019)
      const pedidoMaria = await crearPedido(tx, {
        consumidor: maria, oferta: gallopinto, cantidad: 2, estado: 'PENDIENTE_RETIRO', emitido: enHoras(-0.3), pin: 'DEMO23',
      });
      const pedidoJose = await crearPedido(tx, {
        consumidor: jose, oferta: buffet, cantidad: 1, estado: 'PENDIENTE_RETIRO', emitido: enHoras(-0.25), pin: 'LEFT42',
      });
      await crearPedido(tx, {
        consumidor: karla, oferta: croissants, cantidad: 2, estado: 'PENDIENTE_RETIRO', emitido: enHoras(-0.1), pin: 'CAFE77',
      });
      await crearPedido(tx, {
        consumidor: jose, oferta: fresco, cantidad: 4, estado: 'PENDIENTE_RETIRO', emitido: enHoras(-0.5), pin: 'NICA88',
      });

      // Entregados (cuentan para el resumen mensual con comisión, HU-010)
      const pedidoReposteria = await crearPedido(tx, {
        consumidor: jose, oferta: reposteriaAyer, cantidad: 2, estado: 'ENTREGADA', emitido: managua(-1, 16), pin: 'HIST01',
        canje: managua(-1, 18, 30), pasos: [entrega(lucia, managua(-1, 18, 30))],
      });
      await crearPedido(tx, {
        consumidor: maria, oferta: sopa, cantidad: 1, estado: 'ENTREGADA', emitido: managua(-3, 16), pin: 'HIST02',
        canje: managua(-3, 17, 45), pasos: [entrega(sofia, managua(-3, 17, 45))],
      });

      // Cancelado tarde (menos de 1 h antes del inicio del retiro, HU-017): el stock ya se devolvió
      await crearPedido(tx, {
        consumidor: karla, oferta: vigoron, cantidad: 2, estado: 'CANCELADA_USUARIO', emitido: enHoras(-2), pin: 'HIST03',
        motivo: 'Me surgió un imprevisto en el trabajo', tardia: true,
        pasos: [['PENDIENTE_RETIRO', 'CANCELADA_USUARIO', karla, enHoras(-0.2), 'Cancelación tardía (menos de 1 hora antes del inicio del retiro)']],
      });

      // No retirado (HU-011)
      await crearPedido(tx, {
        consumidor: jose, oferta: enchiladas, cantidad: 2, estado: 'NO_RETIRADA', emitido: managua(-1, 11), pin: 'HIST04',
        pasos: [['PENDIENTE_RETIRO', 'NO_RETIRADA', SISTEMA, managua(-1, 15), 'No retirada dentro de la ventana de retiro']],
      });

      // En incidencia abierta (HU-020): entregado hace 2 h
      const pedidoPie = await crearPedido(tx, {
        consumidor: karla, oferta: pie, cantidad: 1, estado: 'EN_INCIDENCIA', emitido: enHoras(-5), pin: 'HIST05',
        canje: enHoras(-2),
        pasos: [
          entrega(andres, enHoras(-2)),
          ['ENTREGADA', 'EN_INCIDENCIA', karla, enHoras(-1), `Incidencia reportada: ${catIncidencia.nombre_categoria}`],
        ],
      });

      // Con incidencia ya resuelta sin penalización (HU-023): volvió a ENTREGADA
      const pedidoPollo = await crearPedido(tx, {
        consumidor: maria, oferta: pollo, cantidad: 1, estado: 'ENTREGADA', emitido: managua(-6, 11), pin: 'HIST06',
        canje: managua(-6, 13),
        pasos: [
          entrega(diego, managua(-6, 13)),
          ['ENTREGADA', 'EN_INCIDENCIA', maria, managua(-6, 15), `Incidencia reportada: ${catIncidencia.nombre_categoria}`],
          ['EN_INCIDENCIA', 'ENTREGADA', ADMIN, managua(-5, 10), 'Incidencia resuelta: SIN_PENALIZACION'],
        ],
      });

      // ============================================================= Incidencias
      await tx.incidencia.create({
        data: {
          id_pedido: pedidoPie, id_categoria_incidencia: catIncidencia.id_categoria_incidencia, id_reportado_por: karla,
          descripcion: 'La crema del pie estaba cortada y tenía un sabor ácido fuera de lo normal.',
          evidencia_url: imagen('Evidencia: pie de limón'), estado: 'ABIERTA', fecha_creacion: enHoras(-1),
        },
      });
      await tx.incidencia.create({
        data: {
          id_pedido: pedidoPollo, id_categoria_incidencia: catIncidencia.id_categoria_incidencia, id_reportado_por: maria,
          descripcion: 'La porción de pollo parecía más pequeña de lo anunciado.',
          estado: 'CERRADA', resultado: 'SIN_PENALIZACION', id_resuelto_por: ADMIN,
          notas_auditoria: 'Se verificó con el encargado: la porción corresponde a la publicada (un cuarto de pollo).',
          fecha_creacion: managua(-6, 15), fecha_resolucion: managua(-5, 10),
        },
      });

      // ============================================================= Reseñas
      await tx.resena.create({
        data: {
          id_usuario: maria, id_establecimiento: fogonCentro, calificacion: 5,
          comentario: 'La sopa estaba deliciosa y a muy buen precio. ¡Excelente iniciativa contra el desperdicio!',
          respuesta: '¡Gracias, María! Te esperamos pronto.', fecha_respuesta: managua(-2, 9),
          fecha_creacion: managua(-3, 19),
        },
      });
      await tx.resena.create({
        data: {
          id_usuario: jose, id_establecimiento: localBrisas, calificacion: 4,
          comentario: 'Buena repostería y atención rápida al retirar.', fecha_creacion: managua(-1, 19),
        },
      });
      await tx.resena.create({
        data: {
          id_usuario: maria, id_establecimiento: fogonGalerias, calificacion: 4,
          comentario: 'Rico pollo asado, aunque la porción podría ser mayor.', fecha_creacion: managua(-5, 12),
        },
      });
      const resenaKarla = await tx.resena.create({
        data: {
          id_usuario: karla, id_establecimiento: localGrano, calificacion: 2,
          comentario: 'El pie no estaba en buen estado. Espero que mejoren.', fecha_creacion: enHoras(-0.8),
        },
        select: { id_resena: true },
      });
      await tx.reporteResena.create({
        data: {
          id_resena: resenaKarla.id_resena, id_usuario: andres, motivo: 'INFORMACION_FALSA',
          descripcion: 'La incidencia de este pedido aún está en revisión.',
        },
      });

      // ============================================================= Preferencias y notificaciones
      await tx.preferenciaCategoria.createMany({
        data: [
          { id_usuario: maria, id_categoria_producto: CAT.panaderia },
          { id_usuario: maria, id_categoria_producto: CAT.vegetariano },
        ],
      });
      await tx.notificacion.createMany({
        data: [
          {
            id_usuario: sofia, id_pedido: pedidoMaria, tipo: 'NUEVO_PEDIDO', titulo: 'Nueva reserva',
            mensaje: 'María Fernanda López reservó 2 × Bandeja de gallo pinto con carne asada (C$ 240.00)',
            fecha_creacion: enHoras(-0.3),
          },
          {
            id_usuario: lucia, id_pedido: pedidoJose, tipo: 'NUEVO_PEDIDO', titulo: 'Nueva reserva',
            mensaje: 'José Antonio Ruiz reservó 1 × Buffet de desayuno continental (C$ 180.00)',
            fecha_creacion: enHoras(-0.25),
          },
          {
            id_usuario: jose, id_pedido: pedidoReposteria, tipo: 'PEDIDO_ENTREGADO', titulo: 'Pedido entregado',
            mensaje: 'Retiraste 2 × Selección de repostería del día en Brisas del Lago — Bolonia. ¡Gracias por ayudar a reducir el desperdicio de alimentos!',
            leida: true, fecha_creacion: managua(-1, 18, 30),
          },
          {
            id_usuario: maria, tipo: 'RESENA_RESPONDIDA', titulo: 'Respondieron tu reseña',
            mensaje: 'El Fogón Nica — Centro respondió a tu reseña.', fecha_creacion: managua(-2, 9),
          },
          {
            id_usuario: pedro, tipo: 'CUENTA_SUSPENDIDA', titulo: 'Reservas suspendidas temporalmente',
            mensaje: 'Acumulaste 3 cancelaciones tardías en los últimos 30 días. No podrás realizar nuevas reservas durante 7 días.',
            fecha_creacion: enHoras(-48),
          },
        ],
      });
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  console.log(`
✔ Datos de demostración creados. Contraseña de todos los usuarios demo: ${CLAVE_DEMO}

  CONSUMIDORES      maria.lopez · jose.ruiz · karla.espinoza · pedro.sanchez (reservas suspendidas)
  REPRESENTANTES    roberto.castillo (Brisas) · sofia.martinez (Fogón, también encarga Centro)
                    andres.rivas (Grano de Oro) · elena.gomez (La Espiga, pendiente de aprobación)
  ENCARGADOS        lucia.mena (Brisas — Bolonia) · diego.perez (Fogón — Galerías)
  Dominio de todos los correos: @${DOMINIO}

  PIN pendientes:   DEMO23 (Fogón Centro) · LEFT42 (Brisas) · NICA88 (Fogón Centro) · CAFE77 (Grano de Oro, mañana)
`);
}

main()
  .catch((e) => {
    console.error('✖ Error al crear los datos de demostración:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());