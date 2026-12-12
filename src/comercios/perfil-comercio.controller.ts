import { Body, Controller, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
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
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { PerfilComercioService } from './perfil-comercio.service';
import {
  ActualizarComercioDto,
  ActualizarEstablecimientoDto,
  ReemplazarHorariosDto,
} from './dto/perfil-comercio.dto';
import { EncargadosService } from './encargados.service';
import { AsignarEncargadoDto } from './dto/asignar-encargado.dto';


@ApiTags('Comercios · Perfil')
@ApiBearerAuth()
@Controller()
export class PerfilComercioController {
    constructor(
    private readonly perfil: PerfilComercioService,
    private readonly encargados: EncargadosService,
  ) {}

  @Patch('comercios/:idComercio')
  @Roles('REPRESENTANTE')
  @ApiOperation({ summary: 'Edita los datos del comercio; la razón social y el RUC no se editan (HU-004)' })
  @ApiOkResponse({ description: 'Comercio actualizado' })
  @ApiBadRequestResponse({ description: 'Sin cambios o datos inválidos' })
  @ApiForbiddenResponse({ description: 'No es el representante del comercio' })
  @ApiNotFoundResponse({ description: 'El comercio no existe' })
  @ApiConflictResponse({ description: 'Comercio rechazado o correo de contacto ya registrado' })
  actualizarComercio(
    @Param('idComercio', ParseUUIDPipe) idComercio: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: ActualizarComercioDto,
  ) {
    return this.perfil.actualizarComercio(idComercio, usuario.sub, dto);
  }

  @Patch('establecimientos/:idEstablecimiento')
  @Roles('REPRESENTANTE', 'ENCARGADO')
  @ApiOperation({ summary: 'Edita los datos y la ubicación del establecimiento (HU-004)' })
  @ApiOkResponse({ description: 'Establecimiento actualizado' })
  @ApiBadRequestResponse({ description: 'Sin cambios, coordenadas incompletas o municipio inexistente' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento' })
  actualizarEstablecimiento(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: ActualizarEstablecimientoDto,
  ) {
    return this.perfil.actualizarEstablecimiento(idEstablecimiento, usuario.sub, dto);
  }

  @Put('establecimientos/:idEstablecimiento/horarios')
  @Roles('REPRESENTANTE', 'ENCARGADO')
  @ApiOperation({ summary: 'Reemplaza el horario semanal; los días no enviados quedan cerrados (HU-004)' })
  @ApiOkResponse({ description: 'Horario guardado, con la lista de días cerrados' })
  @ApiBadRequestResponse({ description: 'Días repetidos o cierre anterior a la apertura' })
  @ApiForbiddenResponse({ description: 'No administra el establecimiento' })
  reemplazarHorarios(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: ReemplazarHorariosDto,
  ) {
    return this.perfil.reemplazarHorarios(idEstablecimiento, usuario.sub, dto.horarios);
  }
  @Post('establecimientos/:idEstablecimiento/encargado')
  @Roles('REPRESENTANTE')
  @ApiOperation({ summary: 'Asigna el encargado del establecimiento; si es nuevo, crea su cuenta y lo invita (HU-004)' })
  @ApiOkResponse({ description: 'Encargado asignado; indica si se creó una cuenta nueva' })
  @ApiBadRequestResponse({ description: 'Faltan nombre y teléfono para crear la cuenta' })
  @ApiForbiddenResponse({ description: 'No es el representante del comercio' })
  @ApiConflictResponse({ description: 'El correo pertenece a una cuenta no reutilizable' })
  asignarEncargado(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: AsignarEncargadoDto,
  ) {
    return this.encargados.asignar(idEstablecimiento, usuario.sub, dto);
  }
}