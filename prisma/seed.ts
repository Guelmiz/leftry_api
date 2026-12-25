import 'dotenv/config';
import { hash } from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { randomBytes } from 'node:crypto';
import { SISTEMA_EMAIL } from '../src/common/utils/sistema';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const categoriasProducto = [
    { nombre_categoria: 'Buffet', descripcion: 'Porciones de buffet y bandejas' },
    { nombre_categoria: 'Panadería y Repostería', descripcion: 'Pan, pasteles y postres' },
    { nombre_categoria: 'Platos Preparados', descripcion: 'Platos fuertes y comidas listas' },
    { nombre_categoria: 'Cafetería', descripcion: 'Bocadillos y productos de cafetería' },
    { nombre_categoria: 'Bebidas', descripcion: 'Jugos, refrescos y bebidas preparadas' },
    { nombre_categoria: 'Vegetariano', descripcion: 'Opciones sin carne' },
  ];
  for (const c of categoriasProducto) {
    await prisma.categoriaProducto.upsert({
      where: { nombre_categoria: c.nombre_categoria },
      update: {},
      create: c,
    });
  }

  // ---------------- Categorías de comercio
  for (const nombre of ['Hotel', 'Restaurante', 'Cafetería']) {
    await prisma.categoriaComercio.upsert({
      where: { nombre_categoria: nombre },
      update: {},
      create: { nombre_categoria: nombre },
    });
  }

  // ---------------- Motivos de incidencia según el rol 
  const categoriasIncidencia = [
    { nombre_categoria: 'Desacuerdo en el pago', origen: 'COMERCIO', prioridad: 'ALTA' },
    { nombre_categoria: 'Retiro incompleto', origen: 'COMERCIO', prioridad: 'MEDIA' },
    { nombre_categoria: 'Consumidor no se presentó', origen: 'COMERCIO', prioridad: 'BAJA' },
    { nombre_categoria: 'Producto no conforme', origen: 'CONSUMIDOR', prioridad: 'ALTA' },
    { nombre_categoria: 'Local cerrado', origen: 'CONSUMIDOR', prioridad: 'ALTA' },
    { nombre_categoria: 'Cantidad distinta a la reservada', origen: 'CONSUMIDOR', prioridad: 'MEDIA' },
  ] as const;
  for (const c of categoriasIncidencia) {
    await prisma.categoriaIncidencia.upsert({
      where: { nombre_categoria: c.nombre_categoria },
      update: {},
      create: c,
    });
  }

  // ---------------- Departamento de Managua y sus municipios
  const managua = await prisma.departamento.upsert({
    where: { nombre_departamento: 'Managua' },
    update: {},
    create: { nombre_departamento: 'Managua' },
  });
  const municipios = [
    'Managua', 'Ciudad Sandino', 'El Crucero', 'Mateare', 'San Francisco Libre',
    'San Rafael del Sur', 'Ticuantepe', 'Tipitapa', 'Villa El Carmen',
  ];
  for (const nombre of municipios) {
    await prisma.municipio.upsert({
      where: {
        id_departamento_nombre_municipio: {
          id_departamento: managua.id_departamento,
          nombre_municipio: nombre,
        },
      },
      update: {},
      create: { id_departamento: managua.id_departamento, nombre_municipio: nombre },
    });
  }

  // ---------------- Usuario administrador
  const correo = process.env.ADMIN_EMAIL;
  const clave = process.env.ADMIN_PASSWORD;
  if (!correo || !clave) {
    throw new Error('Defina ADMIN_EMAIL y ADMIN_PASSWORD en el archivo .env');
  }

  const existe = await prisma.usuario.findUnique({ where: { correo } });
  if (!existe) {
    await prisma.persona.create({
      data: {
        nombre_completo: 'Administrador General',
        telefono: '00000000',
        usuario: {
          create: {
            correo,
            contrasena_hash: await hash(clave, 12),
            rol: 'ADMIN',
            estado_cuenta: 'ACTIVA',
            acepto_terminos_at: new Date(),
            version_terminos: '1.0',
          },
        },
      },
    });
    console.log(`Administrador creado: ${correo}`);
  } else {
    console.log(`El administrador ${correo} ya existe`);
  }

  console.log('Seed completado.');


    // Usuario técnico: autor de los cambios automáticos (HU-011). No puede iniciar sesión:
  // cuenta SUSPENDIDA y contraseña aleatoria que nadie conoce.
  const sistema = await prisma.usuario.findUnique({ where: { correo: SISTEMA_EMAIL } });
  if (!sistema) {
    await prisma.persona.create({
      data: {
        nombre_completo: 'Sistema Leftry',
        telefono: '00000000',
        usuario: {
          create: {
            correo: SISTEMA_EMAIL,
            contrasena_hash: await hash(randomBytes(32).toString('hex'), 12),
            rol: 'ADMIN',
            estado_cuenta: 'SUSPENDIDA',
            acepto_terminos_at: new Date(),
            version_terminos: '1.0',
          },
        },
      },
    });
    console.log('Usuario técnico del sistema creado');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());