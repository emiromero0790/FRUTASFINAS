# Sistema ERP DURAN

## Overview
Sistema ERP DURAN is a comprehensive POS (Point of Sale) and ERP (Enterprise Resource Planning) system built with React, TypeScript, and Vite. It aims to provide complete business management functionality, including inventory, sales, accounting, and executive reporting. The project's vision is to offer an all-in-one solution for retail and enterprise operations, enhancing efficiency and decision-making through integrated modules.

## User Preferences
- I prefer simple language and clear, concise explanations.
- I want an iterative development approach, where features are built and reviewed incrementally.
- Ask for my confirmation before making any major architectural changes or significant code refactors.
- Ensure that the agent prioritizes fixing bugs and implementing features related to the POS and Inventory modules, as these are critical for daily operations.
- Do not make changes to the `supabase/migrations/` folder without explicit instruction, as these are managed through Supabase CLI.

## System Architecture

### UI/UX Decisions
The system utilizes Tailwind CSS for styling, ensuring a modern and responsive design. Icons are provided by Lucide React. The application supports multi-role authentication with different access levels (Admin, Warehouse, Sales, POS) affecting UI visibility and functionality. A TV display mode is available via the `/header-only` route, and the POS interface supports multiple simultaneous orders with tab management.

### Technical Implementations
The frontend is built with React 18 and TypeScript, using Vite 5 as the build tool. React Router DOM v7 handles routing. The application uses localStorage for session persistence and to determine the system type (POS vs. ERP). Real-time product synchronization for multi-user sales is implemented using Supabase Realtime, listening to `products` table events to ensure live stock updates across POS terminals.

### Feature Specifications
- **POS System**: Core retail operations, including auto-distribution from warehouses, cash management with vault movements, and detailed cash cut reports. Enhanced with features like "Autodistribuir Todo" and automatic ticket printing for cash movements. Bank account selection is required for transfer payments.
- **Inventory Management**: Product tracking, warehouse transfers, stock adjustments, and inventory reversion on sale/purchase deletions. Includes a "tara" field for products requiring weight measurement and an option to show only products with stock > 0. Inventory data can be exported to Excel (CSV) and PDF.
- **Sales**: Client management, pricing, invoicing (CFDI), and comprehensive sales reports.
- **Accounting**: Bank transactions, expenses, and cash flow tracking. Automated entries from purchases are protected from manual modification.
- **Executive Dashboard**: Provides analytics, cash register cuts, and various comprehensive reports.
- **Multi-role Authentication**: Supports Admin, Warehouse, Sales, and POS user roles with granular permissions managed via a `usePermissions` hook, allowing fine-grained control over features like cancellations, free pricing, and sales without stock.
- **User & Employee Management**: Includes fields for job titles (`puesto`) and associated users (`usuario_asociado`), with improved error handling for user edits.
- **Purchase Order Management**: Robust handling of purchase orders with inventory movement tracking, complete stock reversion on deletion, and detailed Kardex entries. Warehouse changes during purchase edits are carefully managed with corresponding stock adjustments.
- **POS Edit Sale Modal**: Allows editing paid/pending sales with admin authorization (Admin role or permiso_cancelar permission). Supports quantity modifications, item deletion, and observation edits with automatic stock adjustment and inventory movement tracking.
- **Cash Movements**: Dual-selector system with "Tipo de Movimiento" (Depósito Bancario, Gasto, Otros, Pago Proveedor, Préstamo, Traspaso Caja) and "Categoría de Gasto" (30+ expense categories). All tipos except 'traspaso_caja' generate ERP expenses.
- **Remisiones Enhancement**: Single-click expands row to show product details; double-click auto-creates remisión with folio and original sale observations.
- **POS Credit Clients Report**: Accessible from POS Historial menu, displays credit clients with limits, balances, and movement history in a modal without leaving POS interface. Supports multiple vales/anticipos selection in credit payment modal.

### System Design Choices
The project is structured with clear separation of concerns: `components`, `context`, `data`, `hooks`, `lib`, `pages`, and `types`. Environment variables are used for Supabase configuration, with graceful fallbacks. The Vite server is configured for Replit compatibility, binding to `0.0.0.0:5000` and using WSS for HMR. Database migrations are managed through Supabase CLI.

### PWA & Offline Sales (NEW - January 2026)
The application has been converted to a Progressive Web App (PWA) with offline-first capabilities:

