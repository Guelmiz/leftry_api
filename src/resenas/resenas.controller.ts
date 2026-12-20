import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Publico, Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { ResenasService } from './resenas.service';
import { GuardarResenaDto, ListarResenasQueryDto, ResponderResenaDto } from './dto/resenas.dto';
import { ModeracionService } from './moderacion.service';
import { ReportarResenaDto } from './dto/resenas.dto';


@ApiTags('Reseñas')
@Controller()
export class ResenasController {
    constructor(
    private readonly resenas: ResenasService,
    private readonly moderacion: ModeracionService,
  ) {}

  @Get('establecimientos/:idEstablecimiento/resenas')
  @Publico()
  @ApiOperation({ summary: 'Reseñas publicadas del local con promedio y distribución (HU-024)' })
  listarPublicas(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @Query() query: ListarResenasQueryDto,
  ) {
    return this.resenas.listarPublicas(idEstablecimiento, query);
  }

  @Get('establecimientos/:idEstablecimiento/mi-resena')
  @Roles('CONSUMIDOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mi reseña de este local, con su estado de moderación (HU-024)' })
  @ApiNotFoundResponse({ description: 'Aún no ha reseñado este establecimiento' })
  obtenerMia(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
  ) {
    return this.resenas.obtenerMia(idEstablecimiento, usuario.sub);
  }

  @Put('establecimientos/:idEstablecimiento/resena')
  @Roles('CONSUMIDOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Crea o reemplaza mi reseña del local (HU-024)' })
  @ApiOkResponse({ description: 'Reseña guardada; "nueva" indica si se creó o se editó' })
  @ApiForbiddenResponse({ description: 'No ha retirado pedidos en este local' })
  @ApiConflictResponse({ description: 'La reseña fue ocultada por moderación' })
  guardarMia(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: GuardarResenaDto,
  ) {
    return this.resenas.guardarMia(idEstablecimiento, usuario.sub, dto);
  }

  @Delete('establecimientos/:idEstablecimiento/resena')
  @Roles('CONSUMIDOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Elimina mi reseña del local (HU-024)' })
  eliminarMia(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
  ) {
    return this.resenas.eliminarMia(idEstablecimiento, usuario.sub);
  }

  @Put('resenas/:id/respuesta')
  @Roles('REPRESENTANTE', 'ENCARGADO')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Responde o edita la respuesta del local a una reseña (HU-024)' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento de la reseña' })
  @ApiConflictResponse({ description: 'La reseña fue ocultada por moderación' })
  responder(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: ResponderResenaDto,
  ) {
    return this.resenas.responder(id, usuario.sub, dto.respuesta);
  }
  @Post('resenas/:id/reportes')
  @Roles('CONSUMIDOR', 'REPRESENTANTE', 'ENCARGADO')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Reporta una reseña para que la administración la revise (HU-025)' })
  @ApiCreatedResponse({ description: 'Reporte PENDIENTE' })
  @ApiConflictResponse({ description: 'La reseña ya no está publicada o ya fue reportada por el usuario' })
  reportar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: ReportarResenaDto,
  ) {
    return this.moderacion.reportar(id, usuario.sub, dto);
  }
  
}
