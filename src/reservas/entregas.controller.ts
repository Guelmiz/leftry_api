import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { EntregasService } from './entregas.service';

@ApiTags('Reservas (comercio)')
@ApiBearerAuth()
@Roles('REPRESENTANTE', 'ENCARGADO')
@Controller('establecimientos/:idEstablecimiento/entregas')
export class EntregasController {
  constructor(private readonly entregas: EntregasService) {}

  @Get(':pin')
  @ApiOperation({ summary: 'HU-019: Consultar una reserva por su PIN antes de entregarla' })
  consultar(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @Param('pin') pin: string,
    @UsuarioActual() usuario: JwtPayload,
  ) {
    return this.entregas.consultar(idEstablecimiento, usuario.sub, pin);
  }

  @Post(':pin/confirmar')
  @HttpCode(200)
  @ApiOperation({ summary: 'HU-019: Confirmar la entrega del pedido (canje del PIN)' })
  confirmar(
    @Param('idEstablecimiento', ParseUUIDPipe) idEstablecimiento: string,
    @Param('pin') pin: string,
    @UsuarioActual() usuario: JwtPayload,
  ) {
    return this.entregas.confirmarEntrega(idEstablecimiento, usuario.sub, pin);
  }
}