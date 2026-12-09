/** Eventos internos del dominio que alimentan el tiempo real */
export const EVENTOS = {
  RESERVA_CREADA: 'reserva.creada',
  STOCK_CAMBIADO: 'publicacion.stock-cambiado',
  PEDIDO_ENTREGADO: 'pedido.entregado',
  RESERVA_CANCELADA: 'reserva.cancelada',
} as const;

export interface ReservaCreadaEvento {
  id_pedido: string;
  id_publicacion: string;
}

export interface StockCambiadoEvento {
  id_publicacion: string;
}

export interface PedidoEntregadoEvento {
  id_pedido: string;
  id_establecimiento: string;
}
export interface ReservaCanceladaEvento {
  id_pedido: string;
  id_establecimiento: string;
}