-- ============================================================
-- fix-quantities.sql
-- Corrección de sale_items con cantidades decimales incorrectas.
-- Fuente de verdad: tickets del bucket de Supabase Storage.
-- Generado: 2026-03-10T21:41:51.911Z
-- ============================================================

BEGIN;

-- Venta 24975134-b106-43a0-b513-565fe5e90086 (1 items)
UPDATE sale_items SET quantity = 1, total = 1120 WHERE id = '6bc369bb-9fe8-4e1e-b380-054fa5a37692'; -- MATH: MIEL PURA 1KG/12PZ (1.002 → 1)

-- Venta 8ed49b32-1574-428f-ba13-b1c75ac1e9e7 (1 items)
UPDATE sale_items SET quantity = 1, total = 1070 WHERE id = 'aa374282-9710-4233-878e-81c3709de3cf'; -- TICKET: MANGO ATAULFO PLASTICO GRANDE (0.123 → 1)

-- Venta fc23314d-040e-4c28-8b23-224e023e4059 (3 items)
UPDATE sale_items SET quantity = 1, total = 380 WHERE id = '56e28cd6-a576-4385-a7be-42461cc73aba'; -- TICKET: BLUEBERRY JUMBO (0.889 → 1)
UPDATE sale_items SET quantity = 1, total = 310 WHERE id = 'cc50bc1c-9268-4521-869d-fd961d14ef4a'; -- TICKET: CACAHUATE 5KG CHINO (0.889 → 1)
UPDATE sale_items SET quantity = 1, total = 660 WHERE id = '49e4dac2-8661-473e-9f3c-d5873408bf55'; -- TICKET: CACAHUATE CANAY (0.889 → 1)

-- Venta c551a4b2-4cef-431d-ac65-637f1ce2c9d5 (1 items)
UPDATE sale_items SET quantity = 7, total = 280 WHERE id = '1e580be0-4b12-46ff-aacb-568a0808864c'; -- TICKET: BLUEBERRY JUMBO (0.375 → 7)

-- Venta ba06bc37-f13a-4711-a5ae-79872b74c298 (1 items)
-- Sin cambio: PLATANO TABASCO | qty=1.001 (ya correcto)

-- Venta 47c78f8b-967d-4d77-91bd-76bda1319f43 (1 items)
UPDATE sale_items SET quantity = 1, total = 950 WHERE id = '5e147905-3839-4c33-9478-91c61dfc355f'; -- MATH: UVA SUPERIOR 16KG MISS GRAPE (5.011 → 1)

-- Venta 2d35c836-6c1b-4855-8a3f-50cdf08116f2 (2 items)
UPDATE sale_items SET quantity = 2, total = 370 WHERE id = '3c805181-a30b-4dc0-958d-71d5cd36fe79'; -- MATH: ALMENDRA (1.615 → 2)
UPDATE sale_items SET quantity = 1, total = 150 WHERE id = 'f6a621f2-42e9-43bd-a455-e240aaa1d75f'; -- MATH: ARANDANO SECO NATURAL (0.808 → 1)

-- Venta 31d4d254-7c13-4184-90ce-063710384a17 (1 items)
UPDATE sale_items SET quantity = 6, total = 1110 WHERE id = '48d838b0-e1c1-4fa6-8855-b974e942571a'; -- TICKET: ALMENDRA (2.680 → 6)

-- Venta 0e3df76d-f55d-4d51-802c-8b09343bc013 (3 items)
UPDATE sale_items SET quantity = 1, total = 40 WHERE id = '08006567-03ea-4c1e-b382-f166ce1ba639'; -- TICKET: BLUEBERRY JUMBO (0.730 → 1)
UPDATE sale_items SET quantity = 1, total = 310 WHERE id = '52c69bf2-c6f9-44a3-8455-c561a81c0d98'; -- TICKET: CACAHUATE 5KG CHINO (0.730 → 1)
UPDATE sale_items SET quantity = 1, total = 20 WHERE id = '8a1fb6de-606d-459d-9be3-77635d98e201'; -- TICKET: CAJA MADERA (0.730 → 1)

-- Venta 6eef8490-6fef-435f-8854-3feb4df838bc (1 items)
UPDATE sale_items SET quantity = 5, total = 750 WHERE id = 'ce83fe0e-cff7-4bf4-b3b6-d24def007b52'; -- TICKET: ARANDANO SECO NATURAL (3.900 → 5)

