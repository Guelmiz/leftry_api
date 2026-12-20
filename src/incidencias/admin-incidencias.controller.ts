import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { AdminIncidenciasService } from './admin-incidencias.service';
import { ListarIncidenciasAdminQueryDto, ResolverIncidenciaDto } from './dto/admin-incidencias.dto';

@ApiTags('Administración · Incidencias')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin/incidencias')
export class AdminIncidenciasController {
  constructor(private readonly incidencias: AdminIncidenciasService) {}

  @Get()
  @ApiOperation({ summary: 'Bandeja de incidencias (por defecto las activas, prioridad ALTA primero) (HU-023)' })
  listar(@Query() query: ListarIncidenciasAdminQueryDto) {
    return this.incidencias.listar(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle completo de una incidencia (HU-023)' })
  @ApiNotFoundResponse({ description: 'La incidencia no existe' })
  detalle(@Param('id', ParseUUIDPipe) id: string) {
    return this.incidencias.detalle(id);
  }

  @Patch(':id/revision')
  @ApiOperation({ summary: 'Toma una incidencia ABIERTA y la pasa a EN_REVISION (HU-023)' })
  @ApiConflictResponse({ description: 'La incidencia ya no está abierta' })
  tomarEnRevision(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() usuario: JwtPayload) {
    return this.incidencias.tomarEnRevision(id, usuario.sub);
  }

  @Post(':id/resolver')
  @HttpCode(200)
  @ApiOperation({ summary: 'Resuelve una incidencia y aplica sus efectos sobre el pedido y las partes (HU-023)' })
  @ApiOkResponse({ description: 'Incidencia CERRADA con el estado final del pedido' })
  @ApiConflictResponse({ description: 'La incidencia ya fue resuelta' })
  resolver(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: ResolverIncidenciaDto,
  ) {
    return this.incidencias.resolver(id, usuario.sub, dto);
  }
}