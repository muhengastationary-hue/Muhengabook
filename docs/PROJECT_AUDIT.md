# MuhengaBook Project Audit

Date: 2026-05-14

## Executive Summary

MuhengaBook currently builds successfully as a Vite + React + TypeScript web application with offline-first local storage powered by Dexie and cloud sync powered by Firebase. The application already covers important small-business workflows, but the business logic is still partially component-driven and some accounting/reporting behavior is estimated rather than fully journal-accurate.

This codebase is suitable for continued hardening into a production-ready business management app. It is not yet a native Android APK project. If Android packaging is required, the recommended next step is to wrap the app with Capacitor or migrate into a dedicated Android shell.

## Current Strengths

- Offline-first local database with Dexie
- Firebase authentication and cloud sync/restore
- Multi-business support
- Sales, purchases, expenses, contacts, reports, settings, and dashboard modules
- Dark mode and language foundation
- PIN and biometric unlock support
- PDF receipt generation and Excel report export
- TypeScript build and production build both passing

## Issues Found

### Architecture

- Business logic is still distributed across UI components
- Repository/service pattern is incomplete
- Some data transformations are duplicated between screens

### Accounting Accuracy

- Gross profit is estimated using current product buying price, not historical cost per sold unit
- No double-entry ledger or journal structure exists yet
- Customer and supplier balances are calculated from operational records, not reconciled accounting entries

### Inventory

- No stock movement ledger table yet
- No dedicated stock adjustment, damage, loss, or return transaction types
- No product variants, batch tracking, warehouse support, or expiry management

### Sales / POS

- No persistent held-cart workflow yet
- No barcode scanning integration yet
- No Bluetooth printer integration yet
- No sale return/refund posting flow yet

### Purchases

- Purchases exist, but purchase orders, due dates, returns, and supplier payment schedule flows are incomplete

### Reports

- Reports were previously fragmented; this is now being centralized
- PDF report export is not complete yet
- No custom date-range report UI yet

### Performance

- Main production bundle was oversized before chunk splitting
- Heavy libraries such as PDF and spreadsheet exports should stay isolated from the core app shell

### Security / Reliability

- Firebase web config is correctly public, but security depends on Firestore rules
- No explicit audit trail table yet
- No role-based access control yet

## Fixes Completed In This Audit Pass

- Added centralized accounting/reporting utility service in `src/lib/accounting.ts`
- Rebuilt `Reports` screen to use shared business metrics instead of scattered calculations
- Added richer date presets for business reporting
- Extended sync/restore coverage for `paymentIns` and newer product metadata
- Removed sync import patterns that weakened chunking
- Added manual Vite chunk configuration for large dependencies
- Verified `npm run lint` and `npm run build` success

## Recommended Next Implementation Phases

### Phase A: Accounting Foundation

- Add historical unit cost to sale lines
- Add stock movement ledger
- Add customer and supplier statement views
- Add daily closing report with opening/closing cash logic

### Phase B: Operational Completeness

- Purchase orders
- Sale returns
- Purchase returns
- Stock adjustments
- Damaged/lost inventory

### Phase C: Scale and Control

- User roles: Admin, Cashier, Accountant
- Audit trail table
- Permission gates per module
- Custom report ranges and scheduled backups

### Phase D: Android Delivery

- Add Capacitor
- Configure icons, splash, permissions, storage, and printing integrations
- Produce signed release APK/AAB

## Immediate Risks To Keep In Mind

- Profit figures are still managerial estimates until historical cost is captured per sale
- Cloud restore depends on the same Firebase project and valid security rules
- Multi-device conflict resolution is basic last-write-wins behavior

## Verification Status

- TypeScript check: passing
- Vite production build: passing
- Cloud sync module: active
- Reports module: rebuilt on shared metrics service