-- Venta b2be4054-4eba-4b30-944b-3fd2d466079f (1 items)
UPDATE sale_items SET quantity = 1, total = 78 WHERE id = 'e4b436cc-bd4e-4e0a-8b57-508f1c4635a2'; -- MATH: ALFAJOR (2.994 → 1)

-- Venta 81fabee8-6055-49d5-8b2f-507e35712475 (3 items)
UPDATE sale_items SET quantity = 1, total = 185 WHERE id = '282cb085-40bb-4cdb-9c7e-6fb900981f7e'; -- MATH: ALMENDRA (0.733 → 1)
UPDATE sale_items SET quantity = 1, total = 610 WHERE id = '34294f14-4a4a-47dc-86b1-00459df1b735'; -- MATH: CACAHUATE 10KG CHINO (0.733 → 1)
UPDATE sale_items SET quantity = 1, total = 310 WHERE id = 'e75f307a-b6e7-462c-8b1e-77a85b4736b3'; -- MATH: CACAHUATE 5KG CHINO (0.733 → 1)

-- Venta af46d113-8eac-444e-967e-d828ef457339 (1 items)
UPDATE sale_items SET quantity = 1, total = 660 WHERE id = '7e46b61a-bb2e-452e-8710-635b468d8789'; -- MATH: CACAHUATE CANAY (2.848 → 1)

-- Venta 91c688eb-2f91-41f6-a19b-24939c43c5b4 (2 items)
UPDATE sale_items SET quantity = 1, total = 680 WHERE id = '140d38b3-84cd-4445-9f4a-4295575d59a6'; -- MATH: CIRUELA DISFRUTE (0.860 → 1)
UPDATE sale_items SET quantity = 1, total = 110 WHERE id = '5645af69-ec40-4b63-9287-7b16a61b55cb'; -- MATH: CIRUELA PASA SIN HUESO (0.860 → 1)

-- Venta ac046393-2b49-458f-9a43-07da80821d29 (4 items)
UPDATE sale_items SET quantity = 3, total = 21 WHERE id = '2183603a-9606-41d7-bf1c-d0ca3d3a2599'; -- MATH: CAJAS DOMINICO (2.730 → 3)
UPDATE sale_items SET quantity = 1, total = 100 WHERE id = 'b37afba5-bd61-4630-8f4c-60ff6cfbee9d'; -- MATH: CAJA PLÁSTICO (0.910 → 1)
UPDATE sale_items SET quantity = 3, total = 2805 WHERE id = '098945ae-6373-4336-929b-97a2addc9887'; -- MATH: CEREZA GMI (2.730 → 3)
UPDATE sale_items SET quantity = 1, total = 110 WHERE id = '8bdda7b5-e764-468e-8f46-ec5e26aa02cf'; -- MATH: AJO CAJA BLANCA PERUANO (0.910 → 1)

-- Venta 529fd89f-70f8-4912-ba03-47f8f54cc052 (1 items)
UPDATE sale_items SET quantity = 2, total = 300 WHERE id = 'e0aa0622-3063-4776-bdb4-f74906928ef7'; -- TICKET: ARANDANO SECO NATURAL (0.400 → 2)

-- Venta a462768a-891c-4a3e-b0bc-ff856f82229a (2 items)
UPDATE sale_items SET quantity = 1, total = 185 WHERE id = 'af6be57e-b3c2-4fb6-9d3a-06e604879e86'; -- MATH: ALMENDRA (0.137 → 1)
UPDATE sale_items SET quantity = 1, total = 150 WHERE id = '3e159302-6a57-4f4d-862b-ee586564317e'; -- MATH: ARANDANO SECO NATURAL (0.137 → 1)

-- Venta 2a454591-0f87-49e3-9b31-bc787a28915d (1 items)
UPDATE sale_items SET quantity = 2, total = 300 WHERE id = '159ff2ec-cf78-4fd5-a1df-a617963a80ad'; -- TICKET: ARANDANO SECO NATURAL (0.667 → 2)

-- Venta af7819ef-a632-4e63-b6b4-8271c2b4c077 (1 items)
UPDATE sale_items SET quantity = 4, total = 600 WHERE id = '7520d4c0-23d8-452d-986d-206621f1464e'; -- TICKET: ARANDANO SECO NATURAL (2.857 → 4)

-- Venta 60813b86-bf40-477e-8625-3db3bd3a95e5 (1 items)
UPDATE sale_items SET quantity = 4, total = 600 WHERE id = 'e1392f97-160d-4c7a-809a-ade3087dd880'; -- TICKET: ARANDANO SECO NATURAL (2.857 → 4)

