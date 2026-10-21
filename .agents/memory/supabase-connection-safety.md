---
name: Supabase connection safety
description: El acceso MCP disponible no necesariamente corresponde a la base configurada en esta app
---

Verificar que el proyecto accesible por Supabase MCP sea el mismo que utiliza la aplicación antes de ejecutar cambios.

**Why:** Se comprobó que el único proyecto visible por MCP no coincidía con el configurado en la app y no contenía su tabla de ventas. La API de la app sí respondía para ventas y bloqueos.

**How to apply:** Usar comprobaciones que no expongan claves ni valores de Secrets. No aplicar migraciones ni corregir datos en el proyecto MCP sin confirmar la coincidencia.
