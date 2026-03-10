#!/usr/bin/env node
/**
 * Script para corregir sale_items con cantidades decimales incorrectas.
 *
 * El bug (ya corregido en código): en ventas mixtas vale+otro, las cantidades
 * se multiplicaban por (nonValeAmount / totalAmount), produciendo decimales.
 *
 * Este script usa los tickets guardados en Supabase Storage como fuente de
 * verdad para restaurar las cantidades enteras originales.
 *
 * Uso:
 *   SUPABASE_ADMIN_EMAIL=admin@... SUPABASE_ADMIN_PASSWORD=... node scripts/fix-decimal-quantities.js
 *
 * También se puede correr en modo DRY-RUN (sin escribir cambios):
 *   DRY_RUN=true node scripts/fix-decimal-quantities.js
 */

const { createClient } = require('@supabase/supabase-js');
const https = require('https');
const http = require('http');

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
const ADMIN_EMAIL = process.env.SUPABASE_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.SUPABASE_ADMIN_PASSWORD;
const DRY_RUN = process.env.DRY_RUN === 'true';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('❌ Faltan VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY');
  process.exit(1);
}

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('❌ Faltan SUPABASE_ADMIN_EMAIL o SUPABASE_ADMIN_PASSWORD');
  console.error('   Ejecuta con: SUPABASE_ADMIN_EMAIL=... SUPABASE_ADMIN_PASSWORD=... node scripts/fix-decimal-quantities.js');
  process.exit(1);
}

if (DRY_RUN) {
  console.log('⚠️  MODO DRY-RUN: no se escribirán cambios a la base de datos\n');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ─── Helpers ────────────────────────────────────────────────────────────────

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    lib.get(url, (res) => {
      if (res.statusCode === 404 || res.statusCode === 400) {
        resolve(null);
        res.resume();
        return;
      }
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve(data));
    }).on('error', () => resolve(null));
  });
}

/**
 * Descarga el ticket de Storage. Prueba varias variantes del nombre.
 */
async function downloadTicket(saleId) {
  const baseUrl = `${SUPABASE_URL}/storage/v1/object/public/Tickets`;
  const candidates = [
    `${baseUrl}/Ticket_${saleId}.txt`,
    `${baseUrl}/Ticket_Credito_Cliente_${saleId}.txt`,
    `${baseUrl}/Ticket_Credito_Caja_${saleId}.txt`,
    `${baseUrl}/PreTicket_${saleId}.txt`,
  ];

  for (const url of candidates) {
    const text = await fetchUrl(url);
    if (text && text.trim().length > 0) {
      return { url, text };
    }
  }
  return null;
}

/**
 * Parsea el bloque PRODUCTOS del ticket.
 * Formato de línea de producto:
 *   2.000   TORONJA           $  390.00 $  780.00
 *   1.000   NECTARIN ROJO GEO $  360.00 $  360.00
 */
function parseTicketProducts(text) {
  const products = [];

  // Buscar bloque entre guiones que contiene los productos
  const lines = text.split('\n');
  let inProductBlock = false;
  let dashCount = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (line.startsWith('---------') || line.startsWith('=========')) {
      dashCount++;
      if (dashCount === 1) { inProductBlock = true; continue; }
      if (dashCount === 2) { inProductBlock = false; continue; }
    }

    if (!inProductBlock) continue;

    // Saltar líneas de encabezado (CANT. PRODUCTO ...)
    if (/^CANT\./i.test(line)) continue;
    if (line.length === 0) continue;

    // Línea de producto: cantidad decimal + espacio + nombre + precio unit + total
    // Cantidad siempre tiene 3 decimales: 2.000, 1.000, etc.
    const match = line.match(/^(\d+\.\d{3})\s+(.+?)\s+\$\s*([\d,]+\.\d{2})\s+\$\s*([\d,]+\.\d{2})/);
    if (match) {
      products.push({
        qty: parseFloat(match[1]),
        name: match[2].trim(),
        unitPrice: parseFloat(match[3].replace(',', '')),
        total: parseFloat(match[4].replace(',', '')),
      });
    }
  }

  return products;
}

// ─── Lógica principal ────────────────────────────────────────────────────────