-- Venta 469ffdec-4253-4143-a8c5-edb268dac696 (1 items)
UPDATE sale_items SET quantity = 4, total = 600 WHERE id = '1c0ccb14-194b-4529-8b00-9588d49175bb'; -- TICKET: ARANDANO SECO NATURAL (2.667 → 4)

-- Venta 4a71addd-60e0-4c6a-af3c-7cabda33e999 (1 items)
UPDATE sale_items SET quantity = 4, total = 600 WHERE id = '988a41cb-027d-46ef-a77e-998be663a155'; -- TICKET: ARANDANO SECO NATURAL (2.857 → 4)

-- Venta f0f6b44e-2883-44ef-8382-6436e6100674 (1 items)
UPDATE sale_items SET quantity = 4, total = 600 WHERE id = 'f443bc8c-3d98-4571-8783-3f46de04a532'; -- TICKET: ARANDANO SECO NATURAL (2.857 → 4)

-- Venta f2453593-ac83-4365-a795-63a35d5db8ce (1 items)
UPDATE sale_items SET quantity = 4, total = 600 WHERE id = 'c77dd27f-f442-49fe-b224-bb3cd57c3fac'; -- TICKET: ARANDANO SECO NATURAL (2.667 → 4)

-- Venta 774cd94e-664e-44aa-a718-871cf122190c (1 items)
UPDATE sale_items SET quantity = 4, total = 600 WHERE id = '57ccab71-efb9-4a73-80d2-a988f29fe238'; -- TICKET: ARANDANO SECO NATURAL (2.667 → 4)

-- Venta 7dfabd42-3b87-4260-a1b5-643cd75ca28c (3 items)
UPDATE sale_items SET quantity = 1, total = 440 WHERE id = '497a65b4-2633-4bc7-9f1d-707062aa4c09'; -- TICKET: TORONJA (0.773 → 1)
UPDATE sale_items SET quantity = 1, total = 710 WHERE id = 'bf286583-88cd-49e8-b4ee-acd57231af3d'; -- TICKET: MANZ. GOLDEN 113 FLAVOR (0.773 → 1)
UPDATE sale_items SET quantity = 1, total = 1050 WHERE id = 'c941253e-2bb7-434b-aabd-ec9870086822'; -- TICKET: MANZ. GOLDEN 88 PR Y MANSON (0.773 → 1)

-- Venta 551ce39c-7f9c-4be1-8861-ae4dc39b3d9f (1 items)
UPDATE sale_items SET quantity = 5, total = 1010 WHERE id = '898de379-2aa6-4396-8259-f72d51bf5790'; -- TICKET: Arandano (3.864 → 5)

-- Venta 6a18f4f3-651c-486b-b0b0-07fd410238d2 (2 items)
UPDATE sale_items SET quantity = 3, total = 450 WHERE id = '2e8fa7bd-8f15-4ba5-ad30-c7203fa74691'; -- TICKET: ARANDANO SECO NATURAL (2.473 → 3)
UPDATE sale_items SET quantity = 2, total = 404 WHERE id = 'dd3d66f5-f383-41c0-a119-e19d02e39d85'; -- TICKET: Arandano (1.649 → 2)

-- Venta da8c2476-2911-4ca0-a727-48179bfa8f2a (1 items)
UPDATE sale_items SET quantity = 6, total = 1212 WHERE id = 'f9fe9e34-25f2-4bfa-9ebe-3c1c5b99f3b8'; -- TICKET: Arandano (5.010 → 6)

-- Venta 4de973f3-88af-4034-9ad1-d0ba9fd23020 (4 items)
UPDATE sale_items SET quantity = 1, total = 202 WHERE id = '87577892-feb4-44c3-a3de-deb7c1de85dd'; -- MATH: Arandano (0.941 → 1)
UPDATE sale_items SET quantity = 1, total = 310 WHERE id = '03de5e12-197c-4fe3-8c3b-d3d0e4b93dce'; -- MATH: CACAHUATE 5KG CHINO (0.941 → 1)
UPDATE sale_items SET quantity = 1, total = 640 WHERE id = 'b59e61d2-19af-4aa5-84bd-7a30c7a01bc9'; -- MATH: CEREZA 10.5 NORDIC (0.941 → 1)
UPDATE sale_items SET quantity = 1, total = 680 WHERE id = 'eb5a05fc-351e-4da1-ad3f-dff28de8f85b'; -- MATH: CIRUELA DISFRUTE (0.941 → 1)

