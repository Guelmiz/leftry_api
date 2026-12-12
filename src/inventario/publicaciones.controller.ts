import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PublicacionesService } from './publicaciones.service';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { CrearPublicacionDto } from './dto/crear-publicacion.dto';
import { ActualizarPublicacionDto } from './dto/actualizar-publicacion.dto';
import { PausarPublicacionDto } from './dto/pausar-publicacion.dto';

@ApiTags('Inventario · Publicaciones')
@ApiBearerAuth()
@Roles('REPRESENTANTE', 'ENCARGADO')
@Controller('publicaciones')
export class PublicacionesController {
  constructor(private readonly publicaciones: PublicacionesService) {}

  // ============================================================= HU-007
  @Post()
  @ApiOperation({ summary: 'Publica una oferta de excedentes a partir de un producto (HU-007)' })
  @ApiCreatedResponse({ description: 'Publicación ACTIVA con su porcentaje de descuento' })
  @ApiBadRequestResponse({ description: 'Precios, fechas o ventana de retiro inválidos' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento o el comercio no está ACTIVO' })
  @ApiNotFoundResponse({ description: 'El producto no existe o está desactivado' })
  crear(@UsuarioActual() usuario: JwtPayload, @Body() dto: CrearPublicacionDto) {
    return this.publicaciones.crear(usuario.sub, dto);
  }

  // ============================================================= HU-008
  @Patch(':id')
  @ApiOperation({ summary: 'Edita precio, stock o ventana de retiro de una publicación (HU-008)' })
  @ApiOkResponse({ description: 'Publicación actualizada; el stock se refleja en vivo en el catálogo' })
  @ApiBadRequestResponse({ description: 'Datos inválidos o stock menor que lo ya reservado' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento de la publicación' })
  @ApiNotFoundResponse({ description: 'La publicación no existe' })
  @ApiConflictResponse({ description: 'La publicación cambió mientras se editaba (concurrencia)' })
  actualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: ActualizarPublicacionDto,
  ) {
    return this.publicaciones.actualizar(id, usuario.sub, dto);
  }

  // ============================================================= HU-012
  @Patch(':id/pausar')
  @ApiOperation({ summary: 'Pausa una publicación activa: deja de mostrarse en el catálogo (HU-012)' })
  @ApiOkResponse({ description: 'Publicación PAUSADA; las reservas existentes se mantienen' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento de la publicación' })
  @ApiNotFoundResponse({ description: 'La publicación no existe' })
  @ApiConflictResponse({ description: 'La publicación no está ACTIVA' })
  pausar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: PausarPublicacionDto,
  ) {
    return this.publicaciones.pausar(id, usuario.sub, dto.motivo);
  }

  @Patch(':id/reanudar')
  @ApiOperation({ summary: 'Reanuda una publicación pausada (HU-012)' })
  @ApiOkResponse({ description: 'Publicación ACTIVA, o AGOTADA si ya no tiene stock' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento de la publicación' })
  @ApiNotFoundResponse({ description: 'La publicación no existe' })
  @ApiConflictResponse({ description: 'No está PAUSADA o su ventana de retiro ya terminó' })
  reanudar(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() usuario: JwtPayload) {
    return this.publicaciones.reanudar(id, usuario.sub);
  }
    // ============================================================= HU-009
  @Get(':id')
  @ApiOperation({ summary: 'Detalle de una publicación con métricas e historial de estados (HU-009)' })
  @ApiOkResponse({ description: 'Publicación, métricas e historial cronológico con autor de cada cambio' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento de la publicación' })
  @ApiNotFoundResponse({ description: 'La publicación no existe' })
  detalle(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() usuario: JwtPayload) {
    return this.publicaciones.detalleParaComercio(id, usuario.sub);
  }
}