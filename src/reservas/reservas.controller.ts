import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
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
import { ReservasService } from './reservas.service';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { CrearReservaDto } from './dto/crear-reserva.dto';
import { CancelarReservaDto } from './dto/cancelar-reserva.dto';

@ApiTags('Reservas (consumidor)')
@ApiBearerAuth()
@Roles('CONSUMIDOR')
@Controller('reservas')
export class ReservasController {
  constructor(private readonly reservas: ReservasService) {}

  @Post()
  @ApiOperation({ summary: 'Reserva unidades de una oferta y genera el comprobante con PIN (HU-015, HU-016)' })
  @ApiCreatedResponse({ description: 'Reserva PENDIENTE_RETIRO con su comprobante digital' })
  @ApiBadRequestResponse({ description: 'La oferta no está disponible para reservar' })
  @ApiConflictResponse({ description: 'No alcanzan las unidades (otro consumidor reservó antes)' })
  @ApiForbiddenResponse({ description: 'Capacidad de reservar suspendida o el usuario no es consumidor' })
  @ApiNotFoundResponse({ description: 'La oferta no existe' })
  crear(@UsuarioActual() usuario: JwtPayload, @Body() dto: CrearReservaDto) {
    return this.reservas.crear(usuario.sub, dto);
  }

  @Get('mias')
  @ApiOperation({ summary: 'Mis reservas, las más recientes primero (HU-016)' })
  @ApiOkResponse({ description: 'Comprobantes del consumidor' })
  listarMias(@UsuarioActual() usuario: JwtPayload) {
    return this.reservas.listarMias(usuario.sub);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Comprobante de una reserva propia (HU-016)' })
  @ApiOkResponse({ description: 'Comprobante con PIN y estado visual' })
  @ApiNotFoundResponse({ description: 'La reserva no existe o pertenece a otro consumidor' })
  obtener(@Param('id', ParseUUIDPipe) idPedido: string, @UsuarioActual() usuario: JwtPayload) {
    return this.reservas.obtenerMia(idPedido, usuario.sub);
  }
  @Post(':id/cancelar')
  @HttpCode(200)
  @ApiOperation({ summary: 'HU-017: Cancelar una reserva propia (devuelve el stock)' })
  cancelar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelarReservaDto,
    @UsuarioActual() usuario: JwtPayload,
  ) {
    return this.reservas.cancelar(id, usuario.sub, dto);
  }
}