-- Venta 47d97061-e4dc-4273-bad1-98d4e0b49eed (8 items)
UPDATE sale_items SET quantity = 1, total = 202 WHERE id = '29d369c1-8d3c-425c-a48a-88e41bc1910a'; -- TICKET: Arandano (0.819 → 1)
UPDATE sale_items SET quantity = 1, total = 150 WHERE id = 'ceee9862-345f-43f5-8adb-dda9a0b999d8'; -- TICKET: ARANDANO SECO NATURAL (0.819 → 1)
UPDATE sale_items SET quantity = 1, total = 25 WHERE id = '8ea3139d-3ae0-4f1e-9027-c8c6b9d28c20'; -- TICKET: GERMINADO (0.819 → 1)
UPDATE sale_items SET quantity = 1, total = 110 WHERE id = '1cb58f04-92e1-431a-8b68-c58ed5b9c37f'; -- TICKET: FRUTA SECA SURTIDA (0.819 → 1)
UPDATE sale_items SET quantity = 1, total = 500 WHERE id = 'ed077731-48d8-4260-b4a2-02b0d8598ebe'; -- TICKET: MANDARINA PROVET (0.819 → 1)
UPDATE sale_items SET quantity = 1, total = 32 WHERE id = '64c751e9-677c-4ba5-b048-e5bf29b92c7b'; -- TICKET: MANZ. GALA GRANEL (0.819 → 1)
UPDATE sale_items SET quantity = 1, total = 50 WHERE id = '9dfaeadf-6527-4729-9483-de8e7ef03412'; -- TICKET: MIEL COMERCIAL 1KG/12PZ (0.819 → 1)
UPDATE sale_items SET quantity = 1, total = 65 WHERE id = '259c6197-059a-4fb7-a42c-cb5bca41808a'; -- TICKET: MIEL C/ PENCA IKG /12 (0.819 → 1)

-- Venta f37717a8-2c44-4611-85b5-f87c75c0a449 (1 items)
UPDATE sale_items SET quantity = 1, total = 680 WHERE id = 'e00f38c6-f753-4768-9b56-bf30e95bd964'; -- TICKET-PRICE: CIRUELA DISFRUTE (1.002 → 1)

-- Venta fdc5d322-92f2-4d60-9e5e-2f4e24436fc1 (10 items)
UPDATE sale_items SET quantity = 1, total = 202 WHERE id = 'c2012d55-07d6-4720-8446-dc15069d1bc0'; -- MATH: Arandano (0.905 → 1)
UPDATE sale_items SET quantity = 1, total = 150 WHERE id = '306fe16e-9efb-4dee-9fa0-d5552973e408'; -- MATH: ARANDANO SECO NATURAL (0.905 → 1)
UPDATE sale_items SET quantity = 1, total = 310 WHERE id = '1a266b35-1d1d-4d4f-a61d-d7cecce152a9'; -- MATH: CACAHUATE 5KG CHINO (0.905 → 1)
UPDATE sale_items SET quantity = 1, total = 20 WHERE id = 'c991f507-9686-4350-bcc6-2968097c7936'; -- MATH: CAJA MADERA (0.905 → 1)
UPDATE sale_items SET quantity = 4, total = 400 WHERE id = '9ab60d79-aedf-41c3-bd6b-daa8b37c05c6'; -- MATH: CAJA PLÁSTICO (3.622 → 4)
UPDATE sale_items SET quantity = 1, total = 7 WHERE id = '7be18849-b959-4f26-834f-11728a2c6e08'; -- MATH: CAJAS DOMINICO (0.905 → 1)
UPDATE sale_items SET quantity = 1, total = 35 WHERE id = 'c43843e3-e80a-4a89-af6a-15115737e02f'; -- MATH: HOJAS DE GUANABANA (0.905 → 1)
UPDATE sale_items SET quantity = 1, total = 580 WHERE id = '6fcd2991-6c06-40fc-9866-286ab27ab19d'; -- MATH: LIMON CRISTALIZADO (0.905 → 1)
UPDATE sale_items SET quantity = 1, total = 940 WHERE id = 'ae826033-37f4-4875-9818-4f347ca344db'; -- MATH: MAMEY ESPECIAL CAJA DE PLASTICO (0.905 → 1)
UPDATE sale_items SET quantity = 1, total = 500 WHERE id = '6dd8fed1-2c83-4011-8eac-f6000c79c289'; -- MATH: MANDARINA PROVET (0.905 → 1)

