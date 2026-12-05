import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { TE_Comercio } from '../generated/prisma/enums';

/**
 * Determina si un usuario puede gestionar un establecimiento:
 * debe ser su encargado o el representante del comercio (RNF-003: aislamiento de datos).
 */
@Injectable()
export class AccesoEstablecimientoService {
  constructor(private readonly prisma: PrismaService) {}

  async verificarGestion(
    idEstablecimiento: string,
    idUsuario: string,
    estadosComercioPermitidos: TE_Comercio[] = ['ACTIVO'],
  ) {
    const establecimiento = await this.prisma.establecimiento.findUnique({
      where: { id_establecimiento: idEstablecimiento },
      select: {
        id_establecimiento: true,
        id_encargado: true,
        estado: true,
        comercio: { select: { id_representante: true, estado: true } },
      },
    });

    if (!establecimiento) {
      throw new NotFoundException('El establecimiento no existe');
    }

    const autorizado =
      establecimiento.id_encargado === idUsuario || establecimiento.comercio.id_representante === idUsuario;
    if (!autorizado) {
      throw new ForbiddenException('No administra este establecimiento');
    }

    if (!estadosComercioPermitidos.includes(establecimiento.comercio.estado)) {
      throw new ForbiddenException(
        establecimiento.comercio.estado === 'PENDIENTE_VALIDACION'
          ? 'El comercio aún no ha sido aprobado por el administrador'
          : `El comercio se encuentra en estado ${establecimiento.comercio.estado}`,
      );
    }

    if (establecimiento.estado !== 'ACTIVO') {
      throw new ForbiddenException('El establecimiento está suspendido');
    }

    return establecimiento;
  }
}