import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/auth.decorators';
import { AdminCatalogosService } from './admin-catalogos.service';
import { CambiarEstadoCategoriaDto, CategoriaDto, TIPOS_CATALOGO } from './dto/admin-catalogos.dto';
import type { TipoCatalogo } from './dto/admin-catalogos.dto';

@ApiTags('Administración · Catálogos')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin/catalogos/:tipo')
@ApiParam({ name: 'tipo', enum: TIPOS_CATALOGO })
export class AdminCatalogosController {
  constructor(private readonly catalogos: AdminCatalogosService) {}

  @Get()
  @ApiOperation({ summary: 'Lista las categorías del catálogo, incluidas las inactivas, con su uso (HU-022)' })
  listar(@Param('tipo') tipo: TipoCatalogo) {
    return this.catalogos.listar(tipo);
  }

  @Post()
  @ApiOperation({ summary: 'Crea una categoría (HU-022)' })
  @ApiBadRequestResponse({ description: 'Faltan datos o se enviaron campos que no aplican al tipo' })
  @ApiConflictResponse({ description: 'Ya existe una categoría con ese nombre' })
  crear(@Param('tipo') tipo: TipoCatalogo, @Body() dto: CategoriaDto) {
    return this.catalogos.crear(tipo, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edita una categoría (HU-022)' })
  @ApiNotFoundResponse({ description: 'La categoría no existe' })
  @ApiConflictResponse({ description: 'Nombre repetido u origen no modificable' })
  actualizar(
    @Param('tipo') tipo: TipoCatalogo,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CategoriaDto,
  ) {
    return this.catalogos.actualizar(tipo, id, dto);
  }

  @Patch(':id/estado')
  @ApiOperation({ summary: 'Activa o desactiva una categoría; no se borran para conservar el historial (HU-022)' })
  @ApiConflictResponse({ description: 'Es la última categoría activa (de su origen, en incidencias)' })
  cambiarEstado(
    @Param('tipo') tipo: TipoCatalogo,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarEstadoCategoriaDto,
  ) {
    return this.catalogos.cambiarEstado(tipo, id, dto.activo);
  }
}