-- Venta 8a544086-fd42-463e-a78a-4f72787fca90 (1 items)
UPDATE sale_items SET quantity = 1, total = 920 WHERE id = '08d2f189-026c-4716-8d08-32f43a2d0896'; -- TICKET: JAMAICA (0.976 → 1)

-- Venta fe3c7f4c-6c85-488d-a26f-bd625c716905 (13 items)
UPDATE sale_items SET quantity = 3, total = 195 WHERE id = 'c6ec1201-e1f1-4e78-9a46-97545dd1be8f'; -- MATH: MIEL C/ PENCA IKG /12 (2.139 → 3)
UPDATE sale_items SET quantity = 2, total = 100 WHERE id = '024fd801-09eb-4e07-b568-26a227a39b2d'; -- MATH: MIEL COMERCIAL 1KG/12PZ (1.426 → 2)
UPDATE sale_items SET quantity = 1, total = 80 WHERE id = '82403ab2-f63f-4d47-a0c3-c62264780fb6'; -- MATH: MIEL PURA 700GR/24PZ (0.713 → 1)
UPDATE sale_items SET quantity = 1, total = 340 WHERE id = '73d08cf1-4d72-45f6-9835-d72f610fee7f'; -- MATH: PLATANO COSTILLON (0.713 → 1)
UPDATE sale_items SET quantity = 1, total = 23 WHERE id = '6684b8df-3b78-4815-9daf-f3eef477fd6a'; -- MATH: PLATANO COSTILLON (0.713 → 1)
UPDATE sale_items SET quantity = 1, total = 80 WHERE id = 'dd8bca30-70d9-4bfb-a199-a37c832a1cd1'; -- MATH: UVA PASA JUMBO (0.713 → 1)
UPDATE sale_items SET quantity = 1, total = 35 WHERE id = 'd66d4549-eac8-4bbc-b1ad-935d6eff2f11'; -- MATH: ZARZAMORA (0.713 → 1)
UPDATE sale_items SET quantity = 1, total = 630 WHERE id = 'd74723fc-bb30-4419-8066-5825ccc5e26f'; -- MATH: PERA ASIATICA SAND PEAR (0.713 → 1)
UPDATE sale_items SET quantity = 5, total = 200 WHERE id = 'a368af9b-a978-4d86-a31e-feeaf525fafd'; -- MATH: MIEL COMERCIAL 700GR/24PZ (3.565 → 5)
UPDATE sale_items SET quantity = 1, total = 860 WHERE id = '067911e7-1533-4e70-953a-0fae77d852eb'; -- MATH: MANZ. GALA 88 BLUE STAR (0.713 → 1)
UPDATE sale_items SET quantity = 2, total = 64 WHERE id = '8ff68d06-ace1-436c-8535-645637ea6735'; -- MATH: MANZ. GALA GRANEL (1.426 → 2)
UPDATE sale_items SET quantity = 2, total = 1880 WHERE id = '02885347-8402-4d37-8e20-d162ee2ae9b9'; -- MATH: MAMEY ESPECIAL CAJA DE PLASTICO (1.426 → 2)
UPDATE sale_items SET quantity = 1, total = 740 WHERE id = '825b7bb8-b963-4fb5-823e-f8411100f44d'; -- MATH: KIWI N. ZESPRI (0.713 → 1)

-- Venta 8ca82bd6-b181-4305-bc3c-6ed366c5db96 (8 items)
UPDATE sale_items SET quantity = 1, total = 202 WHERE id = '9277fa5b-eacf-4522-b44f-4a820867bff1'; -- TICKET: Arandano (0.790 → 1)
UPDATE sale_items SET quantity = 1, total = 150 WHERE id = 'af74dae4-4f57-4f5e-bb49-1f2de23a931f'; -- TICKET: ARANDANO SECO NATURAL (0.790 → 1)
UPDATE sale_items SET quantity = 1, total = 20 WHERE id = '6c0afc7f-97e5-4867-aa05-7143d85de0e9'; -- TICKET: CAJA MADERA (0.790 → 1)
UPDATE sale_items SET quantity = 1, total = 100 WHERE id = 'b67ee5d6-c282-45ca-bab1-a2f768445dd6'; -- TICKET: CAJA PLÁSTICO (0.790 → 1)
UPDATE sale_items SET quantity = 1, total = 775 WHERE id = '04133b59-5b7f-4ab6-9c31-3ddf44e8a7e1'; -- TICKET: DURAZNO GRANEL MOONLIGHT (0.790 → 1)
UPDATE sale_items SET quantity = 6, total = 480 WHERE id = 'fa1ac28d-a2dd-4b1c-aeed-e577be1fcd26'; -- TICKET: JAMAICA (4.740 → 6)
UPDATE sale_items SET quantity = 11, total = 407 WHERE id = '967b8ef8-5105-4601-a4db-7a47a9d78751'; -- TICKET: MAMEY ESPECIAL CAJA DE PLASTICO (8.690 → 11)
UPDATE sale_items SET quantity = 1, total = 500 WHERE id = 'aee3c3aa-c391-476d-bbd1-1bf12a4a08ea'; -- TICKET: MANDARINA PROVET (0.790 → 1)

