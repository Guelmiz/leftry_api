import { Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { NotificacionesService } from './notificaciones.service';
import { ListarNotificacionesQueryDto } from './dto/listar-notificaciones-query.dto';

/** Sin @Roles: disponible para cualquier usuario autenticado (cada uno ve solo las suyas) */
@ApiTags('Notificaciones')
@ApiBearerAuth()
@Controller('notificaciones')
export class NotificacionesController {
  constructor(private readonly notificaciones: NotificacionesService) {}

  @Get()
  @ApiOperation({ summary: 'Bandeja de notificaciones del usuario' })
  @ApiOkResponse({ description: '{ total, no_leidas, pagina, por_pagina, datos }' })
  listar(@UsuarioActual() usuario: JwtPayload, @Query() query: ListarNotificacionesQueryDto) {
    return this.notificaciones.listar(usuario.sub, query);
  }

  @Get('no-leidas/contador')
  @ApiOperation({ summary: 'Número de notificaciones no leídas (campana)' })
  contar(@UsuarioActual() usuario: JwtPayload) {
    return this.notificaciones.contarNoLeidas(usuario.sub);
  }

  @Patch('leidas')
  @ApiOperation({ summary: 'Marca todas las notificaciones como leídas' })
  marcarTodas(@UsuarioActual() usuario: JwtPayload) {
    return this.notificaciones.marcarTodas(usuario.sub);
  }

  @Patch(':id/leida')
  @ApiOperation({ summary: 'Marca una notificación como leída' })
  @ApiNotFoundResponse({ description: 'La notificación no existe o no es del usuario' })
  marcarLeida(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() usuario: JwtPayload) {
    return this.notificaciones.marcarLeida(id, usuario.sub);
  }
}