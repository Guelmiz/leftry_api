import { HttpException, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import type { Namespace, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service';
import { AccesoEstablecimientoService } from '../inventario/acceso-establecimiento.service';
import { Publico } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';

const SALA_CATALOGO = 'catalogo';
const salaPublicacion = (id: string) => `publicacion:${id}`;
const salaEstablecimiento = (id: string) => `establecimiento:${id}`;
const salaUsuario = (id: string) => `usuario:${id}`;

/**
 * Canal de tiempo real (RNF-002).
 * @Publico: los guards HTTP globales no aplican aquí; la autorización
 * de cada sala se valida dentro de su manejador.
 */
@Publico()
@WebSocketGateway({
  namespace: '/tiempo-real',
  cors: { origin: process.env.FRONTEND_URL ?? 'http://localhost:3001', credentials: true },
})
export class TiempoRealGateway implements OnGatewayInit {
  @WebSocketServer()
  private readonly servidor: Namespace;

  private readonly logger = new Logger(TiempoRealGateway.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoEstablecimientoService,
  ) {}

  /**
   * Middleware del handshake: se ejecuta ANTES de que el cliente reciba "connect",
   * por lo que el usuario ya está identificado cuando llegan las suscripciones.
   * El token es opcional: sin él (o si es inválido) solo se accede a las salas públicas.
   */
  afterInit(servidor: Namespace) {
    servidor.use((cliente, next) => {
      this.identificar(cliente)
        .then(() => next())
        .catch(() => next()); // nunca se rechaza la conexión: queda como anónima
    });
    
  }

    emitirAUsuario(idUsuario: string, evento: string, datos: Record<string, unknown>) {
    this.servidor.to(salaUsuario(idUsuario)).emit(evento, datos);
  }

  emitirReservaActualizada(idEstablecimiento: string, datos: Record<string, unknown>) {
    this.servidor.to(salaEstablecimiento(idEstablecimiento)).emit('reserva-actualizada', datos);
  }
  
    /** Cada usuario autenticado entra a su sala privada (ej. "Mis reservas" del consumidor) */
  handleConnection(cliente: Socket) {
    const usuario = cliente.data.usuario as JwtPayload | undefined;
    if (usuario) cliente.join(salaUsuario(usuario.sub));
  }

  private async identificar(cliente: Socket) {
    const token = cliente.handshake.auth?.token;
    if (!token) return;

    try {
      const payload = await this.jwt.verifyAsync<JwtPayload>(token);
      const sesion = await this.prisma.sesion.findUnique({
        where: { id_sesion: payload.sid },
        select: { revocada: true },
      });
      if (sesion && !sesion.revocada) {
        cliente.data.usuario = payload;
      } else {
        this.logger.warn(`Conexión ${cliente.id} con sesión revocada o inexistente: se trata como anónima`);
      }
    } catch (e) {
      this.logger.warn(`Conexión ${cliente.id} con token inválido (${(e as Error).message}): se trata como anónima`);
    }
  }

  // ---------------------------------------------------------------- Salas públicas
  @SubscribeMessage('suscribir-catalogo')
  suscribirCatalogo(@ConnectedSocket() cliente: Socket) {
    cliente.join(SALA_CATALOGO);
    return { ok: true };
  }

  @SubscribeMessage('suscribir-publicacion')
  suscribirPublicacion(@ConnectedSocket() cliente: Socket, @MessageBody() datos: { id_publicacion?: string }) {
    if (!datos?.id_publicacion) throw new WsException('Debe indicar id_publicacion');
    cliente.join(salaPublicacion(datos.id_publicacion));
    return { ok: true };
  }

  @SubscribeMessage('salir-publicacion')
  salirPublicacion(@ConnectedSocket() cliente: Socket, @MessageBody() datos: { id_publicacion?: string }) {
    if (datos?.id_publicacion) cliente.leave(salaPublicacion(datos.id_publicacion));
    return { ok: true };
  }

  // ---------------------------------------------------------------- Sala privada del comercio
  @SubscribeMessage('suscribir-establecimiento')
  async suscribirEstablecimiento(
    @ConnectedSocket() cliente: Socket,
    @MessageBody() datos: { id_establecimiento?: string },
  ) {
    const usuario = cliente.data.usuario as JwtPayload | undefined;
    if (!usuario) throw new WsException('Debe iniciar sesión');
    if (!datos?.id_establecimiento) throw new WsException('Debe indicar id_establecimiento');

    try {
      await this.acceso.verificarGestion(datos.id_establecimiento, usuario.sub);
    } catch (e) {
      throw new WsException(e instanceof HttpException ? e.message : 'No autorizado');
    }

    cliente.join(salaEstablecimiento(datos.id_establecimiento));
    return { ok: true };
  }

  // ---------------------------------------------------------------- Emisión (la usa el listener)
  emitirStock(datos: {
    id_publicacion: string;
    cantidad_disponible: number;
    estado: string;
    disponible_para_reservar: boolean;
  }) {
    this.servidor.to(SALA_CATALOGO).to(salaPublicacion(datos.id_publicacion)).emit('stock-actualizado', datos);
  }

  emitirReservaEntrante(idEstablecimiento: string, datos: Record<string, unknown>) {
    this.servidor.to(salaEstablecimiento(idEstablecimiento)).emit('reserva-entrante', datos);
  }
}