import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { AdminIncidenciasService } from './admin-incidencias.service';
import { ReactivarComercioDto, SuspenderComercioDto } from './dto/admin-incidencias.dto';

@ApiTags('Administración · Comercios')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin/comercios')
export class AdminSuspensionController {
  constructor(private readonly incidencias: AdminIncidenciasService) {}

  @Post(':id/suspender')
  @HttpCode(200)
  @ApiOperation({ summary: 'Suspende un comercio activo: oculta sus publicaciones y cancela sus reservas pendientes' })
  @ApiOkResponse({ description: 'Comercio SUSPENDIDO con el número de publicaciones y reservas afectadas' })
  @ApiNotFoundResponse({ description: 'El comercio no existe' })
  @ApiConflictResponse({ description: 'El comercio no está activo' })
  suspender(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: SuspenderComercioDto,
  ) {
    return this.incidencias.suspenderComercio(id, usuario.sub, dto.motivo);
  }

  @Post(':id/reactivar')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reactiva un comercio suspendido (D5); debe volver a publicar sus ofertas' })
  @ApiOkResponse({ description: 'Comercio ACTIVO' })
  @ApiNotFoundResponse({ description: 'El comercio no existe' })
  @ApiConflictResponse({ description: 'El comercio no está suspendido' })
  reactivar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReactivarComercioDto) {
    return this.incidencias.reactivarComercio(id, dto.motivo);
  }
}