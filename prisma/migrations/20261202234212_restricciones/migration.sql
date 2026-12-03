-- ---------- Publicación: precios, stock, elaboración y ventana de retiro
ALTER TABLE publicacion
  ADD CONSTRAINT chk_publicacion_precios
    CHECK (precio_oferta >= 0 AND precio_oferta < precio_original),
  ADD CONSTRAINT chk_publicacion_cantidad_inicial
    CHECK (cantidad_inicial >= 1),
  ADD CONSTRAINT chk_publicacion_stock
    CHECK (cantidad_disponible BETWEEN 0 AND cantidad_inicial),
  ADD CONSTRAINT chk_publicacion_elaboracion
    CHECK (fecha_elaboracion <= fecha_creacion),
  ADD CONSTRAINT chk_publicacion_ventana
    CHECK (fin_retiro > inicio_retiro);

-- ---------- Pedido: cantidades y montos válidos
ALTER TABLE pedido
  ADD CONSTRAINT chk_pedido_cantidad CHECK (cantidad > 0),
  ADD CONSTRAINT chk_pedido_montos   CHECK (precio_unitario >= 0 AND total >= 0);

-- ---------- Ticket: PIN de 6 caracteres alfanuméricos en mayúscula
ALTER TABLE ticket_retiro
  ADD CONSTRAINT chk_ticket_codigo      CHECK (codigo ~ '^[A-Z0-9]{6}$'),
  ADD CONSTRAINT chk_ticket_vencimiento CHECK (fecha_vencimiento > fecha_emision);


ALTER TABLE persona
  ADD CONSTRAINT chk_persona_telefono CHECK (telefono ~ '^[0-9]{8}$');
ALTER TABLE comercio
  ADD CONSTRAINT chk_comercio_telefono CHECK (telefono_contacto ~ '^[0-9]{8}$');
ALTER TABLE establecimiento
  ADD CONSTRAINT chk_establecimiento_telefono CHECK (telefono_contacto ~ '^[0-9]{8}$'),
  ADD CONSTRAINT chk_establecimiento_latitud  CHECK (latitud  BETWEEN -90  AND 90),
  ADD CONSTRAINT chk_establecimiento_longitud CHECK (longitud BETWEEN -180 AND 180);

-- ---------- Horario del establecimiento
ALTER TABLE horario_establecimiento
  ADD CONSTRAINT chk_horario_dia   CHECK (dia_semana BETWEEN 0 AND 6),
  ADD CONSTRAINT chk_horario_rango CHECK (hora_cierre > hora_apertura);

-- ---------- Usuario
ALTER TABLE usuario
  ADD CONSTRAINT chk_usuario_intentos CHECK (intentos_fallidos >= 0);

-- ---------- Reseñas
ALTER TABLE resena
  ADD CONSTRAINT chk_resena_calificacion CHECK (calificacion BETWEEN 1 AND 5);
ALTER TABLE foto_resena
  ADD CONSTRAINT chk_foto_resena_orden CHECK (orden BETWEEN 1 AND 3);


CREATE OR REPLACE FUNCTION fn_pedido_inmutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Los pedidos no se eliminan (pedido %)', OLD.id_pedido
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.estado IN ('CANCELADA_USUARIO', 'CANCELADA_COMERCIO') THEN
    RAISE EXCEPTION 'El pedido % está cancelado y no puede modificarse', OLD.id_pedido
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.estado = 'ENTREGADA' THEN
    IF NEW.estado <> 'EN_INCIDENCIA'
       OR (NEW.id_usuario, NEW.id_publicacion, NEW.cantidad, NEW.precio_unitario,
           NEW.total, NEW.emitido, NEW.motivo_cancelacion, NEW.cancelacion_tardia)
          IS DISTINCT FROM
          (OLD.id_usuario, OLD.id_publicacion, OLD.cantidad, OLD.precio_unitario,
           OLD.total, OLD.emitido, OLD.motivo_cancelacion, OLD.cancelacion_tardia)
    THEN
      RAISE EXCEPTION 'El pedido % ya fue entregado; solo puede pasar a EN_INCIDENCIA', OLD.id_pedido
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_pedido_inmutable
  BEFORE UPDATE OR DELETE ON pedido
  FOR EACH ROW EXECUTE FUNCTION fn_pedido_inmutable();

-- Un ticket ya canjeado (fecha_canje registrada) no puede modificarse ni eliminarse
CREATE OR REPLACE FUNCTION fn_ticket_inmutable() RETURNS trigger AS $$
BEGIN
  IF OLD.fecha_canje IS NOT NULL THEN
    RAISE EXCEPTION 'El ticket % ya fue canjeado y no puede modificarse', OLD.id_ticket
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_ticket_inmutable
  BEFORE UPDATE OR DELETE ON ticket_retiro
  FOR EACH ROW EXECUTE FUNCTION fn_ticket_inmutable();