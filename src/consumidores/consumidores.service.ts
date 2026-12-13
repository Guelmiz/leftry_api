import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ActualizarPerfilConsumidorDto } from './dto/consumidor.dto';

/** HU-005: perfil y preferencias de categorías del consumidor */
@Injectable()
export class ConsumidoresService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================= Preferencias
  async obtenerPreferencias(idUsuario: string) {
    const [categorias, preferidas] = await Promise.all([
      this.prisma.categoriaProducto.findMany({
        where: { estado: true },
        orderBy: { id_categoria_producto: 'asc' },
        select: { id_categoria_producto: true, nombre_categoria: true, icono_url: true },
      }),
      this.prisma.preferenciaCategoria.findMany({
        where: { id_usuario: idUsuario },
        select: { id_categoria_producto: true },
      }),
    ]);

    const seleccionadas = new Set(preferidas.map((p) => p.id_categoria_producto));
    return categorias.map((c) => ({ ...c, seleccionada: seleccionadas.has(c.id_categoria_producto) }));
  }

  async reemplazarPreferencias(idUsuario: string, categorias: number[]) {
    const ids = [...new Set(categorias)];

    if (ids.length > 0) {
      const validas = await this.prisma.categoriaProducto.findMany({
        where: { id_categoria_producto: { in: ids }, estado: true },
        select: { id_categoria_producto: true },
      });
      if (validas.length !== ids.length) {
        const existentes = new Set(validas.map((v) => v.id_categoria_producto));
        const invalidas = ids.filter((id) => !existentes.has(id));
        throw new BadRequestException(`Categorías inexistentes o inactivas: ${invalidas.join(', ')}`);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.preferenciaCategoria.deleteMany({ where: { id_usuario: idUsuario } });
      if (ids.length > 0) {
        await tx.preferenciaCategoria.createMany({
          data: ids.map((id) => ({ id_usuario: idUsuario, id_categoria_producto: id })),
        });
      }
    });

    return this.obtenerPreferencias(idUsuario);
  }

  // ============================================================= Perfil
  async actualizarPerfil(idUsuario: string, dto: ActualizarPerfilConsumidorDto) {
    const datosPersona: { nombre_completo?: string; telefono?: string; fecha_nac?: Date } = {};
    if (dto.nombre_completo !== undefined) datosPersona.nombre_completo = dto.nombre_completo.trim();
    if (dto.telefono !== undefined) datosPersona.telefono = dto.telefono;
    if (dto.fecha_nac !== undefined) {
      const fecha = new Date(`${dto.fecha_nac}T00:00:00.000Z`);
      if (Number.isNaN(fecha.getTime()) || fecha.getTime() > Date.now()) {
        throw new BadRequestException('La fecha de nacimiento no es válida');
      }
      datosPersona.fecha_nac = fecha;
    }

    const datosUsuario: { direccion_referencia?: string } = {};
    if (dto.direccion_referencia !== undefined) datosUsuario.direccion_referencia = dto.direccion_referencia.trim();

    const hayPersona = Object.keys(datosPersona).length > 0;
    const hayUsuario = Object.keys(datosUsuario).length > 0;
    if (!hayPersona && !hayUsuario) {
      throw new BadRequestException('Indique al menos un dato a modificar');
    }

    // Persona y usuario son dos tablas: se actualizan juntas o no se actualiza ninguna
    await this.prisma.$transaction(async (tx) => {
      if (hayPersona) {
        await tx.persona.update({ where: { id_persona: idUsuario }, data: datosPersona });
      }
      if (hayUsuario) {
        await tx.usuario.update({ where: { id_usuario: idUsuario }, data: datosUsuario });
      }
    });

    const u = await this.prisma.usuario.findUnique({
      where: { id_usuario: idUsuario },
      select: {
        id_usuario: true,
        correo: true,
        rol: true,
        direccion_referencia: true,
        persona: { select: { nombre_completo: true, telefono: true, fecha_nac: true } },
      },
    });

    return {
      id_usuario: u!.id_usuario,
      correo: u!.correo,
      rol: u!.rol,
      nombre_completo: u!.persona.nombre_completo,
      telefono: u!.persona.telefono,
      fecha_nac: u!.persona.fecha_nac,
      direccion_referencia: u!.direccion_referencia,
    };
  }
}