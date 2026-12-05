import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { OfertasService } from './ofertas.service';
import { Publico } from '../auth/auth.decorators';
import { CatalogoQueryDto } from './dto/catalogo-query.dto';

@ApiTags('Ofertas (consumidor)')
@Publico() // se explora sin iniciar sesión; el login se exige al reservar (HU-015)
@Controller('ofertas')
export class OfertasController {
  constructor(private readonly ofertas: OfertasService) {}

  @Get()
  @ApiOperation({ summary: 'Catálogo de ofertas vigentes, con filtros por distancia, categoría y calificación (HU-013)' })
  @ApiOkResponse({ description: 'Tarjetas del catálogo; con ubicación, ordenadas por distancia' })
  @ApiBadRequestResponse({ description: 'Filtros inválidos (radio distinto de 1, 3 o 5; latitud sin longitud)' })
  listar(@Query() filtros: CatalogoQueryDto) {
    return this.ofertas.listar(filtros);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Vista detallada de una oferta antes de reservar (HU-014)' })
  @ApiOkResponse({ description: 'Detalle con disponible_para_reservar, política de cancelación y reseñas recientes' })
  @ApiNotFoundResponse({ description: 'La oferta no existe o ya no está disponible' })
  detalle(@Param('id', ParseUUIDPipe) idPublicacion: string) {
    return this.ofertas.obtenerDetalle(idPublicacion);
  }
}