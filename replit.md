# Sistema ERP DURAN

## Overview
A comprehensive POS (Point of Sale) and ERP (Enterprise Resource Planning) system built with React, TypeScript, and Vite. This application provides complete business management functionality including inventory, sales, accounting, and executive reporting.

## Project Structure

### Technology Stack
- **Frontend Framework**: React 18 with TypeScript
- **Build Tool**: Vite 5
- **Routing**: React Router DOM v7
- **Styling**: Tailwind CSS
- **Database**: Supabase (PostgreSQL)
- **Icons**: Lucide React

### Key Features
- **POS System**: Point of sale interface for retail operations
- **Inventory Management**: Product tracking, warehouse transfers, stock adjustments
- **Sales**: Client management, pricing, invoicing (CFDI), sales reports
- **Accounting**: Bank transactions, expenses, cash flow tracking
- **Executive Dashboard**: Analytics, cash register cuts, comprehensive reports
- **Multi-role Authentication**: Different access levels for Admin, Warehouse, Sales, and POS users

## Directory Structure
```
src/
├── components/
│   ├── Almacen/        # Warehouse components
│   ├── Auth/           # Authentication components
│   ├── Common/         # Shared/reusable components
│   ├── Layout/         # Layout components (Header, Sidebar)
│   └── POS/            # Point of sale components
├── context/
│   └── AuthContext.tsx # Authentication context
├── data/
│   └── mockData.ts     # Mock data for development
├── hooks/              # Custom React hooks for data fetching
├── lib/
│   └── supabase.ts     # Supabase client configuration
├── pages/              # Route pages
│   ├── Almacen/        # Warehouse pages
│   ├── Contabilidad/   # Accounting pages
│   ├── Ejecutivo/      # Executive pages
│   └── Ventas/         # Sales pages
└── types/              # TypeScript type definitions
```

## Development Setup

### Environment Variables Required
The application requires Supabase connection details:
- `VITE_SUPABASE_URL`: Your Supabase project URL
- `VITE_SUPABASE_ANON_KEY`: Your Supabase anonymous key

**Note**: The app includes graceful fallbacks if Supabase is not configured, preventing crashes during initial setup.

### Running the Application
The project is configured to run on port 5000 with proper Replit integration:
- Development server: `npm run dev`
- Build: `npm run build`
- Preview: `npm run preview`

### Vite Configuration
The Vite server is configured to:
- Bind to `0.0.0.0:5000` for Replit compatibility
- Use WebSocket Secure (WSS) for HMR with proper client port routing
- Support both development and preview modes

## Database Schema
The application uses Supabase with extensive migrations in the `supabase/migrations/` directory. Key tables include:
- Users and authentication
- Products and inventory
- Sales and orders
- Clients and suppliers
- Accounting transactions
- Cash register operations

## User Roles & Access
- **Admin**: Full system access
- **Warehouse**: Inventory and purchase management
- **Sales**: Client and sales operations
- **POS**: Point of sale interface only

## Current Status
✅ **Fully Configured and Running**
- Supabase database connected and operational
- Development server running on port 5000
- All dependencies installed
- Deployment configuration ready
- No compilation errors

## Recent Changes
- **2025-12-13**: POS Enhancements & Inventory Export Features
  - **POS Auto-Distribute Button**: Added "Autodistribuir Todo" button in payment modal
    - Automatically distributes all order products from BODEGA warehouse (fallback to FRIJOL)
    - Shows distribution status and any stock issues
    - Distribution data passed to payment flow via `warehouseDistribution` in paymentData
  
  - **Cash Movements Improvements**:
    - Automatic ticket printing when registering cash movements (monto, cargo, descripción, hora)
    - New "Bóveda" tab section for cash movements going directly to vault
    - Cash movements now require an open cash register before creation
    - Header shows "Sin caja abierta" indicator when no register is open
  
  - **Transfer Payment Bank Account**:
    - Bank account selection required for transfer payments
    - Validation blocks payment if transfer selected without bank account
    - Bank account info (id, banco, last4) included in paymentData
    - Ticket shows destination bank account with last 4 digits
  
  - **Inventory View Enhancements** (ERP):
    - Toggle filter button to show only products with stock > 0
    - Stock column moved to appear right after "Código" column
    - Export to Excel (CSV format) button with UTF-8 encoding
    - Export to PDF button with print dialog and totals summary
    - Filter status banner shows count of filtered vs total products

