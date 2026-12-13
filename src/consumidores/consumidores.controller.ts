import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { ConsumidoresService } from './consumidores.service';
import { ActualizarPerfilConsumidorDto, PreferenciasDto } from './dto/consumidor.dto';

@ApiTags('Consumidor')
@ApiBearerAuth()
@Roles('CONSUMIDOR')
@Controller('consumidor')
export class ConsumidoresController {
  constructor(private readonly consumidores: ConsumidoresService) {}

  @Get('preferencias')
  @ApiOperation({ summary: 'Categorías de producto con las preferidas marcadas (HU-005)' })
  @ApiOkResponse({ description: 'Lista de categorías activas con el campo "seleccionada"' })
  obtenerPreferencias(@UsuarioActual() usuario: JwtPayload) {
    return this.consumidores.obtenerPreferencias(usuario.sub);
  }

  @Put('preferencias')
  @ApiOperation({ summary: 'Reemplaza las categorías preferidas; lista vacía = sin preferencias (HU-005)' })
  @ApiOkResponse({ description: 'Preferencias guardadas' })
  @ApiBadRequestResponse({ description: 'Categorías inexistentes o inactivas' })
  reemplazarPreferencias(@UsuarioActual() usuario: JwtPayload, @Body() dto: PreferenciasDto) {
    return this.consumidores.reemplazarPreferencias(usuario.sub, dto.categorias);
  }

  @Patch('perfil')
  @ApiOperation({ summary: 'Edita los datos personales del consumidor (HU-005)' })
  @ApiOkResponse({ description: 'Perfil actualizado' })
  @ApiBadRequestResponse({ description: 'Sin cambios o datos inválidos' })
  actualizarPerfil(@UsuarioActual() usuario: JwtPayload, @Body() dto: ActualizarPerfilConsumidorDto) {
    return this.consumidores.actualizarPerfil(usuario.sub, dto);
  }
}