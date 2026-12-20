import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiNotFoundResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, UsuarioActual } from '../auth/auth.decorators';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { ModeracionService } from './moderacion.service';
import { ListarResenasQueryDto, ModerarResenaDto } from './dto/resenas.dto';

@ApiTags('Administración · Reseñas')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin/resenas')
export class AdminResenasController {
  constructor(private readonly moderacion: ModeracionService) {}

  @Get('reportadas')
  @ApiOperation({ summary: 'Reseñas con reportes pendientes, primero las más reportadas (HU-025)' })
  listarReportadas(@Query() query: ListarResenasQueryDto) {
    return this.moderacion.listarReportadas(query);
  }

  @Post(':id/moderar')
  @HttpCode(200)
  @ApiOperation({ summary: 'Oculta, mantiene o restaura una reseña y atiende sus reportes (HU-025)' })
  @ApiNotFoundResponse({ description: 'La reseña no existe' })
  @ApiConflictResponse({ description: 'El estado de la reseña no admite esa decisión' })
  moderar(
    @Param('id', ParseUUIDPipe) id: string,
    @UsuarioActual() usuario: JwtPayload,
    @Body() dto: ModerarResenaDto,
  ) {
    return this.moderacion.moderar(id, usuario.sub, dto);
  }
}