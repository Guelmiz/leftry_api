import type { TD_Rol } from '../../generated/prisma/enums';

export interface JwtPayload {
  sub: string; // id_usuario
  rol: TD_Rol;
  sid: string; // id_sesion
}