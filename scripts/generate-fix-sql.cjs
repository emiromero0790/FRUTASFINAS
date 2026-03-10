#!/usr/bin/env node
/**
 * Generador de SQL para corregir sale_items con cantidades decimales.
 *
 * Lee los datos afectados del JSON, descarga los tickets del bucket público
 * de Supabase Storage, parsea las cantidades correctas y genera un archivo
 * SQL listo para ejecutar en la consola de Supabase Studio.
 *
 * Uso:
 *   node scripts/generate-fix-sql.js
 *
 * Salida:
 *   scripts/fix-quantities.sql
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
if (!SUPABASE_URL) {
  console.error('❌ Falta VITE_SUPABASE_URL');
  process.exit(1);
}

// ── Datos afectados (de la consulta SELECT * FROM sale_items WHERE quantity <> FLOOR(quantity)) ──
// Agrupados por sale_id con sus item IDs exactos y datos actuales
const RAW_ITEMS = [
  {"id":"6bc369bb-9fe8-4e1e-b380-054fa5a37692","sale_id":"24975134-b106-43a0-b513-565fe5e90086","product_name":"MIEL PURA 1KG/12PZ","quantity":"1.002","price":"1120.00","total":"1122.24","created_at":"2026-01-21 03:53:16.474739+00"},
  {"id":"aa374282-9710-4233-878e-81c3709de3cf","sale_id":"8ed49b32-1574-428f-ba13-b1c75ac1e9e7","product_name":"MANGO ATAULFO PLASTICO GRANDE","quantity":"0.123","price":"1070.00","total":"131.40","created_at":"2026-01-22 16:00:28.121132+00"},
  {"id":"56e28cd6-a576-4385-a7be-42461cc73aba","sale_id":"fc23314d-040e-4c28-8b23-224e023e4059","product_name":"BLUEBERRY JUMBO","quantity":"0.889","price":"380.00","total":"337.78","created_at":"2026-01-22 16:11:15.477807+00"},
  {"id":"cc50bc1c-9268-4521-869d-fd961d14ef4a","sale_id":"fc23314d-040e-4c28-8b23-224e023e4059","product_name":"CACAHUATE 5KG CHINO","quantity":"0.889","price":"310.00","total":"275.56","created_at":"2026-01-22 16:11:15.477807+00"},
  {"id":"49e4dac2-8661-473e-9f3c-d5873408bf55","sale_id":"fc23314d-040e-4c28-8b23-224e023e4059","product_name":"CACAHUATE CANAY","quantity":"0.889","price":"660.00","total":"586.67","created_at":"2026-01-22 16:11:15.477807+00"},
  {"id":"1e580be0-4b12-46ff-aacb-568a0808864c","sale_id":"c551a4b2-4cef-431d-ac65-637f1ce2c9d5","product_name":"BLUEBERRY JUMBO","quantity":"0.375","price":"40.00","total":"15.00","created_at":"2026-01-22 17:19:06.008997+00"},
  {"id":"ae330504-1d35-41c0-a599-4e1a414d6805","sale_id":"ba06bc37-f13a-4711-a5ae-79872b74c298","product_name":"PLATANO TABASCO","quantity":"1.001","price":"470.00","total":"470.47","created_at":"2025-11-18 04:01:19.345792+00"},
  {"id":"5e147905-3839-4c33-9478-91c61dfc355f","sale_id":"47c78f8b-967d-4d77-91bd-76bda1319f43","product_name":"UVA SUPERIOR 16KG MISS GRAPE","quantity":"5.011","price":"950.00","total":"4760.45","created_at":"2025-11-28 19:02:22.558631+00"},
  {"id":"3c805181-a30b-4dc0-958d-71d5cd36fe79","sale_id":"2d35c836-6c1b-4855-8a3f-50cdf08116f2","product_name":"ALMENDRA","quantity":"1.615","price":"185.00","total":"298.85","created_at":"2026-01-21 18:28:57.256446+00"},
  {"id":"f6a621f2-42e9-43bd-a455-e240aaa1d75f","sale_id":"2d35c836-6c1b-4855-8a3f-50cdf08116f2","product_name":"ARANDANO SECO NATURAL","quantity":"0.808","price":"150.00","total":"121.15","created_at":"2026-01-21 18:28:57.256446+00"},
  {"id":"48d838b0-e1c1-4fa6-8855-b974e942571a","sale_id":"31d4d254-7c13-4184-90ce-063710384a17","product_name":"ALMENDRA","quantity":"2.680","price":"185.00","total":"495.80","created_at":"2026-01-21 23:33:25.039295+00"},
  {"id":"08006567-03ea-4c1e-b382-f166ce1ba639","sale_id":"0e3df76d-f55d-4d51-802c-8b09343bc013","product_name":"BLUEBERRY JUMBO","quantity":"0.730","price":"40.00","total":"29.19","created_at":"2026-01-22 03:45:58.561026+00"},
  {"id":"52c69bf2-c6f9-44a3-8455-c561a81c0d98","sale_id":"0e3df76d-f55d-4d51-802c-8b09343bc013","product_name":"CACAHUATE 5KG CHINO","quantity":"0.730","price":"310.00","total":"226.22","created_at":"2026-01-22 03:45:58.561026+00"},
  {"id":"8a1fb6de-606d-459d-9be3-77635d98e201","sale_id":"0e3df76d-f55d-4d51-802c-8b09343bc013","product_name":"CAJA MADERA","quantity":"0.730","price":"20.00","total":"14.59","created_at":"2026-01-22 03:45:58.561026+00"},
  {"id":"ce83fe0e-cff7-4bf4-b3b6-d24def007b52","sale_id":"6eef8490-6fef-435f-8854-3feb4df838bc","product_name":"ARANDANO SECO NATURAL","quantity":"3.900","price":"150.00","total":"585.00","created_at":"2026-01-22 17:06:54.8996+00"},
  {"id":"e4b436cc-bd4e-4e0a-8b57-508f1c4635a2","sale_id":"b2be4054-4eba-4b30-944b-3fd2d466079f","product_name":"ALFAJOR","quantity":"2.994","price":"78.00","total":"233.53","created_at":"2025-12-16 17:33:40.023945+00"},
  {"id":"282cb085-40bb-4cdb-9c7e-6fb900981f7e","sale_id":"81fabee8-6055-49d5-8b2f-507e35712475","product_name":"ALMENDRA","quantity":"0.733","price":"185.00","total":"135.61","created_at":"2026-01-21 20:44:11.595639+00"},
  {"id":"34294f14-4a4a-47dc-86b1-00459df1b735","sale_id":"81fabee8-6055-49d5-8b2f-507e35712475","product_name":"CACAHUATE 10KG CHINO","quantity":"0.733","price":"610.00","total":"447.15","created_at":"2026-01-21 20:44:11.595639+00"},
  {"id":"e75f307a-b6e7-462c-8b1e-77a85b4736b3","sale_id":"81fabee8-6055-49d5-8b2f-507e35712475","product_name":"CACAHUATE 5KG CHINO","quantity":"0.733","price":"310.00","total":"227.24","created_at":"2026-01-21 20:44:11.595639+00"},
  {"id":"7e46b61a-bb2e-452e-8710-635b468d8789","sale_id":"af46d113-8eac-444e-967e-d828ef457339","product_name":"CACAHUATE CANAY","quantity":"2.848","price":"660.00","total":"1880.00","created_at":"2026-01-02 16:49:17.49603+00"},
  {"id":"140d38b3-84cd-4445-9f4a-4295575d59a6","sale_id":"91c688eb-2f91-41f6-a19b-24939c43c5b4","product_name":"CIRUELA DISFRUTE","quantity":"0.860","price":"680.00","total":"585.13","created_at":"2026-01-02 16:52:50.765256+00"},
  {"id":"5645af69-ec40-4b63-9287-7b16a61b55cb","sale_id":"91c688eb-2f91-41f6-a19b-24939c43c5b4","product_name":"CIRUELA PASA SIN HUESO","quantity":"0.860","price":"110.00","total":"94.65","created_at":"2026-01-02 16:52:50.765256+00"},
  {"id":"2183603a-9606-41d7-bf1c-d0ca3d3a2599","sale_id":"ac046393-2b49-458f-9a43-07da80821d29","product_name":"CAJAS DOMINICO","quantity":"2.730","price":"7.00","total":"19.11","created_at":"2026-01-20 18:47:47.893343+00"},
  {"id":"b37afba5-bd61-4630-8f4c-60ff6cfbee9d","sale_id":"ac046393-2b49-458f-9a43-07da80821d29","product_name":"CAJA PLÁSTICO","quantity":"0.910","price":"100.00","total":"90.99","created_at":"2026-01-20 18:47:47.893343+00"},
  {"id":"098945ae-6373-4336-929b-97a2addc9887","sale_id":"ac046393-2b49-458f-9a43-07da80821d29","product_name":"CEREZA GMI","quantity":"2.730","price":"935.00","total":"2552.30","created_at":"2026-01-20 18:47:47.893343+00"},
  {"id":"8bdda7b5-e764-468e-8f46-ec5e26aa02cf","sale_id":"ac046393-2b49-458f-9a43-07da80821d29","product_name":"AJO CAJA BLANCA PERUANO","quantity":"0.910","price":"110.00","total":"100.09","created_at":"2026-01-20 18:47:47.893343+00"},
  {"id":"e0aa0622-3063-4776-bdb4-f74906928ef7","sale_id":"529fd89f-70f8-4912-ba03-47f8f54cc052","product_name":"ARANDANO SECO NATURAL","quantity":"0.400","price":"150.00","total":"60.00","created_at":"2026-01-22 01:14:00.819488+00"},
  {"id":"af6be57e-b3c2-4fb6-9d3a-06e604879e86","sale_id":"a462768a-891c-4a3e-b0bc-ff856f82229a","product_name":"ALMENDRA","quantity":"0.137","price":"185.00","total":"25.29","created_at":"2026-01-21 16:37:11.634302+00"},
  {"id":"3e159302-6a57-4f4d-862b-ee586564317e","sale_id":"a462768a-891c-4a3e-b0bc-ff856f82229a","product_name":"ARANDANO SECO NATURAL","quantity":"0.137","price":"150.00","total":"20.51","created_at":"2026-01-21 16:37:11.634302+00"},
  {"id":"159ff2ec-cf78-4fd5-a1df-a617963a80ad","sale_id":"2a454591-0f87-49e3-9b31-bc787a28915d","product_name":"ARANDANO SECO NATURAL","quantity":"0.667","price":"150.00","total":"100.00","created_at":"2026-01-23 03:11:06.069494+00"},
  {"id":"7520d4c0-23d8-452d-986d-206621f1464e","sale_id":"af7819ef-a632-4e63-b6b4-8271c2b4c077","product_name":"ARANDANO SECO NATURAL","quantity":"2.857","price":"150.00","total":"428.57","created_at":"2026-01-23 03:44:17.355504+00"},
  {"id":"e1392f97-160d-4c7a-809a-ade3087dd880","sale_id":"60813b86-bf40-477e-8625-3db3bd3a95e5","product_name":"ARANDANO SECO NATURAL","quantity":"2.857","price":"150.00","total":"428.57","created_at":"2026-01-23 03:46:06.728654+00"},
  {"id":"1c0ccb14-194b-4529-8b00-9588d49175bb","sale_id":"469ffdec-4253-4143-a8c5-edb268dac696","product_name":"ARANDANO SECO NATURAL","quantity":"2.667","price":"150.00","total":"400.00","created_at":"2026-01-23 03:48:07.07465+00"},
  {"id":"988a41cb-027d-46ef-a77e-998be663a155","sale_id":"4a71addd-60e0-4c6a-af3c-7cabda33e999","product_name":"ARANDANO SECO NATURAL","quantity":"2.857","price":"150.00","total":"428.57","created_at":"2026-01-23 03:49:43.068154+00"},
  {"id":"f443bc8c-3d98-4571-8783-3f46de04a532","sale_id":"f0f6b44e-2883-44ef-8382-6436e6100674","product_name":"ARANDANO SECO NATURAL","quantity":"2.857","price":"150.00","total":"428.57","created_at":"2026-01-23 03:57:07.819949+00"},
  {"id":"c77dd27f-f442-49fe-b224-bb3cd57c3fac","sale_id":"f2453593-ac83-4365-a795-63a35d5db8ce","product_name":"ARANDANO SECO NATURAL","quantity":"2.667","price":"150.00","total":"400.00","created_at":"2026-01-23 04:01:46.207111+00"},
  {"id":"57ccab71-efb9-4a73-80d2-a988f29fe238","sale_id":"774cd94e-664e-44aa-a718-871cf122190c","product_name":"ARANDANO SECO NATURAL","quantity":"2.667","price":"150.00","total":"400.00","created_at":"2026-01-23 04:05:51.772874+00"},
  {"id":"497a65b4-2633-4bc7-9f1d-707062aa4c09","sale_id":"7dfabd42-3b87-4260-a1b5-643cd75ca28c","product_name":"TORONJA","quantity":"0.773","price":"440.00","total":"340.00","created_at":"2026-02-06 16:00:55.728428+00"},
  {"id":"bf286583-88cd-49e8-b4ee-acd57231af3d","sale_id":"7dfabd42-3b87-4260-a1b5-643cd75ca28c","product_name":"MANZ. GOLDEN 113 FLAVOR","quantity":"0.773","price":"710.00","total":"548.64","created_at":"2026-02-06 16:00:55.728428+00"},
  {"id":"c941253e-2bb7-434b-aabd-ec9870086822","sale_id":"7dfabd42-3b87-4260-a1b5-643cd75ca28c","product_name":"MANZ. GOLDEN 88 PR Y MANSON","quantity":"0.773","price":"1050.00","total":"811.36","created_at":"2026-02-06 16:00:55.728428+00"},
  {"id":"898de379-2aa6-4396-8259-f72d51bf5790","sale_id":"551ce39c-7f9c-4be1-8861-ae4dc39b3d9f","product_name":"Arandano","quantity":"3.864","price":"202.00","total":"780.45","created_at":"2026-02-06 17:49:16.22541+00"},
  {"id":"2e8fa7bd-8f15-4ba5-ad30-c7203fa74691","sale_id":"6a18f4f3-651c-486b-b0b0-07fd410238d2","product_name":"ARANDANO SECO NATURAL","quantity":"2.473","price":"150.00","total":"370.96","created_at":"2026-02-06 18:23:36.670608+00"},
  {"id":"dd3d66f5-f383-41c0-a119-e19d02e39d85","sale_id":"6a18f4f3-651c-486b-b0b0-07fd410238d2","product_name":"Arandano","quantity":"1.649","price":"202.00","total":"333.04","created_at":"2026-02-06 18:23:36.670608+00"},
  {"id":"f9fe9e34-25f2-4bfa-9ebe-3c1c5b99f3b8","sale_id":"da8c2476-2911-4ca0-a727-48179bfa8f2a","product_name":"Arandano","quantity":"5.010","price":"202.00","total":"1012.00","created_at":"2026-02-06 18:31:59.221834+00"},
  {"id":"87577892-feb4-44c3-a3de-deb7c1de85dd","sale_id":"4de973f3-88af-4034-9ad1-d0ba9fd23020","product_name":"Arandano","quantity":"0.941","price":"202.00","total":"189.99","created_at":"2026-02-10 16:11:51.682364+00"},
  {"id":"03de5e12-197c-4fe3-8c3b-d3d0e4b93dce","sale_id":"4de973f3-88af-4034-9ad1-d0ba9fd23020","product_name":"CACAHUATE 5KG CHINO","quantity":"0.941","price":"310.00","total":"291.57","created_at":"2026-02-10 16:11:51.682364+00"},
  {"id":"b59e61d2-19af-4aa5-84bd-7a30c7a01bc9","sale_id":"4de973f3-88af-4034-9ad1-d0ba9fd23020","product_name":"CEREZA 10.5 NORDIC","quantity":"0.941","price":"640.00","total":"601.95","created_at":"2026-02-10 16:11:51.682364+00"},
  {"id":"eb5a05fc-351e-4da1-ad3f-dff28de8f85b","sale_id":"4de973f3-88af-4034-9ad1-d0ba9fd23020","product_name":"CIRUELA DISFRUTE","quantity":"0.941","price":"680.00","total":"639.57","created_at":"2026-02-10 16:11:51.682364+00"},
  {"id":"29d369c1-8d3c-425c-a48a-88e41bc1910a","sale_id":"47d97061-e4dc-4273-bad1-98d4e0b49eed","product_name":"Arandano","quantity":"0.819","price":"202.00","total":"165.51","created_at":"2026-02-10 16:31:43.804592+00"},
  {"id":"ceee9862-345f-43f5-8adb-dda9a0b999d8","sale_id":"47d97061-e4dc-4273-bad1-98d4e0b49eed","product_name":"ARANDANO SECO NATURAL","quantity":"0.819","price":"150.00","total":"122.90","created_at":"2026-02-10 16:31:43.804592+00"},
  {"id":"8ea3139d-3ae0-4f1e-9027-c8c6b9d28c20","sale_id":"47d97061-e4dc-4273-bad1-98d4e0b49eed","product_name":"GERMINADO","quantity":"0.819","price":"25.00","total":"20.48","created_at":"2026-02-10 16:31:43.804592+00"},
  {"id":"1cb58f04-92e1-431a-8b68-c58ed5b9c37f","sale_id":"47d97061-e4dc-4273-bad1-98d4e0b49eed","product_name":"FRUTA SECA SURTIDA","quantity":"0.819","price":"110.00","total":"90.13","created_at":"2026-02-10 16:31:43.804592+00"},
  {"id":"ed077731-48d8-4260-b4a2-02b0d8598ebe","sale_id":"47d97061-e4dc-4273-bad1-98d4e0b49eed","product_name":"MANDARINA PROVET","quantity":"0.819","price":"500.00","total":"409.68","created_at":"2026-02-10 16:31:43.804592+00"},
  {"id":"64c751e9-677c-4ba5-b048-e5bf29b92c7b","sale_id":"47d97061-e4dc-4273-bad1-98d4e0b49eed","product_name":"MANZ. GALA GRANEL","quantity":"0.819","price":"32.00","total":"26.22","created_at":"2026-02-10 16:31:43.804592+00"},
  {"id":"9dfaeadf-6527-4729-9483-de8e7ef03412","sale_id":"47d97061-e4dc-4273-bad1-98d4e0b49eed","product_name":"MIEL COMERCIAL 1KG/12PZ","quantity":"0.819","price":"50.00","total":"40.97","created_at":"2026-02-10 16:31:43.804592+00"},
  {"id":"259c6197-059a-4fb7-a42c-cb5bca41808a","sale_id":"47d97061-e4dc-4273-bad1-98d4e0b49eed","product_name":"MIEL C/ PENCA IKG /12","quantity":"0.819","price":"65.00","total":"53.26","created_at":"2026-02-10 16:31:43.804592+00"},
  {"id":"e00f38c6-f753-4768-9b56-bf30e95bd964","sale_id":"f37717a8-2c44-4611-85b5-f87c75c0a449","product_name":"CIRUELA DISFRUTE","quantity":"1.002","price":"680.00","total":"681.36","created_at":"2026-02-11 18:12:22.316754+00"},
  {"id":"c2012d55-07d6-4720-8446-dc15069d1bc0","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"Arandano","quantity":"0.905","price":"202.00","total":"182.90","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"306fe16e-9efb-4dee-9fa0-d5552973e408","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"ARANDANO SECO NATURAL","quantity":"0.905","price":"150.00","total":"135.82","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"1a266b35-1d1d-4d4f-a61d-d7cecce152a9","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"CACAHUATE 5KG CHINO","quantity":"0.905","price":"310.00","total":"280.69","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"c991f507-9686-4350-bcc6-2968097c7936","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"CAJA MADERA","quantity":"0.905","price":"20.00","total":"18.11","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"9ab60d79-aedf-41c3-bd6b-daa8b37c05c6","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"CAJA PLÁSTICO","quantity":"3.622","price":"100.00","total":"362.18","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"7be18849-b959-4f26-834f-11728a2c6e08","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"CAJAS DOMINICO","quantity":"0.905","price":"7.00","total":"6.34","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"c43843e3-e80a-4a89-af6a-15115737e02f","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"HOJAS DE GUANABANA","quantity":"0.905","price":"35.00","total":"31.69","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"6fcd2991-6c06-40fc-9866-286ab27ab19d","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"LIMON CRISTALIZADO","quantity":"0.905","price":"580.00","total":"525.16","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"ae826033-37f4-4875-9818-4f347ca344db","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"MAMEY ESPECIAL CAJA DE PLASTICO","quantity":"0.905","price":"940.00","total":"851.12","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"6dd8fed1-2c83-4011-8eac-f6000c79c289","sale_id":"fdc5d322-92f2-4d60-9e5e-2f4e24436fc1","product_name":"MANDARINA PROVET","quantity":"0.905","price":"500.00","total":"452.72","created_at":"2026-02-11 18:19:49.461366+00"},
  {"id":"08d2f189-026c-4716-8d08-32f43a2d0896","sale_id":"8a544086-fd42-463e-a78a-4f72787fca90","product_name":"JAMAICA","quantity":"0.976","price":"920.00","total":"898.10","created_at":"2026-02-11 18:26:27.973518+00"},
  {"id":"c6ec1201-e1f1-4e78-9a46-97545dd1be8f","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"MIEL C/ PENCA IKG /12","quantity":"2.139","price":"65.00","total":"139.04","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"024fd801-09eb-4e07-b568-26a227a39b2d","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"MIEL COMERCIAL 1KG/12PZ","quantity":"1.426","price":"50.00","total":"71.30","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"82403ab2-f63f-4d47-a0c3-c62264780fb6","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"MIEL PURA 700GR/24PZ","quantity":"0.713","price":"80.00","total":"57.04","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"73d08cf1-4d72-45f6-9835-d72f610fee7f","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"PLATANO COSTILLON","quantity":"0.713","price":"340.00","total":"242.43","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"6684b8df-3b78-4815-9daf-f3eef477fd6a","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"PLATANO COSTILLON","quantity":"0.713","price":"23.00","total":"16.40","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"dd8bca30-70d9-4bfb-a199-a37c832a1cd1","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"UVA PASA JUMBO","quantity":"0.713","price":"80.00","total":"57.04","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"d66d4549-eac8-4bbc-b1ad-935d6eff2f11","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"ZARZAMORA","quantity":"0.713","price":"35.00","total":"24.96","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"d74723fc-bb30-4419-8066-5825ccc5e26f","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"PERA ASIATICA SAND PEAR","quantity":"0.713","price":"630.00","total":"449.21","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"a368af9b-a978-4d86-a31e-feeaf525fafd","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"MIEL COMERCIAL 700GR/24PZ","quantity":"3.565","price":"40.00","total":"142.61","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"067911e7-1533-4e70-953a-0fae77d852eb","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"MANZ. GALA 88 BLUE STAR","quantity":"0.713","price":"860.00","total":"613.20","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"8ff68d06-ace1-436c-8535-645637ea6735","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"MANZ. GALA GRANEL","quantity":"1.426","price":"32.00","total":"45.63","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"02885347-8402-4d37-8e20-d162ee2ae9b9","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"MAMEY ESPECIAL CAJA DE PLASTICO","quantity":"1.426","price":"940.00","total":"1340.49","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"825b7bb8-b963-4fb5-823e-f8411100f44d","sale_id":"fe3c7f4c-6c85-488d-a26f-bd625c716905","product_name":"KIWI N. ZESPRI","quantity":"0.713","price":"740.00","total":"527.64","created_at":"2026-02-11 18:28:06.749256+00"},
  {"id":"9277fa5b-eacf-4522-b44f-4a820867bff1","sale_id":"8ca82bd6-b181-4305-bc3c-6ed366c5db96","product_name":"Arandano","quantity":"0.790","price":"202.00","total":"159.59","created_at":"2026-02-13 15:58:02.25369+00"},
  {"id":"af74dae4-4f57-4f5e-bb49-1f2de23a931f","sale_id":"8ca82bd6-b181-4305-bc3c-6ed366c5db96","product_name":"ARANDANO SECO NATURAL","quantity":"0.790","price":"150.00","total":"118.51","created_at":"2026-02-13 15:58:02.25369+00"},
  {"id":"6c0afc7f-97e5-4867-aa05-7143d85de0e9","sale_id":"8ca82bd6-b181-4305-bc3c-6ed366c5db96","product_name":"CAJA MADERA","quantity":"0.790","price":"20.00","total":"15.80","created_at":"2026-02-13 15:58:02.25369+00"},
  {"id":"b67ee5d6-c282-45ca-bab1-a2f768445dd6","sale_id":"8ca82bd6-b181-4305-bc3c-6ed366c5db96","product_name":"CAJA PLÁSTICO","quantity":"0.790","price":"100.00","total":"79.00","created_at":"2026-02-13 15:58:02.25369+00"},
  {"id":"04133b59-5b7f-4ab6-9c31-3ddf44e8a7e1","sale_id":"8ca82bd6-b181-4305-bc3c-6ed366c5db96","product_name":"DURAZNO GRANEL MOONLIGHT","quantity":"0.790","price":"775.00","total":"612.28","created_at":"2026-02-13 15:58:02.25369+00"},
  {"id":"fa1ac28d-a2dd-4b1c-aeed-e577be1fcd26","sale_id":"8ca82bd6-b181-4305-bc3c-6ed366c5db96","product_name":"JAMAICA","quantity":"4.740","price":"80.00","total":"379.22","created_at":"2026-02-13 15:58:02.25369+00"},
  {"id":"967b8ef8-5105-4601-a4db-7a47a9d78751","sale_id":"8ca82bd6-b181-4305-bc3c-6ed366c5db96","product_name":"MAMEY ESPECIAL CAJA DE PLASTICO","quantity":"8.690","price":"37.00","total":"321.55","created_at":"2026-02-13 15:58:02.25369+00"},
  {"id":"aee3c3aa-c391-476d-bbd1-1bf12a4a08ea","sale_id":"8ca82bd6-b181-4305-bc3c-6ed366c5db96","product_name":"MANDARINA PROVET","quantity":"0.790","price":"500.00","total":"395.02","created_at":"2026-02-13 15:58:02.25369+00"},
  {"id":"50cd0dbe-f1a8-4c19-b133-4709d7ae3e24","sale_id":"25321c58-f9dc-46af-83db-2832e884f649","product_name":"MANDARINA PROVET","quantity":"1.798","price":"500.00","total":"898.92","created_at":"2026-02-13 16:05:26.834672+00"},
  {"id":"ca5374b1-c1be-478d-b97e-5da434b2c937","sale_id":"25321c58-f9dc-46af-83db-2832e884f649","product_name":"MANZ. GALA 88 BLUE STAR","quantity":"0.899","price":"860.00","total":"773.07","created_at":"2026-02-13 16:05:26.834672+00"},
  {"id":"b0abf3a1-46e3-4e1c-81c0-700ce8b0076d","sale_id":"25321c58-f9dc-46af-83db-2832e884f649","product_name":"PERA ASIATICA SAND PEAR","quantity":"0.899","price":"630.00","total":"566.32","created_at":"2026-02-13 16:05:26.834672+00"},
  {"id":"b88e366a-24ec-43ce-94d9-e2038c2b4772","sale_id":"25321c58-f9dc-46af-83db-2832e884f649","product_name":"CEREZA 10.5 NORDIC","quantity":"1.798","price":"640.00","total":"1150.62","created_at":"2026-02-13 16:05:26.834672+00"},
  {"id":"8a57f147-d951-470b-8f49-436a25d9ffb6","sale_id":"25321c58-f9dc-46af-83db-2832e884f649","product_name":"DURAZNO PAQUIME 50","quantity":"4.495","price":"730.00","total":"3281.06","created_at":"2026-02-13 16:05:26.834672+00"},
  {"id":"fd0312d6-2c8f-4213-960e-eb395f844e11","sale_id":"ef1e7db7-ec4a-47da-850e-512ccd671a11","product_name":"MAMEY ESPECIAL CAJA DE PLASTICO","quantity":"0.948","price":"940.00","total":"891.40","created_at":"2026-02-13 16:16:37.210631+00"},
  {"id":"343c1525-f075-4b11-98d5-181a62f7bba7","sale_id":"ef1e7db7-ec4a-47da-850e-512ccd671a11","product_name":"MANDARINA PROVET","quantity":"1.897","price":"500.00","total":"948.29","created_at":"2026-02-13 16:16:37.210631+00"},
  {"id":"ff5102ec-c2c3-4aa4-a8f8-b3a2e5a4b83c","sale_id":"ef1e7db7-ec4a-47da-850e-512ccd671a11","product_name":"MANZ. DELICIA 113 N.2 INDEPENDENCIA CAJA ROJA","quantity":"2.845","price":"590.00","total":"1678.48","created_at":"2026-02-13 16:16:37.210631+00"},
  {"id":"80604974-6948-443f-a966-78e4a33f44b4","sale_id":"ef1e7db7-ec4a-47da-850e-512ccd671a11","product_name":"MANZ. GALA #44 INDEP","quantity":"3.793","price":"490.00","total":"1858.66","created_at":"2026-02-13 16:16:37.210631+00"},
  {"id":"4d34540c-4e10-404c-8e01-9edef20ce5d5","sale_id":"ef1e7db7-ec4a-47da-850e-512ccd671a11","product_name":"MANZ. GALA 88 BLUE STAR","quantity":"4.741","price":"860.00","total":"4077.66","created_at":"2026-02-13 16:16:37.210631+00"},
  {"id":"21f6d3ab-3c99-48f0-b460-32ea47219771","sale_id":"2ee8ebd2-8471-49c5-b876-1bfcd66a6dd0","product_name":"ARANDANO SECO NATURAL","quantity":"2.014","price":"150.00","total":"302.08","created_at":"2026-02-13 17:33:11.401075+00"},
  {"id":"e31d46b1-2688-40dc-86e8-aa7dbfd14b0a","sale_id":"5115df48-4814-454a-924b-08ed5b88ae7f","product_name":"TORONJA","quantity":"0.684","price":"390.00","total":"266.84","created_at":"2026-03-10 19:14:37.173514+00"},
  {"id":"1d78ee52-e609-46b7-8cf7-cfa477ecbcbe","sale_id":"5115df48-4814-454a-924b-08ed5b88ae7f","product_name":"NECTARIN ROJO GEOFRUT","quantity":"0.342","price":"360.00","total":"123.16","created_at":"2026-03-10 19:14:37.173514+00"},
];

// ── Helpers ────────────────────────────────────────────────────────────────

function fetchText(url) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https') ? https : http;
    lib.get(url, (res) => {
      if (res.statusCode >= 400) { resolve(null); res.resume(); return; }
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve(data.trim().length ? data : null));
    }).on('error', () => resolve(null));
  });
}

async function downloadTicket(saleId) {
  const base = `${SUPABASE_URL}/storage/v1/object/public/Tickets`;
  for (const name of [
    `Ticket_${saleId}.txt`,
    `Ticket_Credito_Cliente_${saleId}.txt`,
    `Ticket_Credito_Caja_${saleId}.txt`,
    `PreTicket_${saleId}.txt`,
  ]) {
    const text = await fetchText(`${base}/${name}`);
    if (text) return { name, text };
  }
  return null;
}

/**
 * Parsea líneas de productos del ticket.
 * Formato: "1    BLUEBERRY JUMBO      $  380.00 $  380.00"
 * El bloque de productos está entre los dos "---" que siguen a "PRODUCTOS:"
 */
