---
name: Supabase connection safety
description: El acceso MCP disponible no necesariamente corresponde a la base configurada en esta app
---

Verificar que el proyecto accesible por Supabase MCP sea el mismo que utiliza la aplicación antes de ejecutar cambios.

**Why:** Una conexión anterior daba acceso a un proyecto distinto al configurado en la app y no contenía su tabla de ventas. Por eso, una integración conectada no basta para demostrar que apunta a la base correcta.

**How to apply:** Usar comprobaciones que no expongan claves ni valores de Secrets. No aplicar migraciones ni corregir datos en el proyecto MCP sin confirmar la coincidencia. Repetir la comparación cuando se reemplace o autorice nuevamente la integración.
