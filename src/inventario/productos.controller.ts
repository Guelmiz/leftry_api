import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ProductosService } from './productos.service';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { CrearProductoDto } from './dto/crear-producto.dto';

@ApiTags('Inventario · Productos')
@ApiBearerAuth()
@ApiForbiddenResponse({ description: 'No administra este establecimiento o el comercio no está habilitado' })
@ApiNotFoundResponse({ description: 'El establecimiento no existe' })
@Roles('REPRESENTANTE', 'ENCARGADO')
@Controller('establecimientos/:idEstablecimiento/productos')
export class ProductosController {
  constructor(private readonly productos: ProductosService) {}

  @Post()
  @ApiOperation({ summary: 'Agrega un producto al catálogo del establecimiento (HU-007)' })
  @ApiCreatedResponse({ description: 'Producto creado' })
  @ApiBadRequestResponse({ description: 'Datos inválidos o categoría deshabilitada' })
  crear(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: CrearProductoDto,
  ) {
    return this.productos.crear(idEstablecimiento, usuario.sub, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Productos activos del establecimiento (HU-007)' })
  @ApiOkResponse({ description: 'Listado de productos' })
  listar(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
  ) {
    return this.productos.listar(idEstablecimiento, usuario.sub);
  }
}