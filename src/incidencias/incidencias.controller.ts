import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { IncidenciasService } from './incidencias.service';
import { ReportarIncidenciaDto } from './dto/reportar-incidencia.dto';

@ApiTags('Incidencias')
@ApiBearerAuth()
@Roles('CONSUMIDOR', 'REPRESENTANTE', 'ENCARGADO')
@Controller('incidencias')
export class IncidenciasController {
  constructor(private readonly incidencias: IncidenciasService) {}

  @Get('categorias')
  @ApiOperation({ summary: 'Categorías de incidencia que corresponden al rol del usuario (HU-020)' })
  categorias(@UsuarioActual() usuario: JwtPayload) {
    return this.incidencias.categorias(usuario);
  }

  @Post()
  @ApiOperation({ summary: 'Reporta una incidencia sobre un pedido (HU-020)' })
  @ApiCreatedResponse({ description: 'Incidencia ABIERTA; si el pedido estaba entregado pasa a EN_INCIDENCIA' })
  @ApiBadRequestResponse({ description: 'Categoría inválida para este tipo de reporte' })
  @ApiNotFoundResponse({ description: 'El pedido no existe o no es del usuario' })
  @ApiConflictResponse({ description: 'Estado no reportable, plazo vencido o incidencia ya en revisión' })
  reportar(@UsuarioActual() usuario: JwtPayload, @Body() dto: ReportarIncidenciaDto) {
    return this.incidencias.reportar(usuario, dto);
  }

  @Get('mias')
  @ApiOperation({ summary: 'Incidencias reportadas por el usuario, con su estado y resultado (HU-020)' })
  listarMias(@UsuarioActual() usuario: JwtPayload) {
    return this.incidencias.listarMias(usuario.sub);
  }
}