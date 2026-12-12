import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { ReportesService } from './reportes.service';
import { ResumenMensualQueryDto } from './dto/resumen-mensual-query.dto';

@ApiTags('Reportes')
@ApiBearerAuth()
@Controller()
export class ReportesController {
  constructor(private readonly reportes: ReportesService) {}

  @Get('comercios/:idComercio/resumen-mensual')
  @Roles('REPRESENTANTE')
  @ApiOperation({ summary: 'Resumen mensual del comercio con comisión y desglose por establecimiento (HU-010)' })
  @ApiOkResponse({ description: 'Órdenes completadas, ventas, comisión e ingreso neto' })
  @ApiForbiddenResponse({ description: 'No es el representante de este comercio' })
  @ApiNotFoundResponse({ description: 'El comercio no existe' })
  resumenComercio(
    @Param('idComercio', ParseUUIDPipe) idComercio: string,
    @UsuarioActual() usuario: JwtPayload,
    @Query() query: ResumenMensualQueryDto,
  ) {
    return this.reportes.resumenComercio(idComercio, usuario.sub, query.mes);
  }

  @Get('establecimientos/:idEstablecimiento/resumen-mensual')
  @Roles('REPRESENTANTE', 'ENCARGADO')
  @ApiOperation({ summary: 'Resumen mensual de un establecimiento con su comisión (HU-010)' })
  @ApiOkResponse({ description: 'Órdenes completadas, ventas, comisión e ingreso neto del local' })
  @ApiForbiddenResponse({ description: 'No administra este establecimiento' })
  resumenEstablecimiento(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @UsuarioActual() usuario: JwtPayload,
    @Query() query: ResumenMensualQueryDto,
  ) {
    return this.reportes.resumenEstablecimiento(idEstablecimiento, usuario.sub, query.mes);
  }
}