- **2025-11-18**: User Management, Real-time Stock Synchronization & POS Pre-Cut Auto-Print
  - **User Edit Fix**: Fixed database constraint error when editing users in USUARIOS module
    - Changed role values from `'Admin' | 'Gerente' | 'Empleado'` to `'Admin' | 'Almacen' | 'Ventas' | 'Punto de Venta'`
    - Updated UI to display friendly Spanish names: Administrador, Almacén, Ventas, Punto de Venta
    - **Important**: Database stores "Almacen" (without accent) while UI shows "Almacén" (with accent)
    - Fixed check constraint violation error (23514)
    - Improved error handling to show complete Supabase error messages
  
  - **POS Pre-Cut Auto-Print**: Modified "Vista Previa Pre-Corte" button to automatically print
    - Removed modal dialog - now directly generates print window
    - Automatically triggers browser print dialog when clicked
    - Print window shows formatted pre-cut details (sales, cash, tickets, etc.)
    - Auto-closes print window after printing completes
    - Provides instant pre-cut ticket without manual steps
  
  - **Real-time Multi-user Stock Synchronization**
  - **Supabase Realtime Integration**: Implemented real-time product synchronization for concurrent multi-user sales
    - Added Realtime subscription to `products` table in `usePOS` hook
    - Listens to all database events (INSERT, UPDATE, DELETE) on products
    - Automatically refreshes product list when any user makes a sale
    - Enables multiple cashiers to sell simultaneously with live stock updates
    - Channel cleanup on component unmount to prevent memory leaks
  - **Important**: Requires Supabase Realtime to be enabled for the `products` table in Supabase dashboard
    - Go to Database → Tables → products → Enable Realtime
    - Real-time updates work instantly across all connected POS terminals

- **2025-11-13**: POS Stock Management & Sale Deletion Improvements
  - **Auto-refresh Stock after Sales**: Added `fetchProducts()` call at the end of `processPayment()` to automatically update product stock in UI after each sale completes
  - **Stock Reversion on Sale Deletion**: Implemented complete inventory restoration when deleting sales
    - Fetches all `sale_items` before deletion to know quantities
    - **Reverts general product stock** by adding back sold quantities
    - **Reverts warehouse stock** (`stock_almacenes`) - returns to BODEGA by default, or FRIJOL if BODEGA doesn't exist
    - Creates or updates warehouse stock records as needed
    - Creates `inventory_movements` records documenting the reversion
    - Throws errors loudly if product not found or update fails
    - **Known Limitation**: Not wrapped in database transaction due to Supabase client-side constraints; race conditions possible but unlikely in typical POS usage
  - **Cash Cut Sales Detail**: Implemented detailed sales breakdown in "Detalle del Corte" modal
    - Added `fetchCutSales()` function to query sales for specific cash register session
    - Query filters by user ID and date range (opened_at to closed_at) 
    - Fixed SQL query error by removing non-existent `payment_method` column
    - Corrected user_id parameter to use cut's user_id instead of current user
    - Displays complete table with: Folio, Cliente, Hora, Total, and detailed product list
    - Shows loading state while fetching data
    - Gracefully handles empty state when no sales exist for the cut
    - Includes `sale_items` with product names and quantities for each sale
  - **Pre-Cut Download Fix**: Fixed automatic download of Pre-Corte TXT file
    - Improved download function to prevent browser from opening file in new window
    - Added proper cleanup with setTimeout to ensure click processes correctly
    - Fixed filename format (replaced `:` with `-` for compatibility)
  - **Improvements Pending**: 
    - Implement server-side RPC for atomic stock operations
  
