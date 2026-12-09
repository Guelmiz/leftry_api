-- AlterTable
ALTER TABLE "pedido" ADD COLUMN     "monto_comision" DECIMAL(10,2),
ADD COLUMN     "porcentaje_comision" DECIMAL(5,2);

-- Integridad de la comisión (HU-010 / HU-019)
ALTER TABLE "pedido"
  ADD CONSTRAINT "ck_pedido_porcentaje_comision"
    CHECK ("porcentaje_comision" IS NULL OR "porcentaje_comision" BETWEEN 0 AND 100),
  ADD CONSTRAINT "ck_pedido_monto_comision"
    CHECK ("monto_comision" IS NULL OR ("monto_comision" >= 0 AND "monto_comision" <= "total"));