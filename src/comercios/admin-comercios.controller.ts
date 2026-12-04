import { Body, Controller, Get, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ComerciosService } from './comercios.service';
import { Roles } from '../auth/auth.decorators';
import { RechazarComercioDto } from './dto/rechazar-comercio.dto';

@ApiTags('Administración · Comercios')
@ApiBearerAuth()
@ApiForbiddenResponse({ description: 'Solo el rol ADMIN puede usar estos endpoints' })
@Roles('ADMIN')
@Controller('admin/comercios')
export class AdminComerciosController {
  constructor(private readonly comercios: ComerciosService) {}

  @Get('pendientes')
  @ApiOperation({ summary: 'Comercios pendientes de validación (HU-021)' })
  @ApiOkResponse({ description: 'Listado en orden de llegada' })
  listarPendientes() {
    return this.comercios.listarPendientes();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle completo de un comercio para su revisión (HU-021)' })
  @ApiNotFoundResponse({ description: 'El comercio no existe' })
  detalle(@Param('id', ParseUUIDPipe) idComercio: string) {
    return this.comercios.obtenerDetalle(idComercio);
  }

  @Patch(':id/aprobar')
  @ApiOperation({ summary: 'Aprueba el comercio y envía el correo de bienvenida (HU-021)' })
  @ApiOkResponse({ description: 'Comercio ACTIVO' })
  @ApiBadRequestResponse({ description: 'El comercio no está pendiente de validación' })
  @ApiConflictResponse({ description: 'Otro administrador ya lo procesó' })
  @ApiNotFoundResponse({ description: 'El comercio no existe' })
  aprobar(@Param('id', ParseUUIDPipe) idComercio: string) {
    return this.comercios.aprobarComercio(idComercio);
  }

  @Patch(':id/rechazar')
  @ApiOperation({ summary: 'Rechaza el comercio con un motivo obligatorio (HU-021)' })
  @ApiOkResponse({ description: 'Comercio RECHAZADO' })
  @ApiBadRequestResponse({ description: 'Motivo faltante o comercio no pendiente' })
  @ApiConflictResponse({ description: 'Otro administrador ya lo procesó' })
  @ApiNotFoundResponse({ description: 'El comercio no existe' })
  rechazar(@Param('id', ParseUUIDPipe) idComercio: string, @Body() dto: RechazarComercioDto) {
    return this.comercios.rechazarComercio(idComercio, dto.motivo);
  }
}