## Recent Changes
- **2025-11-12**: Permission System & Purchase Order Management Fixes
  - **Permission System Implementation**:
    - Created `usePermissions` hook for centralized permission management
    - Extended User type with 11 permission fields (corte normal, cancelaciones, precio libre, venta sin existencia, etc.)
    - Implemented permissions UI in Empleados module with Shield icon
    - Created PermissionsModal component with grouped checkboxes (Caja y Cortes, Ventas, Operaciones)
    - Permissions stored directly in users table as boolean fields
    - Only employees with usuario_asociado show permissions button
    
  - **Purchase Order Critical Fixes**:
    - **Login Redirect Fix**: Eliminated `window.location.reload()` on edit/delete, now uses `fetchOrders()` to maintain session
    - **Inventory Movement Tracking**: Purchase edits now create entries in Kardex and inventory_movements tables
    - **Complete Stock Reversion**: Purchase deletion now iterates through ALL purchase_order_items to revert stock completely
    - **Warehouse Change Feature**: Enabled changing warehouse when editing purchases
      - If warehouse changes: Removes ALL original quantity from old warehouse, adds ALL new quantity to new warehouse
      - If same warehouse: Only adjusts the quantity difference
      - Automatically creates Kardex entries for both "salida" (old warehouse) and "entrada" (new warehouse)
      - Stock validation ensures sufficient quantity in original warehouse before transfer
  
  - **Accounting Module Protection**:
    - Blocked editing/deletion of expenses with category "Compras de Mercancía"
    - Shows informative messages directing users to purchase module for modifications
    - Prevents manual manipulation of automatically generated accounting entries

- **2025-11-07**: Product and Purchase Management Enhancements
  - **Products - Added "tara" field**: Boolean field to indicate if product requires tare weight
    - Added beautiful radio buttons (SÍ/NO) with modern card design in product creation/editing form
    - Green for "NO" (default), Orange for "SÍ" with checkmark animations
    - Default value set to FALSE (NO) for all products
    - Created SQL script `add_tara_column.sql` for database migration
    - Updated Product type, useProducts hook, ProductForm, usePOS hook, and POSProduct type
  
  - **POS - Smart Tara Modal**: Modal only shows for products that require tara
    - If `tara = false`: Product added directly to cart (faster workflow)
    - If `tara = true`: Shows tara modal for weight/measurement input
    - Fixed usePOS.ts to fetch `tara` field from database
  
  - **Purchase Management Fixes**:
    - **Fixed Price Display**: Corrected price field names from `price_1` to `price1` in purchase edit form
      - Fixed both display in listing and edit form loading
    - **Inventory Reversion on Delete**: When deleting a purchase, now correctly reverts inventory
      - Removes stock from products table
      - Removes stock from stock_almacenes table for specific warehouse
      - Deletes stock_almacenes record if quantity reaches 0
      - Updates confirmation message to inform user about inventory reversion
    - **Simplified Purchase Editing**:
      - Warehouse field now disabled during editing (cannot change destination warehouse)
      - Only allows changes to quantity, cost, and prices in the same warehouse
      - Removed complex warehouse transfer logic from handleUpdate function
      - Shows clear message: "⚠️ No se puede cambiar el almacén al editar"
      - Simplified stock adjustment logic - only updates in original warehouse
    - **Delete Fix**: Changed from `window.location.reload()` to `fetchOrders()` method
      - No page reload, maintains user session and navigation state

  - **Empleados Module Enhancement**:
    - Added "puesto" field with specific job titles (AUXILIAR ADMINISTRATIVO, AUXILIAR PRODUCCION, DIRECTOR, GERENTE, JEFE DE DEPARTAMENTO, OPERADOR, SUPERVISOR)
    - Converted "usuario_asociado" to autocomplete loading from users table
    - Created useUsers hook for fetching users from Supabase
    - Updated empleados form with select dropdown for job positions
    - Added datalist autocomplete for user association
    - Removed "activo" field (not present in database schema)
    - Updated SQL scripts for puesto column and sample data

- **2025-11-05**: Configured for Replit environment
  - Updated Vite config for port 5000 and proxy compatibility
  - Configured HMR (Hot Module Replacement) for WSS/HTTPS proxy support
  - Installed all dependencies
  - Fixed missing import (removed ReporteCompras reference)
  - Created comprehensive .gitignore
  - Set up development workflow
  - Connected Supabase database with secure environment variables
  - Configured deployment settings for autoscale deployment

## Notes
- The app uses localStorage for session persistence and system type (POS vs ERP)
- Includes TV display mode via `/header-only` route
- Supports multiple simultaneous POS orders with tab management
- Database migrations are managed through Supabase CLI