async function run() {
  console.log('🔐 Autenticando en Supabase...');
  const { error: authError } = await supabase.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  });

  if (authError) {
    console.error('❌ Error de autenticación:', authError.message);
    process.exit(1);
  }
  console.log('✅ Autenticado correctamente\n');

  // Paso 1: buscar todos los sale_items con quantity < 1
  console.log('🔍 Buscando sale_items con cantidades decimales < 1...');
  const { data: affectedItems, error: fetchError } = await supabase
    .from('sale_items')
    .select('id, sale_id, product_id, product_name, quantity, price, total, created_at')
    .lt('quantity', 1)
    .order('sale_id')
    .order('created_at');

  if (fetchError) {
    console.error('❌ Error consultando sale_items:', fetchError.message);
    process.exit(1);
  }

  if (!affectedItems || affectedItems.length === 0) {
    console.log('✅ No se encontraron sale_items con cantidades decimales. Nada que corregir.');
    return;
  }

  // Agrupar por sale_id
  const bySale = {};
  for (const item of affectedItems) {
    if (!bySale[item.sale_id]) bySale[item.sale_id] = [];
    bySale[item.sale_id].push(item);
  }

  const saleIds = Object.keys(bySale);
  console.log(`📋 Encontrados ${affectedItems.length} items en ${saleIds.length} ventas\n`);

  const stats = {
    salesFixed: 0,
    itemsFixed: 0,
    salesNoTicket: 0,
    salesFallback: 0,
    errors: [],
  };

  // Paso 2: procesar cada venta
  for (const saleId of saleIds) {
    const items = bySale[saleId];
    console.log(`\n📦 Venta ${saleId.substring(0, 8)}... (${items.length} items afectados)`);

    // Intentar descargar ticket
    const ticket = await downloadTicket(saleId);

    if (ticket) {
      console.log(`   📄 Ticket encontrado: ${ticket.url.split('/').pop()}`);
      const ticketProducts = parseTicketProducts(ticket.text);

      if (ticketProducts.length === 0) {
        console.warn(`   ⚠️  Ticket descargado pero no se pudieron parsear productos — usando fallback matemático`);
        await fixWithMath(saleId, items, stats);
        continue;
      }

      console.log(`   🛒 Productos en ticket: ${ticketProducts.length}`);
      ticketProducts.forEach((p, i) => console.log(`      ${i+1}. qty=${p.qty} | ${p.name} | precio=$${p.unitPrice} | total=$${p.total}`));

      // Obtener TODOS los sale_items de esta venta (en orden de inserción)
      const { data: allItems, error: allErr } = await supabase
        .from('sale_items')
        .select('id, product_name, quantity, price, total, created_at')
        .eq('sale_id', saleId)
        .order('created_at');

      if (allErr || !allItems) {
        console.error(`   ❌ Error obteniendo todos los items: ${allErr?.message}`);
        stats.errors.push({ saleId, reason: allErr?.message });
        continue;
      }

      // Si el número de items coincide con el ticket, usar posición
      let fixCount = 0;
      if (allItems.length === ticketProducts.length) {
        for (let i = 0; i < allItems.length; i++) {
          const dbItem = allItems[i];
          const tItem = ticketProducts[i];

          if (parseFloat(dbItem.quantity) < 1) {
            const newQty = Math.round(tItem.qty);
            const newTotal = parseFloat((newQty * parseFloat(dbItem.price)).toFixed(2));
            console.log(`   ✏️  [${i+1}] ${dbItem.product_name}: qty ${dbItem.quantity} → ${newQty}, total $${dbItem.total} → $${newTotal}`);

            if (!DRY_RUN) {
              const { error: updErr } = await supabase
                .from('sale_items')
                .update({ quantity: newQty, total: newTotal })
                .eq('id', dbItem.id);
              if (updErr) {
                console.error(`   ❌ Error actualizando item ${dbItem.id}: ${updErr.message}`);
                stats.errors.push({ saleId, itemId: dbItem.id, reason: updErr.message });
              } else {
                fixCount++;
                stats.itemsFixed++;
              }
            } else {
              fixCount++;
              stats.itemsFixed++;
            }
          }
        }
        if (fixCount > 0) stats.salesFixed++;
      } else {
        // Números distintos — intentar emparejar por precio
        console.log(`   ⚠️  Items en DB (${allItems.length}) ≠ Items en ticket (${ticketProducts.length}) — emparejando por precio`);
        let matched = 0;
        for (const dbItem of allItems) {
          if (parseFloat(dbItem.quantity) >= 1) continue;
          const dbPrice = parseFloat(dbItem.price);
          const tItem = ticketProducts.find(t => Math.abs(t.unitPrice - dbPrice) < 0.01);
          if (tItem) {
            const newQty = Math.round(tItem.qty);
            const newTotal = parseFloat((newQty * dbPrice).toFixed(2));
            console.log(`   ✏️  ${dbItem.product_name}: qty ${dbItem.quantity} → ${newQty}, total $${dbItem.total} → $${newTotal}`);
            if (!DRY_RUN) {
              const { error: updErr } = await supabase
                .from('sale_items')
                .update({ quantity: newQty, total: newTotal })
                .eq('id', dbItem.id);
              if (!updErr) { matched++; stats.itemsFixed++; }
              else stats.errors.push({ saleId, itemId: dbItem.id, reason: updErr.message });
            } else {
              matched++;
              stats.itemsFixed++;
            }
          }
        }
        if (matched > 0) stats.salesFixed++;
      }
    } else {
      // Sin ticket — usar fallback matemático
      console.log(`   ⚠️  Sin ticket disponible — usando fallback matemático`);
      await fixWithMath(saleId, items, stats);
    }
  }

  // ─── Resumen ────────────────────────────────────────────────────────
  console.log('\n════════════════════════════════════════');
  console.log('📊 RESUMEN DE CORRECCIÓN');
  console.log('════════════════════════════════════════');
  if (DRY_RUN) console.log('⚠️  MODO DRY-RUN — no se escribieron cambios\n');
  console.log(`✅ Ventas corregidas:          ${stats.salesFixed}`);
  console.log(`✅ Items corregidos:           ${stats.itemsFixed}`);
  console.log(`⚠️  Ventas con fallback math:  ${stats.salesFallback}`);
  console.log(`❌ Ventas sin ticket:          ${stats.salesNoTicket}`);
  if (stats.errors.length > 0) {
    console.log(`\n❌ Errores (${stats.errors.length}):`);
    stats.errors.forEach(e => console.log(`   sale=${e.saleId?.substring(0,8)} item=${e.itemId?.substring(0,8)} — ${e.reason}`));
  }
  console.log('════════════════════════════════════════');
}