-- Venta 25321c58-f9dc-46af-83db-2832e884f649 (5 items)
UPDATE sale_items SET quantity = 2, total = 1000 WHERE id = '50cd0dbe-f1a8-4c19-b133-4709d7ae3e24'; -- MATH: MANDARINA PROVET (1.798 → 2)
UPDATE sale_items SET quantity = 1, total = 860 WHERE id = 'ca5374b1-c1be-478d-b97e-5da434b2c937'; -- MATH: MANZ. GALA 88 BLUE STAR (0.899 → 1)
UPDATE sale_items SET quantity = 1, total = 630 WHERE id = 'b0abf3a1-46e3-4e1c-81c0-700ce8b0076d'; -- MATH: PERA ASIATICA SAND PEAR (0.899 → 1)
UPDATE sale_items SET quantity = 2, total = 1280 WHERE id = 'b88e366a-24ec-43ce-94d9-e2038c2b4772'; -- MATH: CEREZA 10.5 NORDIC (1.798 → 2)
UPDATE sale_items SET quantity = 5, total = 3650 WHERE id = '8a57f147-d951-470b-8f49-436a25d9ffb6'; -- MATH: DURAZNO PAQUIME 50 (4.495 → 5)

-- Venta ef1e7db7-ec4a-47da-850e-512ccd671a11 (5 items)
UPDATE sale_items SET quantity = 1, total = 940 WHERE id = 'fd0312d6-2c8f-4213-960e-eb395f844e11'; -- MATH: MAMEY ESPECIAL CAJA DE PLASTICO (0.948 → 1)
UPDATE sale_items SET quantity = 2, total = 1000 WHERE id = '343c1525-f075-4b11-98d5-181a62f7bba7'; -- MATH: MANDARINA PROVET (1.897 → 2)
UPDATE sale_items SET quantity = 3, total = 1770 WHERE id = 'ff5102ec-c2c3-4aa4-a8f8-b3a2e5a4b83c'; -- MATH: MANZ. DELICIA 113 N.2 INDEPENDENCIA CAJA ROJA (2.845 → 3)
UPDATE sale_items SET quantity = 4, total = 1960 WHERE id = '80604974-6948-443f-a966-78e4a33f44b4'; -- MATH: MANZ. GALA #44 INDEP (3.793 → 4)
UPDATE sale_items SET quantity = 5, total = 4300 WHERE id = '4d34540c-4e10-404c-8e01-9edef20ce5d5'; -- MATH: MANZ. GALA 88 BLUE STAR (4.741 → 5)

-- Venta 2ee8ebd2-8471-49c5-b876-1bfcd66a6dd0 (1 items)
UPDATE sale_items SET quantity = 8, total = 1200 WHERE id = '21f6d3ab-3c99-48f0-b460-32ea47219771'; -- TICKET: ARANDANO SECO NATURAL (2.014 → 8)

-- Venta 5115df48-4814-454a-924b-08ed5b88ae7f (2 items)
UPDATE sale_items SET quantity = 2, total = 780 WHERE id = 'e31d46b1-2688-40dc-86e8-aa7dbfd14b0a'; -- MATH: TORONJA (0.684 → 2)
UPDATE sale_items SET quantity = 1, total = 360 WHERE id = '1d78ee52-e609-46b7-8cf7-cfa477ecbcbe'; -- MATH: NECTARIN ROJO GEOFRUT (0.342 → 1)