- **PWA Features**:
  - App can be installed on desktop/tablet as native-like application
  - Service worker caches HTML, JS, CSS for offline access
  - Manifest.json with DURAN ERP branding and icons
  - Auto-update mechanism for new versions

- **Offline Sales System**:
  - Uses Dexie.js (IndexedDB wrapper) to store sales when offline
  - Sales are queued locally with UUID for deduplication
  - Automatic sync when connection is restored
  - Visual indicator shows online/offline status and pending sales count (navbar)
  - Manual sync button available when online
  - **Offline Payment Processing**: Cash, card, transfer, and credit payments allowed offline; vales and anticipos require internet connection
  - **Offline Credit Sales**: Clients synced to IndexedDB on login; credit limit validation happens locally; warning modal (no admin password required) allows user to continue or cancel when limit exceeded; balance updates stored locally and synced to Supabase when online

- **Offline Authentication**:
  - After successful online login, session is stored in IndexedDB
  - Users who previously logged in can access POS offline (email must match)
  - Session tokens expire after 24 hours

- **Offline Warehouse Handling**:
  - When offline, the warehouse distribution modal is skipped
  - All sales default to "BODEGA" warehouse
  - Stock is decremented from BODEGA when synced online

- **Key Files**:
  - `src/db/indexeddb.ts` - Dexie database schema and helpers
  - `src/utils/sync.ts` - Sync logic and online/offline detection
  - `src/context/OnlineStatusContext.tsx` - React context for online status
  - `sql/sync_offline_sale_rpc.sql` - Supabase RPC for atomic sale sync

- **Important**: The RPC `sync_offline_sale` must be created in Supabase. See `sql/sync_offline_sale_rpc.sql`.

### Deleted Sales Audit Log (NEW - March 2026)
- **Table**: `deleted_sales` — must be created in Supabase Studio by running `sql/create_deleted_sales_table.sql`
- **Purpose**: Archives original sale data whenever a sale is deleted or edited from "Todos los pedidos"
- **Key columns**: `original_sale_id` (the sale's UUID in `sales`), `deleted_at`, `deleted_by`, `deletion_type` ('deleted' | 'edited')
- **Cash register impact**: When a sale is deleted or edited, `total_sales`, `total_cash`, `total_card`, `total_transfer`, and `expected_cash` are recomputed from remaining payments in `cash_registers`
- **Ventas Canceladas tab**: New tab in "Mis Pedidos" modal shows all deleted sales from `deleted_sales` where `deletion_type = 'deleted'`

### Ticket Storage System (UPDATED - January 2026)
The system uses Supabase Storage for ticket storage and reprint functionality:

- **Supabase Storage Bucket**: `Tickets` (public bucket)
  - Stores original ticket files as .txt when first generated
  - File naming convention: `Ticket_{sale_id}.txt` for regular sales
  - Credit tickets: `Ticket_Credito_Cliente_{sale_id}.txt` and `Ticket_Credito_Caja_{sale_id}.txt`
  - Each ticket includes full sale ID for easy retrieval

- **Ticket Generation Flow**:
  1. When a sale is completed and ticket is printed, the ticket content is generated
  2. Ticket is downloaded locally to user's computer
  3. Same ticket content is uploaded to Supabase Storage bucket "Tickets"
  4. File is stored with `upsert: true` to allow overwrites

- **Ticket Reprint Feature**:
  - Printer icon in "Mis Pedidos" for paid/pending orders
  - Downloads original ticket directly from Storage bucket (NOT regenerated)
  - Searches for ticket by sale_id in file name
  - Shows message if ticket was created before storage implementation

- **Key Implementation Files**:
  - `src/components/POS/POSPaymentModal.tsx` - Upload tickets on payment
  - `src/components/POS/POSOrdersModal.tsx` - Download tickets for reprint

- **Note**: The `payment_details` table is deprecated and no longer used. All ticket data is stored as files in the Storage bucket.

## External Dependencies
- **Database**: Supabase (PostgreSQL)
- **Frontend Framework**: React 18
- **Build Tool**: Vite 5
- **Routing**: React Router DOM v7
- **Styling**: Tailwind CSS
- **Icons**: Lucide React
- **PWA**: vite-plugin-pwa, workbox-window
- **Offline Storage**: Dexie.js (IndexedDB)