/**
 * Fallback matemático: si los items de una misma venta tienen una proporción
 * común (ej: 0.684 y 0.342 → ratio≈0.342, corrección *2 y *1), reconstruir
 * las cantidades enteras.
 */
async function fixWithMath(saleId, items, stats) {
  // El bug: qty_stored = qty_real * nonValeRatio
  // nonValeRatio = nonValeAmount / totalAmount
  // Como no conocemos el ratio exacto, buscamos el GCD aproximado entre las cantidades almacenadas
  const qtys = items.map(i => parseFloat(i.quantity));
  const minQty = Math.min(...qtys);

  if (minQty <= 0) {
    console.log(`   ❌ Cantidades inválidas, no se puede calcular ratio`);
    stats.salesNoTicket++;
    return;
  }

  // Verificar si minQty parece un ratio (< 1)
  let fixCount = 0;
  for (const item of items) {
    const storedQty = parseFloat(item.quantity);
    // Intentar ratios simples: 1, 2, 3, 4, 5
    let bestQty = null;
    for (let candidate = 1; candidate <= 20; candidate++) {
      const ratio = storedQty / candidate;
      // Si el ratio es consistente con otros items (están todos en la misma proporción)
      const allMatch = items.every(it => {
        const otherQty = parseFloat(it.quantity);
        const expectedOther = otherQty / ratio;
        return Math.abs(expectedOther - Math.round(expectedOther)) < 0.05;
      });
      if (allMatch) {
        bestQty = candidate;
        break;
      }
    }

    if (bestQty !== null) {
      const newTotal = parseFloat((bestQty * parseFloat(item.price)).toFixed(2));
      console.log(`   ✏️  [MATH] ${item.product_name}: qty ${storedQty} → ${bestQty}, total $${item.total} → $${newTotal}`);
      if (!DRY_RUN) {
        const { error: updErr } = await supabase
          .from('sale_items')
          .update({ quantity: bestQty, total: newTotal })
          .eq('id', item.id);
        if (!updErr) { fixCount++; stats.itemsFixed++; }
        else stats.errors.push({ saleId, itemId: item.id, reason: updErr.message });
      } else {
        fixCount++;
        stats.itemsFixed++;
      }
    } else {
      console.log(`   ⚠️  No se pudo determinar qty correcta para: ${item.product_name} (qty=${storedQty})`);
    }
  }

  if (fixCount > 0) { stats.salesFixed++; stats.salesFallback++; }
  else stats.salesNoTicket++;
}

run().catch(err => {
  console.error('❌ Error fatal:', err);
  process.exit(1);
});
