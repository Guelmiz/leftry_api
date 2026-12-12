import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PublicacionesService } from './publicaciones.service';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { ListarPublicacionesQueryDto } from './dto/listar-publicaciones-query.dto';

@ApiTags('Inventario · Publicaciones')
@ApiBearerAuth()
@Roles('REPRESENTANTE', 'ENCARGADO')
@Controller('establecimientos/:idEstablecimiento/publicaciones')
export class PublicacionesEstablecimientoController {
  constructor(private readonly publicaciones: PublicacionesService) {}

  @Get()
  @ApiOperation({ summary: 'Historial de publicaciones del establecimiento con métricas (HU-009)' })
  @ApiOkResponse({ description: 'Listado paginado: { total, pagina, por_pagina, datos }' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento' })
  listar(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
    @Query() query: ListarPublicacionesQueryDto,
  ) {
    return this.publicaciones.listarPorEstablecimiento(idEstablecimiento, usuario.sub, query);
  }
}