function parseTicketProducts(text) {
  const products = [];
  const lines = text.split('\n');
  let afterProductosLabel = false;
  let dashCount = 0;
  let inBlock = false;

  for (const raw of lines) {
    const line = raw.trim();

    // Detectar la etiqueta PRODUCTOS:
    if (/^PRODUCTOS\s*:/i.test(line)) {
      afterProductosLabel = true;
      continue;
    }

    if (!afterProductosLabel) continue;

    // Contar separadores "---" dentro de la sección PRODUCTOS
    if (/^-{5,}/.test(line)) {
      dashCount++;
      if (dashCount === 1) { inBlock = true; continue; }
      if (dashCount === 2) { inBlock = false; break; }
    }

    if (!inBlock) continue;
    if (/^CANT\./i.test(line) || line.length === 0) continue;

    // Formato: "CANT  NOMBRE PRODUCTO    $  P.UNIT   $  TOTAL"
    const m = line.match(/^(\d+(?:\.\d+)?)\s+(.+?)\s+\$\s*([\d,]+\.\d{2})\s+\$\s*([\d,]+\.\d{2})/);
    if (m) {
      products.push({
        qty: parseFloat(m[1]),
        name: m[2].trim(),
        unitPrice: parseFloat(m[3].replace(',', '')),
        total: parseFloat(m[4].replace(',', '')),
      });
    }
  }
  return products;
}

