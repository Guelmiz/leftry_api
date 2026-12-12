import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';

const OFFSET_MANAGUA_MS = 6 * 3_600_000; // UTC-6, sin horario de verano
const FORMATO_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const ESTADOS_COMERCIO_CONSULTA = ['ACTIVO', 'SUSPENDIDO']; // un comercio suspendido aún consulta sus resúmenes

/** Acumulador en centavos para no arrastrar errores de coma flotante */
interface Acumulado {
  ordenes: number;
  unidades: number;
  ventasCentavos: number;
  comisionCentavos: number;
}

interface PedidoCompletado {
  cantidad: number;
  total: unknown;
  monto_comision: unknown;
  publicacion: { producto: { id_establecimiento: string } };
}

const acumuladoVacio = (): Acumulado => ({ ordenes: 0, unidades: 0, ventasCentavos: 0, comisionCentavos: 0 });

const aCentavos = (valor: unknown) => Math.round(Number(valor ?? 0) * 100);

function acumular(a: Acumulado, p: PedidoCompletado) {
  a.ordenes += 1;
  a.unidades += p.cantidad;
  a.ventasCentavos += aCentavos(p.total);
  a.comisionCentavos += aCentavos(p.monto_comision);
}

function aTotales(a: Acumulado) {
  return {
    ordenes_completadas: a.ordenes,
    unidades_entregadas: a.unidades,
    ventas_totales: a.ventasCentavos / 100,
    comision: a.comisionCentavos / 100,
    ingreso_neto: (a.ventasCentavos - a.comisionCentavos) / 100,
  };
}

/** Mes calendario actual en Managua ("AAAA-MM") */
function mesActualManagua() {
  return new Date(Date.now() - OFFSET_MANAGUA_MS).toISOString().slice(0, 7);
}

/** "AAAA-MM" → rango UTC [inicio del mes, inicio del mes siguiente) en hora de Managua */
function rangoDelMes(mes: string) {
  if (!FORMATO_MES.test(mes)) {
    throw new BadRequestException('El mes debe tener el formato AAAA-MM');
  }
  const [anio, numMes] = mes.split('-').map(Number);
  const siguiente = numMes === 12 ? `${anio + 1}-01` : `${anio}-${String(numMes + 1).padStart(2, '0')}`;
  return {
    gte: new Date(`${mes}-01T00:00:00.000-06:00`),
    lt: new Date(`${siguiente}-01T00:00:00.000-06:00`),
  };
}

/** HU-010: resumen mensual de órdenes completadas y comisión */
@Injectable()
export class ReportesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
  ) {}

  /** Representante: total del comercio con desglose por establecimiento */
  async resumenComercio(idComercio: string, idUsuario: string, mes?: string) {
    const mesConsulta = mes ?? mesActualManagua();
    const rango = rangoDelMes(mesConsulta);

    const comercio = await this.prisma.comercio.findUnique({
      where: { id_comercio: idComercio },
      select: {
        id_comercio: true,
        id_representante: true,
        razon_social: true,
        establecimientos: {
          select: { id_establecimiento: true, nombre_establecimiento: true },
          orderBy: { nombre_establecimiento: 'asc' },
        },
      },
    });
    if (!comercio) throw new NotFoundException('El comercio no existe');
    if (comercio.id_representante !== idUsuario) {
      throw new ForbiddenException('Solo el representante del comercio puede consultar su resumen');
    }

    const ids = comercio.establecimientos.map((e) => e.id_establecimiento);
    const pedidos = await this.pedidosCompletados(ids, rango);

    const total = acumuladoVacio();
    const porEstablecimiento = new Map(ids.map((id) => [id, acumuladoVacio()]));
    for (const p of pedidos) {
      acumular(total, p);
      const acumuladoLocal = porEstablecimiento.get(p.publicacion.producto.id_establecimiento);
      if (acumuladoLocal) acumular(acumuladoLocal, p);
    }

    return {
      mes: mesConsulta,
      comercio: { id_comercio: comercio.id_comercio, razon_social: comercio.razon_social },
      ...aTotales(total),
      establecimientos: comercio.establecimientos.map((e) => ({
        id_establecimiento: e.id_establecimiento,
        nombre_establecimiento: e.nombre_establecimiento,
        ...aTotales(porEstablecimiento.get(e.id_establecimiento) ?? acumuladoVacio()),
      })),
    };
  }

  /** Encargado (o representante): solo su establecimiento */
  async resumenEstablecimiento(idEstablecimiento: string, idUsuario: string, mes?: string) {
    const mesConsulta = mes ?? mesActualManagua();
    const rango = rangoDelMes(mesConsulta);

    await this.acceso.verificarGestion(idEstablecimiento, idUsuario, ESTADOS_COMERCIO_CONSULTA as any);

    const establecimiento = await this.prisma.establecimiento.findUnique({
      where: { id_establecimiento: idEstablecimiento },
      select: { id_establecimiento: true, nombre_establecimiento: true },
    });
    if (!establecimiento) throw new NotFoundException('El establecimiento no existe');

    const pedidos = await this.pedidosCompletados([idEstablecimiento], rango);
    const total = acumuladoVacio();
    for (const p of pedidos) acumular(total, p);

    return {
      mes: mesConsulta,
      establecimiento,
      ...aTotales(total),
    };
  }

  /** Pedidos ENTREGADA canjeados dentro del rango, de los establecimientos indicados */
  private async pedidosCompletados(
    idsEstablecimientos: string[],
    rango: { gte: Date; lt: Date },
  ): Promise<PedidoCompletado[]> {
    if (idsEstablecimientos.length === 0) return [];

    return this.prisma.pedido.findMany({
      where: {
        estado: 'ENTREGADA',
        ticket: { is: { fecha_canje: rango } },
        publicacion: { producto: { id_establecimiento: { in: idsEstablecimientos } } },
      },
      select: {
        cantidad: true,
        total: true,
        monto_comision: true,
        publicacion: { select: { producto: { select: { id_establecimiento: true } } } },
      },
    });
  }
}