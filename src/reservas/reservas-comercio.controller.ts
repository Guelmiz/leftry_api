import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ReservasService } from './reservas.service';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { ReservasEntrantesQueryDto } from './dto/reservas-entrantes-query.dto';

@ApiTags('Reservas (comercio)')
@ApiBearerAuth()
@Roles('REPRESENTANTE', 'ENCARGADO')
@Controller('establecimientos/:idEstablecimiento/reservas')
export class ReservasComercioController {
  constructor(private readonly reservas: ReservasService) {}

  @Get()
  @ApiOperation({ summary: 'Reservas entrantes del establecimiento, por defecto las de hoy (HU-018)' })
  @ApiOkResponse({ description: 'Reservas con datos del consumidor, sin el PIN' })
  @ApiForbiddenResponse({ description: 'No administra este establecimiento' })
  @ApiNotFoundResponse({ description: 'El establecimiento no existe' })
  listar(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
    @Query() filtros: ReservasEntrantesQueryDto,
  ) {
    return this.reservas.listarEntrantes(idEstablecimiento, usuario.sub, filtros);
  }
}