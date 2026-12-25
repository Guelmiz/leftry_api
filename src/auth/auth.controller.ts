import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { Publico, UsuarioActual } from './auth.decorators';
import type { JwtPayload } from './interfaces/jwt-payload.interface';
import { RegistroConsumidorDto } from './dto/registro-consumidor.dto';
import { ActivarCuentaDto } from './dto/activar-cuenta.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { SolicitarRecuperacionDto } from './dto/solicitar-recuperacion.dto';
import { RestablecerContrasenaDto } from './dto/restablecer-contrasena.dto';

/** Endpoints sensibles a fuerza bruta: 5 intentos por minuto por IP */
const LIMITE_AUTENTICACION = { default: { limit: 5, ttl: 60_000 } };
/** El frontend renueva el token de forma automática: límite más holgado */
const LIMITE_REFRESH = { default: { limit: 30, ttl: 60_000 } };

@ApiTags('Autenticación')
@ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes desde la misma IP' })
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Publico()
  @Throttle(LIMITE_AUTENTICACION)
  @Post('registro')
  @ApiOperation({ summary: 'Registro de consumidor final (HU-002)' })
  @ApiCreatedResponse({ description: 'Cuenta creada en estado PENDIENTE_ACTIVACION' })
  @ApiBadRequestResponse({ description: 'Datos inválidos' })
  @ApiConflictResponse({ description: 'El correo ya está registrado' })
  registrar(@Body() dto: RegistroConsumidorDto) {
    return this.auth.registrarConsumidor(dto);
  }

  @Publico()
  @Throttle(LIMITE_AUTENTICACION)
  @Post('activar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Activación de cuenta con el token del correo (HU-002)' })
  @ApiOkResponse({ description: 'Cuenta activada' })
  @ApiBadRequestResponse({ description: 'Token inválido, usado o vencido' })
  activar(@Body() dto: ActivarCuentaDto) {
    return this.auth.activarCuenta(dto.token);
  }

  @Publico()
  @Throttle(LIMITE_AUTENTICACION)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Inicio de sesión (HU-003)' })
  @ApiOkResponse({ description: 'Devuelve access_token, refresh_token y los datos del usuario con su rol' })
  @ApiUnauthorizedResponse({ description: 'Correo o contraseña incorrectos' })
  @ApiForbiddenResponse({ description: 'Cuenta bloqueada, suspendida o pendiente de activación' })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto, { dispositivo: req.headers['user-agent'], ip: req.ip });
  }

  @Publico()
  @Throttle(LIMITE_REFRESH)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Renueva el access token con el refresh token (HU-003)' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  refrescar(@Body() dto: RefreshDto) {
    return this.auth.refrescar(dto.refresh_token);
  }

  @Publico()
  @Throttle(LIMITE_AUTENTICACION)
  @Post('recuperar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Solicita el enlace de recuperación de contraseña (HU-006)' })
  @ApiOkResponse({ description: 'Respuesta idéntica exista o no el correo' })
  solicitarRecuperacion(@Body() dto: SolicitarRecuperacionDto) {
    return this.auth.solicitarRecuperacion(dto.correo);
  }

  @Publico()
  @Throttle(LIMITE_AUTENTICACION)
  @Post('restablecer')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Restablece la contraseña con el token del correo (HU-006)' })
  @ApiOkResponse({ description: 'Contraseña cambiada y sesiones cerradas' })
  @ApiBadRequestResponse({ description: 'Token inválido, usado o vencido, o contraseña sin el formato requerido' })
  restablecer(@Body() dto: RestablecerContrasenaDto) {
    return this.auth.restablecerContrasena(dto.token, dto.nueva_contrasena);
  }

  @ApiBearerAuth()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Cierra la sesión actual (HU-003)' })
  logout(@UsuarioActual() usuario: JwtPayload) {
    return this.auth.logout(usuario.sid);
  }

  @ApiBearerAuth()
  @Get('perfil')
  @ApiOperation({ summary: 'Datos del usuario autenticado' })
  @ApiUnauthorizedResponse({ description: 'No ha iniciado sesión o la sesión fue cerrada' })
  perfil(@UsuarioActual() usuario: JwtPayload) {
    return usuario;
  }
}