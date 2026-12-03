import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { RegistroConsumidorDto } from './dto/registro-consumidor.dto';
import { ActivarCuentaDto } from './dto/activar-cuenta.dto';

@ApiTags('Autenticación')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('registro')
  @ApiOperation({ summary: 'Registro de consumidor final (HU-002)' })
  @ApiCreatedResponse({ description: 'Cuenta creada en estado PENDIENTE_ACTIVACION' })
  @ApiBadRequestResponse({ description: 'Datos inválidos' })
  @ApiConflictResponse({ description: 'El correo ya está registrado' })
  registrar(@Body() dto: RegistroConsumidorDto) {
    return this.auth.registrarConsumidor(dto);
  }

  @Post('activar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Activación de cuenta con el token del correo (HU-002)' })
  @ApiOkResponse({ description: 'Cuenta activada' })
  @ApiBadRequestResponse({ description: 'Token inválido, usado o vencido' })
  activar(@Body() dto: ActivarCuentaDto) {
    return this.auth.activarCuenta(dto.token);
  }
}