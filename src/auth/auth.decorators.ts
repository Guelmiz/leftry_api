import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { TD_Rol } from '../generated/prisma/enums';
import { JwtPayload } from './interfaces/jwt-payload.interface';

export const ES_PUBLICO = 'esPublico';
export const ROLES_KEY = 'roles';


export const Publico = () => SetMetadata(ES_PUBLICO, true);

export const Roles = (...roles: TD_Rol[]) => SetMetadata(ROLES_KEY, roles);

export const UsuarioActual = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): JwtPayload => ctx.switchToHttp().getRequest().usuario,
);