-- ============================================================
-- BLOQUE CATCH-ALL: cubre items decimales no listados arriba
-- Usa ratio matemático: min(qty) por venta = nonValeRatio del bug
-- ============================================================
WITH already_fixed AS (
  SELECT id FROM sale_items WHERE id IN (
    '6bc369bb-9fe8-4e1e-b380-054fa5a37692',
    'aa374282-9710-4233-878e-81c3709de3cf',
    '56e28cd6-a576-4385-a7be-42461cc73aba',
    'cc50bc1c-9268-4521-869d-fd961d14ef4a',
    '49e4dac2-8661-473e-9f3c-d5873408bf55',
    '1e580be0-4b12-46ff-aacb-568a0808864c',
    'ae330504-1d35-41c0-a599-4e1a414d6805',
    '5e147905-3839-4c33-9478-91c61dfc355f',
    '3c805181-a30b-4dc0-958d-71d5cd36fe79',
    'f6a621f2-42e9-43bd-a455-e240aaa1d75f',
    '48d838b0-e1c1-4fa6-8855-b974e942571a',
    '08006567-03ea-4c1e-b382-f166ce1ba639',
    '52c69bf2-c6f9-44a3-8455-c561a81c0d98',
    '8a1fb6de-606d-459d-9be3-77635d98e201',
    'ce83fe0e-cff7-4bf4-b3b6-d24def007b52',
    'e4b436cc-bd4e-4e0a-8b57-508f1c4635a2',
    '282cb085-40bb-4cdb-9c7e-6fb900981f7e',
    '34294f14-4a4a-47dc-86b1-00459df1b735',
    'e75f307a-b6e7-462c-8b1e-77a85b4736b3',
    '7e46b61a-bb2e-452e-8710-635b468d8789',
    '140d38b3-84cd-4445-9f4a-4295575d59a6',
    '5645af69-ec40-4b63-9287-7b16a61b55cb',
    '2183603a-9606-41d7-bf1c-d0ca3d3a2599',
    'b37afba5-bd61-4630-8f4c-60ff6cfbee9d',
    '098945ae-6373-4336-929b-97a2addc9887',
    '8bdda7b5-e764-468e-8f46-ec5e26aa02cf',
    'e0aa0622-3063-4776-bdb4-f74906928ef7',
    'af6be57e-b3c2-4fb6-9d3a-06e604879e86',
    '3e159302-6a57-4f4d-862b-ee586564317e',
    '159ff2ec-cf78-4fd5-a1df-a617963a80ad',
    '7520d4c0-23d8-452d-986d-206621f1464e',
    'e1392f97-160d-4c7a-809a-ade3087dd880',
    '1c0ccb14-194b-4529-8b00-9588d49175bb',
    '988a41cb-027d-46ef-a77e-998be663a155',
    'f443bc8c-3d98-4571-8783-3f46de04a532',
    'c77dd27f-f442-49fe-b224-bb3cd57c3fac',
    '57ccab71-efb9-4a73-80d2-a988f29fe238',
    '497a65b4-2633-4bc7-9f1d-707062aa4c09',
    'bf286583-88cd-49e8-b4ee-acd57231af3d',
    'c941253e-2bb7-434b-aabd-ec9870086822',
    '898de379-2aa6-4396-8259-f72d51bf5790',
    '2e8fa7bd-8f15-4ba5-ad30-c7203fa74691',
    'dd3d66f5-f383-41c0-a119-e19d02e39d85',
    'f9fe9e34-25f2-4bfa-9ebe-3c1c5b99f3b8',
    '87577892-feb4-44c3-a3de-deb7c1de85dd',
    '03de5e12-197c-4fe3-8c3b-d3d0e4b93dce',
    'b59e61d2-19af-4aa5-84bd-7a30c7a01bc9',
    'eb5a05fc-351e-4da1-ad3f-dff28de8f85b',
    '29d369c1-8d3c-425c-a48a-88e41bc1910a',
    'ceee9862-345f-43f5-8adb-dda9a0b999d8',
    '8ea3139d-3ae0-4f1e-9027-c8c6b9d28c20',
    '1cb58f04-92e1-431a-8b68-c58ed5b9c37f',
    'ed077731-48d8-4260-b4a2-02b0d8598ebe',
    '64c751e9-677c-4ba5-b048-e5bf29b92c7b',
    '9dfaeadf-6527-4729-9483-de8e7ef03412',
    '259c6197-059a-4fb7-a42c-cb5bca41808a',
    'e00f38c6-f753-4768-9b56-bf30e95bd964',
    'c2012d55-07d6-4720-8446-dc15069d1bc0',
    '306fe16e-9efb-4dee-9fa0-d5552973e408',
    '1a266b35-1d1d-4d4f-a61d-d7cecce152a9',
    'c991f507-9686-4350-bcc6-2968097c7936',
    '9ab60d79-aedf-41c3-bd6b-daa8b37c05c6',
    '7be18849-b959-4f26-834f-11728a2c6e08',
    'c43843e3-e80a-4a89-af6a-15115737e02f',
    '6fcd2991-6c06-40fc-9866-286ab27ab19d',
    'ae826033-37f4-4875-9818-4f347ca344db',
    '6dd8fed1-2c83-4011-8eac-f6000c79c289',
    '08d2f189-026c-4716-8d08-32f43a2d0896',
    'c6ec1201-e1f1-4e78-9a46-97545dd1be8f',
    '024fd801-09eb-4e07-b568-26a227a39b2d',
    '82403ab2-f63f-4d47-a0c3-c62264780fb6',
    '73d08cf1-4d72-45f6-9835-d72f610fee7f',
    '6684b8df-3b78-4815-9daf-f3eef477fd6a',
    'dd8bca30-70d9-4bfb-a199-a37c832a1cd1',
    'd66d4549-eac8-4bbc-b1ad-935d6eff2f11',
    'd74723fc-bb30-4419-8066-5825ccc5e26f',
    'a368af9b-a978-4d86-a31e-feeaf525fafd',
    '067911e7-1533-4e70-953a-0fae77d852eb',
    '8ff68d06-ace1-436c-8535-645637ea6735',
    '02885347-8402-4d37-8e20-d162ee2ae9b9',
    '825b7bb8-b963-4fb5-823e-f8411100f44d',
    '9277fa5b-eacf-4522-b44f-4a820867bff1',
    'af74dae4-4f57-4f5e-bb49-1f2de23a931f',
    '6c0afc7f-97e5-4867-aa05-7143d85de0e9',
    'b67ee5d6-c282-45ca-bab1-a2f768445dd6',
    '04133b59-5b7f-4ab6-9c31-3ddf44e8a7e1',
    'fa1ac28d-a2dd-4b1c-aeed-e577be1fcd26',
    '967b8ef8-5105-4601-a4db-7a47a9d78751',
    'aee3c3aa-c391-476d-bbd1-1bf12a4a08ea',
    '50cd0dbe-f1a8-4c19-b133-4709d7ae3e24',
    'ca5374b1-c1be-478d-b97e-5da434b2c937',
    'b0abf3a1-46e3-4e1c-81c0-700ce8b0076d',
    'b88e366a-24ec-43ce-94d9-e2038c2b4772',
    '8a57f147-d951-470b-8f49-436a25d9ffb6',
    'fd0312d6-2c8f-4213-960e-eb395f844e11',
    '343c1525-f075-4b11-98d5-181a62f7bba7',
    'ff5102ec-c2c3-4aa4-a8f8-b3a2e5a4b83c',
    '80604974-6948-443f-a966-78e4a33f44b4',
    '4d34540c-4e10-404c-8e01-9edef20ce5d5',
    '21f6d3ab-3c99-48f0-b460-32ea47219771',
    'e31d46b1-2688-40dc-86e8-aa7dbfd14b0a',
    '1d78ee52-e609-46b7-8cf7-cfa477ecbcbe'
  )
),
sale_base_ratio AS (
  SELECT sale_id, MIN(quantity::numeric) AS base_ratio
  FROM sale_items
  WHERE quantity <> FLOOR(quantity)
    AND id NOT IN (SELECT id FROM already_fixed)
  GROUP BY sale_id
),
corrections AS (
  SELECT
    si.id,
    ROUND(si.quantity::numeric / sbr.base_ratio)::integer AS corrected_qty,
    ROUND(ROUND(si.quantity::numeric / sbr.base_ratio) * si.price::numeric, 2) AS corrected_total
  FROM sale_items si
  JOIN sale_base_ratio sbr ON si.sale_id = sbr.sale_id
  WHERE si.quantity <> FLOOR(si.quantity)
    AND si.id NOT IN (SELECT id FROM already_fixed)
    AND ABS(si.quantity::numeric / sbr.base_ratio - ROUND(si.quantity::numeric / sbr.base_ratio)) < 0.05
)
UPDATE sale_items
SET
  quantity = c.corrected_qty,
  total    = c.corrected_total
FROM corrections c
WHERE sale_items.id = c.id
  AND ABS(sale_items.quantity::numeric - c.corrected_qty) > 0.001;

COMMIT;

-- Resumen hardcodeados: 101 items corregidos, 0 revisión manual
-- El bloque catch-all cubre los items decimales adicionales no en la lista.