/**
 * Fallback matemático: deduce el ratio del bug usando los items de la venta.
 * El bug aplica el mismo nonValeRatio a todos los items.
 * Buscamos el entero n (1-50) tal que qty/n sea consistente para todos los items.
 */
function mathFallback(items) {
  const corrections = [];
  // Ordenar items por qty ascendente para encontrar el mínimo
  const qtys = items.map(i => parseFloat(i.quantity));
  const minQty = Math.min(...qtys);

  // Buscar el ratio que hace que todos los items sean enteros
  let foundRatio = null;
  for (let denom = 1; denom <= 100; denom++) {
    const ratio = minQty / denom;
    if (ratio <= 0) continue;
    const allIntegers = qtys.every(q => {
      const div = q / ratio;
      return Math.abs(div - Math.round(div)) < 0.05;
    });
    if (allIntegers) { foundRatio = ratio; break; }
  }

  for (const item of items) {
    const storedQty = parseFloat(item.quantity);
    if (foundRatio) {
      const corrQty = Math.round(storedQty / foundRatio);
      const corrTotal = parseFloat((corrQty * parseFloat(item.price)).toFixed(2));
      corrections.push({ item, corrQty, corrTotal, method: 'MATH' });
    } else {
      corrections.push({ item, corrQty: null, corrTotal: null, method: 'MANUAL' });
    }
  }
  return corrections;
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  // Agrupar items por sale_id (ordenados por created_at — ya viene ordenado del JSON)
  const bySale = {};
  for (const item of RAW_ITEMS) {
    if (!bySale[item.sale_id]) bySale[item.sale_id] = [];
    bySale[item.sale_id].push(item);
  }

  const saleIds = Object.keys(bySale);
  console.log(`\n🔍 Procesando ${saleIds.length} ventas con ${RAW_ITEMS.length} items afectados...\n`);

  const sqlLines = [];
  const manualReview = [];
  let totalFixed = 0;
  let totalManual = 0;

  sqlLines.push('-- ============================================================');
  sqlLines.push('-- fix-quantities.sql');
  sqlLines.push('-- Corrección de sale_items con cantidades decimales incorrectas.');
  sqlLines.push('-- Fuente de verdad: tickets del bucket de Supabase Storage.');
  sqlLines.push('-- Generado: ' + new Date().toISOString());
  sqlLines.push('-- ============================================================');
  sqlLines.push('');
  sqlLines.push('BEGIN;');
  sqlLines.push('');

  for (const saleId of saleIds) {
    const items = bySale[saleId];
    const shortId = saleId.substring(0, 8);
    
    console.log(`📦 Venta ${shortId}... (${items.length} items)`);

    // Intentar descargar ticket
    const ticket = await downloadTicket(saleId);
    let corrections = [];

    if (ticket) {
      const ticketProds = parseTicketProducts(ticket.text);
      console.log(`   ✅ Ticket: ${ticket.name} → ${ticketProds.length} productos parseados`);

      if (ticketProds.length > 0 && ticketProds.length === items.length) {
        // Emparejar por posición (orden created_at = orden en ticket)
        for (let i = 0; i < items.length; i++) {
          const dbItem = items[i];
          const tp = ticketProds[i];
          const corrQty = Math.round(tp.qty);
          const corrTotal = parseFloat((corrQty * parseFloat(dbItem.price)).toFixed(2));
          corrections.push({ item: dbItem, corrQty, corrTotal, method: 'TICKET' });
          console.log(`      [${i+1}] ${dbItem.product_name}: ${dbItem.quantity} → ${corrQty} | total $${dbItem.total} → $${corrTotal}`);
        }
      } else if (ticketProds.length > 0) {
        // Diferente número — emparejar por precio
        console.log(`   ⚠️  Items DB(${items.length}) ≠ Ticket(${ticketProds.length}), emparejando por precio`);
        for (const dbItem of items) {
          const dbPrice = parseFloat(dbItem.price);
          const tp = ticketProds.find(t => Math.abs(t.unitPrice - dbPrice) < 0.01);
          if (tp) {
            const corrQty = Math.round(tp.qty);
            const corrTotal = parseFloat((corrQty * dbPrice).toFixed(2));
            corrections.push({ item: dbItem, corrQty, corrTotal, method: 'TICKET-PRICE' });
            console.log(`      ${dbItem.product_name}: ${dbItem.quantity} → ${corrQty} | $${dbItem.total} → $${corrTotal}`);
          } else {
            corrections.push({ item: dbItem, corrQty: null, corrTotal: null, method: 'MANUAL' });
            console.log(`      ⚠️  Sin coincidencia de precio: ${dbItem.product_name} ($${dbItem.price})`);
          }
        }
      } else {
        console.log(`   ⚠️  Ticket descargado pero sin productos parseables — fallback matemático`);
        corrections = mathFallback(items);
      }
    } else {
      console.log(`   ⚠️  Sin ticket — fallback matemático`);
      corrections = mathFallback(items);
      corrections.forEach(c => {
        if (c.corrQty) console.log(`      [MATH] ${c.item.product_name}: ${c.item.quantity} → ${c.corrQty}`);
        else console.log(`      [MANUAL] ${c.item.product_name}: ${c.item.quantity} — revisar manualmente`);
      });
    }

    // Generar SQL para esta venta
    const hasUpdates = corrections.some(c => c.corrQty !== null);
    if (hasUpdates) {
      sqlLines.push(`-- Venta ${saleId} (${items.length} items)`);
    }

    for (const { item, corrQty, corrTotal, method } of corrections) {
      if (corrQty === null) {
        totalManual++;
        manualReview.push(item);
        sqlLines.push(`-- ⚠️  REVISAR MANUALMENTE: ${item.product_name} | id=${item.id} | qty=${item.quantity} | price=${item.price}`);
        continue;
      }
      // Solo actualizar si hay cambio real
      const currentQty = parseFloat(item.quantity);
      if (Math.abs(currentQty - corrQty) < 0.001) {
        sqlLines.push(`-- Sin cambio: ${item.product_name} | qty=${item.quantity} (ya correcto)`);
        continue;
      }
      sqlLines.push(`UPDATE sale_items SET quantity = ${corrQty}, total = ${corrTotal} WHERE id = '${item.id}'; -- ${method}: ${item.product_name} (${item.quantity} → ${corrQty})`);
      totalFixed++;
    }
    sqlLines.push('');
  }

  // ── Bloque catch-all: corrige cualquier item decimal NO en la lista hardcodeada ──
  // Usa matemática pura dentro de Supabase: min(qty por venta) = ratio del bug
  const knownIds = RAW_ITEMS.map(i => `'${i.id}'`).join(',\n    ');
  sqlLines.push('-- ============================================================');
  sqlLines.push('-- BLOQUE CATCH-ALL: cubre items decimales no listados arriba');
  sqlLines.push('-- Usa ratio matemático: min(qty) por venta = nonValeRatio del bug');
  sqlLines.push('-- ============================================================');
  sqlLines.push(`WITH already_fixed AS (`);
  sqlLines.push(`  SELECT id FROM sale_items WHERE id IN (`);
  sqlLines.push(`    ${knownIds}`);
  sqlLines.push(`  )`);
  sqlLines.push(`),`);
  sqlLines.push(`sale_base_ratio AS (`);
  sqlLines.push(`  SELECT sale_id, MIN(quantity::numeric) AS base_ratio`);
  sqlLines.push(`  FROM sale_items`);
  sqlLines.push(`  WHERE quantity <> FLOOR(quantity)`);
  sqlLines.push(`    AND id NOT IN (SELECT id FROM already_fixed)`);
  sqlLines.push(`  GROUP BY sale_id`);
  sqlLines.push(`),`);
  sqlLines.push(`corrections AS (`);
  sqlLines.push(`  SELECT`);
  sqlLines.push(`    si.id,`);
  sqlLines.push(`    ROUND(si.quantity::numeric / sbr.base_ratio)::integer AS corrected_qty,`);
  sqlLines.push(`    ROUND(ROUND(si.quantity::numeric / sbr.base_ratio) * si.price::numeric, 2) AS corrected_total`);
  sqlLines.push(`  FROM sale_items si`);
  sqlLines.push(`  JOIN sale_base_ratio sbr ON si.sale_id = sbr.sale_id`);
  sqlLines.push(`  WHERE si.quantity <> FLOOR(si.quantity)`);
  sqlLines.push(`    AND si.id NOT IN (SELECT id FROM already_fixed)`);
  sqlLines.push(`    AND ABS(si.quantity::numeric / sbr.base_ratio - ROUND(si.quantity::numeric / sbr.base_ratio)) < 0.05`);
  sqlLines.push(`)`);
  sqlLines.push(`UPDATE sale_items`);
  sqlLines.push(`SET`);
  sqlLines.push(`  quantity = c.corrected_qty,`);
  sqlLines.push(`  total    = c.corrected_total`);
  sqlLines.push(`FROM corrections c`);
  sqlLines.push(`WHERE sale_items.id = c.id`);
  sqlLines.push(`  AND ABS(sale_items.quantity::numeric - c.corrected_qty) > 0.001;`);
  sqlLines.push('');
  sqlLines.push('COMMIT;');
  sqlLines.push('');
  sqlLines.push(`-- Resumen hardcodeados: ${totalFixed} items corregidos, ${totalManual} revisión manual`);
  sqlLines.push(`-- El bloque catch-all cubre los items decimales adicionales no en la lista.`);

  // Guardar SQL
  const outPath = path.join(__dirname, 'fix-quantities.sql');
  fs.writeFileSync(outPath, sqlLines.join('\n'), 'utf8');

  console.log('\n════════════════════════════════════════════');
  console.log('✅ SQL generado: scripts/fix-quantities.sql');
  console.log(`📊 Items con corrección: ${totalFixed}`);
  console.log(`⚠️  Items para revisión manual: ${totalManual}`);
  if (manualReview.length > 0) {
    console.log('\n⚠️  Items que necesitan revisión manual:');
    manualReview.forEach(i => console.log(`   ${i.product_name} | sale_id=${i.sale_id.substring(0,8)} | qty=${i.quantity} | price=${i.price}`));
  }
  console.log('════════════════════════════════════════════\n');
  console.log('📋 Pasos:');
  console.log('   1. Revisa scripts/fix-quantities.sql');
  console.log('   2. Pégalo en la consola SQL de Supabase Studio');
  console.log('   3. Ejecuta y verifica los resultados\n');
}

main().catch(err => { console.error('❌ Error:', err); process.exit(1); });
