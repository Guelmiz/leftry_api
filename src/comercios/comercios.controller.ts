import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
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
import { ComerciosService } from './comercios.service';
import { Publico, Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { DatosEstablecimientoDto, RegistroComercioDto } from './dto/registro-comercio.dto';

@ApiTags('Comercios')
@Controller('comercios')
export class ComerciosController {
  constructor(private readonly comercios: ComerciosService) {}

  @Publico()
  @Post('registro')
  @ApiOperation({ summary: 'Registro de comercio HORECA con su representante y casa matriz (HU-001)' })
  @ApiCreatedResponse({ description: 'Comercio en PENDIENTE_VALIDACION; representante pendiente de activación' })
  @ApiBadRequestResponse({ description: 'Datos inválidos, categoría o municipio inexistente, horario incorrecto' })
  @ApiConflictResponse({ description: 'Correo, RUC, razón social o correo de contacto ya registrado' })
  registrar(@Body() dto: RegistroComercioDto) {
    return this.comercios.registrarComercio(dto);
  }

  @ApiBearerAuth()
  @Roles('REPRESENTANTE')
  @Get('mios')
  @ApiOperation({ summary: 'Comercios del representante autenticado, con sus establecimientos (HU-001)' })
  @ApiOkResponse({ description: 'Lista de comercios del representante' })
  @ApiForbiddenResponse({ description: 'El usuario no tiene rol REPRESENTANTE' })
  listarMios(@UsuarioActual() usuario: JwtPayload) {
    return this.comercios.listarMisComercios(usuario.sub);
  }

  @ApiBearerAuth()
  @Roles('REPRESENTANTE')
  @Post(':id/establecimientos')
  @ApiOperation({ summary: 'Agrega una sucursal al comercio (HU-001)' })
  @ApiCreatedResponse({ description: 'Sucursal creada con sus horarios' })
  @ApiBadRequestResponse({ description: 'Datos inválidos o comercio suspendido/rechazado' })
  @ApiForbiddenResponse({ description: 'El usuario no es el representante de este comercio' })
  @ApiNotFoundResponse({ description: 'El comercio no existe' })
  agregarSucursal(
    @Param('id', ParseUUIDPipe) idComercio: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: DatosEstablecimientoDto,
  ) {
    return this.comercios.agregarSucursal(idComercio, usuario.sub, dto);
  }
}