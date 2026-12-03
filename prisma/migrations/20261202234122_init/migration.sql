-- CreateEnum
CREATE TYPE "td_rol" AS ENUM ('CONSUMIDOR', 'REPRESENTANTE', 'ENCARGADO', 'ADMIN');

-- CreateEnum
CREATE TYPE "te_cuenta" AS ENUM ('PENDIENTE_ACTIVACION', 'ACTIVA', 'BLOQUEADA', 'SUSPENDIDA');

-- CreateEnum
CREATE TYPE "te_comercio" AS ENUM ('PENDIENTE_VALIDACION', 'ACTIVO', 'RECHAZADO', 'SUSPENDIDO');

-- CreateEnum
CREATE TYPE "td_sede" AS ENUM ('CASA_MATRIZ', 'SUCURSAL');

-- CreateEnum
CREATE TYPE "te_establecimiento" AS ENUM ('ACTIVO', 'SUSPENDIDO');

-- CreateEnum
CREATE TYPE "td_alergeno" AS ENUM ('GLUTEN', 'LACTEOS', 'MANI', 'MARISCOS', 'HUEVO', 'SOYA', 'NUECES', 'OTRO');

-- CreateEnum
CREATE TYPE "te_publicacion" AS ENUM ('ACTIVA', 'PAUSADA', 'AGOTADA', 'EXPIRADA', 'SUSPENDIDA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "te_pedido" AS ENUM ('PENDIENTE_RETIRO', 'ENTREGADA', 'CANCELADA_USUARIO', 'CANCELADA_COMERCIO', 'NO_RETIRADA', 'EN_INCIDENCIA', 'NO_ENTREGADA');

-- CreateEnum
CREATE TYPE "te_incidencia" AS ENUM ('ABIERTA', 'EN_REVISION', 'CERRADA');

-- CreateEnum
CREATE TYPE "td_resultado_incidencia" AS ENUM ('SIN_PENALIZACION', 'PENALIZAR_COMERCIO', 'PENALIZAR_CONSUMIDOR');

-- CreateEnum
CREATE TYPE "td_origen_incidencia" AS ENUM ('COMERCIO', 'CONSUMIDOR');

-- CreateEnum
CREATE TYPE "td_prioridad" AS ENUM ('BAJA', 'MEDIA', 'ALTA');

-- CreateEnum
CREATE TYPE "td_notificacion" AS ENUM ('NUEVO_PEDIDO', 'PEDIDO_CANCELADO_COMERCIO', 'PEDIDO_ENTREGADO', 'CUENTA_SUSPENDIDA', 'COMERCIO_SUSPENDIDO', 'INCIDENCIA_RESUELTA', 'RESENA_RESPONDIDA', 'RESENA_MODERADA');

-- CreateEnum
CREATE TYPE "te_resena" AS ENUM ('PUBLICADA', 'OCULTA');

-- CreateEnum
CREATE TYPE "td_motivo_reporte" AS ENUM ('LENGUAJE_OFENSIVO', 'INFORMACION_FALSA', 'CONTENIDO_NO_RELACIONADO');

-- CreateEnum
CREATE TYPE "te_reporte" AS ENUM ('PENDIENTE', 'ATENDIDO');

-- CreateEnum
CREATE TYPE "td_token" AS ENUM ('VERIFICAR_CORREO', 'RECUPERAR_CONTRASENA');

-- CreateTable
CREATE TABLE "persona" (
    "id_persona" UUID NOT NULL,
    "nombre_completo" VARCHAR(150) NOT NULL,
    "cedula" VARCHAR(17),
    "telefono" VARCHAR(8) NOT NULL,
    "fecha_nac" DATE,

    CONSTRAINT "persona_pkey" PRIMARY KEY ("id_persona")
);

-- CreateTable
CREATE TABLE "usuario" (
    "id_usuario" UUID NOT NULL,
    "correo" VARCHAR(120) NOT NULL,
    "contrasena_hash" VARCHAR(255) NOT NULL,
    "rol" "td_rol" NOT NULL DEFAULT 'CONSUMIDOR',
    "estado_cuenta" "te_cuenta" NOT NULL DEFAULT 'PENDIENTE_ACTIVACION',
    "intentos_fallidos" INTEGER NOT NULL DEFAULT 0,
    "bloqueado_hasta" TIMESTAMPTZ(6),
    "suspendido_hasta" TIMESTAMPTZ(6),
    "direccion_referencia" TEXT,
    "acepto_terminos_at" TIMESTAMPTZ(6) NOT NULL,
    "version_terminos" VARCHAR(10) NOT NULL,
    "fecha_registro" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultima_sesion" TIMESTAMPTZ(6),

    CONSTRAINT "usuario_pkey" PRIMARY KEY ("id_usuario")
);

-- CreateTable
CREATE TABLE "sesion" (
    "id_sesion" UUID NOT NULL,
    "id_usuario" UUID NOT NULL,
    "refresh_token_hash" VARCHAR(255) NOT NULL,
    "dispositivo" VARCHAR(150),
    "ip" VARCHAR(45),
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira_at" TIMESTAMPTZ(6) NOT NULL,
    "revocada" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "sesion_pkey" PRIMARY KEY ("id_sesion")
);

-- CreateTable
CREATE TABLE "token_verificacion" (
    "id_token" UUID NOT NULL,
    "id_usuario" UUID NOT NULL,
    "tipo" "td_token" NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "expira_at" TIMESTAMPTZ(6) NOT NULL,
    "usado" BOOLEAN NOT NULL DEFAULT false,
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "token_verificacion_pkey" PRIMARY KEY ("id_token")
);

-- CreateTable
CREATE TABLE "preferencia_categoria" (
    "id_usuario" UUID NOT NULL,
    "id_categoria_producto" INTEGER NOT NULL,
    "fecha_registro" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "preferencia_categoria_pkey" PRIMARY KEY ("id_usuario","id_categoria_producto")
);

-- CreateTable
CREATE TABLE "notificacion" (
    "id_notificacion" UUID NOT NULL,
    "id_usuario" UUID NOT NULL,
    "id_pedido" UUID,
    "tipo" "td_notificacion" NOT NULL,
    "titulo" VARCHAR(120) NOT NULL,
    "mensaje" TEXT NOT NULL,
    "leida" BOOLEAN NOT NULL DEFAULT false,
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notificacion_pkey" PRIMARY KEY ("id_notificacion")
);

-- CreateTable
CREATE TABLE "categoria_comercio" (
    "id_categoria_comercio" SERIAL NOT NULL,
    "nombre_categoria" VARCHAR(60) NOT NULL,
    "estado" BOOLEAN NOT NULL DEFAULT true,
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categoria_comercio_pkey" PRIMARY KEY ("id_categoria_comercio")
);

-- CreateTable
CREATE TABLE "comercio" (
    "id_comercio" UUID NOT NULL,
    "id_categoria_comercio" INTEGER NOT NULL,
    "id_representante" UUID NOT NULL,
    "nombre_comercio" VARCHAR(120) NOT NULL,
    "razon_social" VARCHAR(150) NOT NULL,
    "ruc" VARCHAR(17) NOT NULL,
    "correo_contacto" VARCHAR(120) NOT NULL,
    "telefono_contacto" VARCHAR(8) NOT NULL,
    "logo_url" VARCHAR(255),
    "estado" "te_comercio" NOT NULL DEFAULT 'PENDIENTE_VALIDACION',
    "motivo_estado" TEXT,
    "fecha_cambio_estado" TIMESTAMPTZ(6),

    CONSTRAINT "comercio_pkey" PRIMARY KEY ("id_comercio")
);

-- CreateTable
CREATE TABLE "departamento" (
    "id_departamento" SERIAL NOT NULL,
    "nombre_departamento" VARCHAR(60) NOT NULL,
    "estado" BOOLEAN NOT NULL DEFAULT true,
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "departamento_pkey" PRIMARY KEY ("id_departamento")
);

-- CreateTable
CREATE TABLE "municipio" (
    "id_municipio" SERIAL NOT NULL,
    "id_departamento" INTEGER NOT NULL,
    "nombre_municipio" VARCHAR(60) NOT NULL,
    "estado" BOOLEAN NOT NULL DEFAULT true,
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "municipio_pkey" PRIMARY KEY ("id_municipio")
);

-- CreateTable
CREATE TABLE "establecimiento" (
    "id_establecimiento" UUID NOT NULL,
    "id_comercio" UUID NOT NULL,
    "id_encargado" UUID NOT NULL,
    "id_municipio" INTEGER NOT NULL,
    "nombre_establecimiento" VARCHAR(120) NOT NULL,
    "tipo_sede" "td_sede" NOT NULL,
    "descripcion" TEXT,
    "telefono_contacto" VARCHAR(8) NOT NULL,
    "portada_url" VARCHAR(255),
    "direccion" TEXT NOT NULL,
    "latitud" DECIMAL(9,6) NOT NULL,
    "longitud" DECIMAL(9,6) NOT NULL,
    "estado" "te_establecimiento" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "establecimiento_pkey" PRIMARY KEY ("id_establecimiento")
);

-- CreateTable
CREATE TABLE "horario_establecimiento" (
    "id_horario" UUID NOT NULL,
    "id_establecimiento" UUID NOT NULL,
    "dia_semana" SMALLINT NOT NULL,
    "hora_apertura" TIME(0) NOT NULL,
    "hora_cierre" TIME(0) NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "horario_establecimiento_pkey" PRIMARY KEY ("id_horario")
);

-- CreateTable
CREATE TABLE "categoria_producto" (
    "id_categoria_producto" SERIAL NOT NULL,
    "nombre_categoria" VARCHAR(60) NOT NULL,
    "descripcion" TEXT,
    "icono_url" VARCHAR(255),
    "estado" BOOLEAN NOT NULL DEFAULT true,
    "fecha_registro" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categoria_producto_pkey" PRIMARY KEY ("id_categoria_producto")
);

-- CreateTable
CREATE TABLE "producto" (
    "id_producto" UUID NOT NULL,
    "id_establecimiento" UUID NOT NULL,
    "id_categoria_producto" INTEGER NOT NULL,
    "titulo" VARCHAR(120) NOT NULL,
    "descripcion" TEXT,
    "ingredientes" TEXT,
    "alergenos" "td_alergeno"[] DEFAULT ARRAY[]::"td_alergeno"[],
    "imagen_url" VARCHAR(255),
    "fecha_registro" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estado" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "producto_pkey" PRIMARY KEY ("id_producto")
);

-- CreateTable
CREATE TABLE "publicacion" (
    "id_publicacion" UUID NOT NULL,
    "id_producto" UUID NOT NULL,
    "precio_original" DECIMAL(10,2) NOT NULL,
    "precio_oferta" DECIMAL(10,2) NOT NULL,
    "cantidad_inicial" INTEGER NOT NULL,
    "cantidad_disponible" INTEGER NOT NULL,
    "fecha_elaboracion" TIMESTAMPTZ(6) NOT NULL,
    "inicio_retiro" TIMESTAMPTZ(6) NOT NULL,
    "fin_retiro" TIMESTAMPTZ(6) NOT NULL,
    "estado" "te_publicacion" NOT NULL DEFAULT 'ACTIVA',
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "publicacion_pkey" PRIMARY KEY ("id_publicacion")
);

-- CreateTable
CREATE TABLE "historial_publicacion" (
    "id_historial" UUID NOT NULL,
    "id_publicacion" UUID NOT NULL,
    "id_usuario" UUID NOT NULL,
    "estado_anterior" "te_publicacion",
    "estado_nuevo" "te_publicacion" NOT NULL,
    "fecha" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "observacion" TEXT,

    CONSTRAINT "historial_publicacion_pkey" PRIMARY KEY ("id_historial")
);

-- CreateTable
CREATE TABLE "pedido" (
    "id_pedido" UUID NOT NULL,
    "id_usuario" UUID NOT NULL,
    "id_publicacion" UUID NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "precio_unitario" DECIMAL(10,2) NOT NULL,
    "total" DECIMAL(10,2) NOT NULL,
    "emitido" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estado" "te_pedido" NOT NULL DEFAULT 'PENDIENTE_RETIRO',
    "motivo_cancelacion" TEXT,
    "cancelacion_tardia" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "pedido_pkey" PRIMARY KEY ("id_pedido")
);

-- CreateTable
CREATE TABLE "ticket_retiro" (
    "id_ticket" UUID NOT NULL,
    "id_pedido" UUID NOT NULL,
    "codigo" CHAR(6) NOT NULL,
    "fecha_emision" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_vencimiento" TIMESTAMPTZ(6) NOT NULL,
    "fecha_canje" TIMESTAMPTZ(6),

    CONSTRAINT "ticket_retiro_pkey" PRIMARY KEY ("id_ticket")
);

-- CreateTable
CREATE TABLE "historial_pedido" (
    "id_historial" UUID NOT NULL,
    "id_pedido" UUID NOT NULL,
    "id_usuario" UUID NOT NULL,
    "estado_anterior" "te_pedido",
    "estado_nuevo" "te_pedido" NOT NULL,
    "fecha" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "observacion" TEXT,

    CONSTRAINT "historial_pedido_pkey" PRIMARY KEY ("id_historial")
);

-- CreateTable
CREATE TABLE "categoria_incidencia" (
    "id_categoria_incidencia" SERIAL NOT NULL,
    "nombre_categoria" VARCHAR(60) NOT NULL,
    "origen" "td_origen_incidencia" NOT NULL,
    "prioridad" "td_prioridad" NOT NULL DEFAULT 'MEDIA',
    "estado" BOOLEAN NOT NULL DEFAULT true,
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categoria_incidencia_pkey" PRIMARY KEY ("id_categoria_incidencia")
);

-- CreateTable
CREATE TABLE "incidencia" (
    "id_incidencia" UUID NOT NULL,
    "id_pedido" UUID NOT NULL,
    "id_categoria_incidencia" INTEGER NOT NULL,
    "id_reportado_por" UUID NOT NULL,
    "id_resuelto_por" UUID,
    "descripcion" TEXT NOT NULL,
    "evidencia_url" VARCHAR(255),
    "estado" "te_incidencia" NOT NULL DEFAULT 'ABIERTA',
    "resultado" "td_resultado_incidencia",
    "notas_auditoria" TEXT,
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_resolucion" TIMESTAMPTZ(6),

    CONSTRAINT "incidencia_pkey" PRIMARY KEY ("id_incidencia")
);

-- CreateTable
CREATE TABLE "resena" (
    "id_resena" UUID NOT NULL,
    "id_usuario" UUID NOT NULL,
    "id_establecimiento" UUID NOT NULL,
    "id_moderador" UUID,
    "calificacion" SMALLINT NOT NULL,
    "comentario" TEXT,
    "respuesta" TEXT,
    "fecha_respuesta" TIMESTAMPTZ(6),
    "estado" "te_resena" NOT NULL DEFAULT 'PUBLICADA',
    "motivo_moderacion" TEXT,
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_edicion" TIMESTAMPTZ(6),
    "fecha_moderacion" TIMESTAMPTZ(6),

    CONSTRAINT "resena_pkey" PRIMARY KEY ("id_resena")
);

-- CreateTable
CREATE TABLE "foto_resena" (
    "id_foto" UUID NOT NULL,
    "id_resena" UUID NOT NULL,
    "url" VARCHAR(255) NOT NULL,
    "orden" SMALLINT NOT NULL,

    CONSTRAINT "foto_resena_pkey" PRIMARY KEY ("id_foto")
);

-- CreateTable
CREATE TABLE "reporte_resena" (
    "id_reporte" UUID NOT NULL,
    "id_resena" UUID NOT NULL,
    "id_usuario" UUID NOT NULL,
    "motivo" "td_motivo_reporte" NOT NULL,
    "descripcion" TEXT,
    "estado" "te_reporte" NOT NULL DEFAULT 'PENDIENTE',
    "fecha_creacion" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reporte_resena_pkey" PRIMARY KEY ("id_reporte")
);

-- CreateIndex
CREATE UNIQUE INDEX "persona_cedula_key" ON "persona"("cedula");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_correo_key" ON "usuario"("correo");

-- CreateIndex
CREATE INDEX "usuario_rol_idx" ON "usuario"("rol");

-- CreateIndex
CREATE INDEX "sesion_id_usuario_idx" ON "sesion"("id_usuario");

-- CreateIndex
CREATE INDEX "token_verificacion_id_usuario_tipo_idx" ON "token_verificacion"("id_usuario", "tipo");

-- CreateIndex
CREATE INDEX "notificacion_id_usuario_leida_idx" ON "notificacion"("id_usuario", "leida");

-- CreateIndex
CREATE UNIQUE INDEX "categoria_comercio_nombre_categoria_key" ON "categoria_comercio"("nombre_categoria");

-- CreateIndex
CREATE UNIQUE INDEX "comercio_razon_social_key" ON "comercio"("razon_social");

-- CreateIndex
CREATE UNIQUE INDEX "comercio_ruc_key" ON "comercio"("ruc");

-- CreateIndex
CREATE UNIQUE INDEX "comercio_correo_contacto_key" ON "comercio"("correo_contacto");

-- CreateIndex
CREATE INDEX "comercio_estado_idx" ON "comercio"("estado");

-- CreateIndex
CREATE INDEX "comercio_id_representante_idx" ON "comercio"("id_representante");

-- CreateIndex
CREATE UNIQUE INDEX "departamento_nombre_departamento_key" ON "departamento"("nombre_departamento");

-- CreateIndex
CREATE UNIQUE INDEX "municipio_id_departamento_nombre_municipio_key" ON "municipio"("id_departamento", "nombre_municipio");

-- CreateIndex
CREATE INDEX "establecimiento_id_comercio_idx" ON "establecimiento"("id_comercio");

-- CreateIndex
CREATE INDEX "establecimiento_id_encargado_idx" ON "establecimiento"("id_encargado");

-- CreateIndex
CREATE INDEX "establecimiento_id_municipio_idx" ON "establecimiento"("id_municipio");

-- CreateIndex
CREATE INDEX "horario_establecimiento_id_establecimiento_dia_semana_idx" ON "horario_establecimiento"("id_establecimiento", "dia_semana");

-- CreateIndex
CREATE UNIQUE INDEX "categoria_producto_nombre_categoria_key" ON "categoria_producto"("nombre_categoria");

-- CreateIndex
CREATE INDEX "producto_id_establecimiento_idx" ON "producto"("id_establecimiento");

-- CreateIndex
CREATE INDEX "producto_id_categoria_producto_idx" ON "producto"("id_categoria_producto");

-- CreateIndex
CREATE INDEX "publicacion_estado_fin_retiro_idx" ON "publicacion"("estado", "fin_retiro");

-- CreateIndex
CREATE INDEX "publicacion_id_producto_idx" ON "publicacion"("id_producto");

-- CreateIndex
CREATE INDEX "historial_publicacion_id_publicacion_idx" ON "historial_publicacion"("id_publicacion");

-- CreateIndex
CREATE INDEX "pedido_id_usuario_estado_idx" ON "pedido"("id_usuario", "estado");

-- CreateIndex
CREATE INDEX "pedido_id_publicacion_estado_idx" ON "pedido"("id_publicacion", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_retiro_id_pedido_key" ON "ticket_retiro"("id_pedido");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_retiro_codigo_key" ON "ticket_retiro"("codigo");

-- CreateIndex
CREATE INDEX "historial_pedido_id_pedido_idx" ON "historial_pedido"("id_pedido");

-- CreateIndex
CREATE UNIQUE INDEX "categoria_incidencia_nombre_categoria_key" ON "categoria_incidencia"("nombre_categoria");

-- CreateIndex
CREATE INDEX "incidencia_estado_fecha_creacion_idx" ON "incidencia"("estado", "fecha_creacion");

-- CreateIndex
CREATE INDEX "incidencia_id_pedido_idx" ON "incidencia"("id_pedido");

-- CreateIndex
CREATE INDEX "resena_id_establecimiento_estado_idx" ON "resena"("id_establecimiento", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "resena_id_usuario_id_establecimiento_key" ON "resena"("id_usuario", "id_establecimiento");

-- CreateIndex
CREATE UNIQUE INDEX "foto_resena_id_resena_orden_key" ON "foto_resena"("id_resena", "orden");

-- CreateIndex
CREATE INDEX "reporte_resena_estado_fecha_creacion_idx" ON "reporte_resena"("estado", "fecha_creacion");

-- CreateIndex
CREATE UNIQUE INDEX "reporte_resena_id_resena_id_usuario_key" ON "reporte_resena"("id_resena", "id_usuario");

-- AddForeignKey
ALTER TABLE "usuario" ADD CONSTRAINT "usuario_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "persona"("id_persona") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sesion" ADD CONSTRAINT "sesion_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "token_verificacion" ADD CONSTRAINT "token_verificacion_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preferencia_categoria" ADD CONSTRAINT "preferencia_categoria_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preferencia_categoria" ADD CONSTRAINT "preferencia_categoria_id_categoria_producto_fkey" FOREIGN KEY ("id_categoria_producto") REFERENCES "categoria_producto"("id_categoria_producto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificacion" ADD CONSTRAINT "notificacion_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificacion" ADD CONSTRAINT "notificacion_id_pedido_fkey" FOREIGN KEY ("id_pedido") REFERENCES "pedido"("id_pedido") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comercio" ADD CONSTRAINT "comercio_id_categoria_comercio_fkey" FOREIGN KEY ("id_categoria_comercio") REFERENCES "categoria_comercio"("id_categoria_comercio") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comercio" ADD CONSTRAINT "comercio_id_representante_fkey" FOREIGN KEY ("id_representante") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "municipio" ADD CONSTRAINT "municipio_id_departamento_fkey" FOREIGN KEY ("id_departamento") REFERENCES "departamento"("id_departamento") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "establecimiento" ADD CONSTRAINT "establecimiento_id_comercio_fkey" FOREIGN KEY ("id_comercio") REFERENCES "comercio"("id_comercio") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "establecimiento" ADD CONSTRAINT "establecimiento_id_encargado_fkey" FOREIGN KEY ("id_encargado") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "establecimiento" ADD CONSTRAINT "establecimiento_id_municipio_fkey" FOREIGN KEY ("id_municipio") REFERENCES "municipio"("id_municipio") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "horario_establecimiento" ADD CONSTRAINT "horario_establecimiento_id_establecimiento_fkey" FOREIGN KEY ("id_establecimiento") REFERENCES "establecimiento"("id_establecimiento") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "producto" ADD CONSTRAINT "producto_id_establecimiento_fkey" FOREIGN KEY ("id_establecimiento") REFERENCES "establecimiento"("id_establecimiento") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "producto" ADD CONSTRAINT "producto_id_categoria_producto_fkey" FOREIGN KEY ("id_categoria_producto") REFERENCES "categoria_producto"("id_categoria_producto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publicacion" ADD CONSTRAINT "publicacion_id_producto_fkey" FOREIGN KEY ("id_producto") REFERENCES "producto"("id_producto") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_publicacion" ADD CONSTRAINT "historial_publicacion_id_publicacion_fkey" FOREIGN KEY ("id_publicacion") REFERENCES "publicacion"("id_publicacion") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_publicacion" ADD CONSTRAINT "historial_publicacion_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedido" ADD CONSTRAINT "pedido_id_publicacion_fkey" FOREIGN KEY ("id_publicacion") REFERENCES "publicacion"("id_publicacion") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_retiro" ADD CONSTRAINT "ticket_retiro_id_pedido_fkey" FOREIGN KEY ("id_pedido") REFERENCES "pedido"("id_pedido") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_pedido" ADD CONSTRAINT "historial_pedido_id_pedido_fkey" FOREIGN KEY ("id_pedido") REFERENCES "pedido"("id_pedido") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_pedido" ADD CONSTRAINT "historial_pedido_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidencia" ADD CONSTRAINT "incidencia_id_pedido_fkey" FOREIGN KEY ("id_pedido") REFERENCES "pedido"("id_pedido") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidencia" ADD CONSTRAINT "incidencia_id_categoria_incidencia_fkey" FOREIGN KEY ("id_categoria_incidencia") REFERENCES "categoria_incidencia"("id_categoria_incidencia") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidencia" ADD CONSTRAINT "incidencia_id_reportado_por_fkey" FOREIGN KEY ("id_reportado_por") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidencia" ADD CONSTRAINT "incidencia_id_resuelto_por_fkey" FOREIGN KEY ("id_resuelto_por") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resena" ADD CONSTRAINT "resena_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resena" ADD CONSTRAINT "resena_id_establecimiento_fkey" FOREIGN KEY ("id_establecimiento") REFERENCES "establecimiento"("id_establecimiento") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resena" ADD CONSTRAINT "resena_id_moderador_fkey" FOREIGN KEY ("id_moderador") REFERENCES "usuario"("id_usuario") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "foto_resena" ADD CONSTRAINT "foto_resena_id_resena_fkey" FOREIGN KEY ("id_resena") REFERENCES "resena"("id_resena") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reporte_resena" ADD CONSTRAINT "reporte_resena_id_resena_fkey" FOREIGN KEY ("id_resena") REFERENCES "resena"("id_resena") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reporte_resena" ADD CONSTRAINT "reporte_resena_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuario"("id_usuario") ON DELETE RESTRICT ON UPDATE CASCADE;
