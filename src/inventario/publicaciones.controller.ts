import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PublicacionesService } from './publicaciones.service';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { CrearPublicacionDto } from './dto/crear-publicacion.dto';

@ApiTags('Inventario · Publicaciones')
@ApiBearerAuth()
@Roles('REPRESENTANTE', 'ENCARGADO')
@Controller('publicaciones')
export class PublicacionesController {
  constructor(private readonly publicaciones: PublicacionesService) {}

  @Post()
  @ApiOperation({ summary: 'Publica una oferta de excedentes a partir de un producto (HU-007)' })
  @ApiCreatedResponse({ description: 'Publicación ACTIVA con su porcentaje de descuento' })
  @ApiBadRequestResponse({ description: 'Precios, fechas o ventana de retiro inválidos' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento o el comercio no está ACTIVO' })
  @ApiNotFoundResponse({ description: 'El producto no existe o está desactivado' })
  crear(@UsuarioActual() usuario: JwtPayload, @Body() dto: CrearPublicacionDto) {
    return this.publicaciones.crear(usuario.sub, dto);
  }
}