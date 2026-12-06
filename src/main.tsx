import React from "react";
import ReactDOM from "react-dom/client";
import { createHashRouter, RouterProvider } from "react-router-dom";
import "@fontsource-variable/inter";
import "./index.css";
import { AuthProvider } from "@/app/auth";
import { Protected } from "@/app/Protected";
import { AppLayout } from "@/app/AppLayout";
import { LoginPage } from "@/features/auth/LoginPage";
import { Dashboard } from "@/features/home/Dashboard";
import { KasirPage } from "@/features/pos/KasirPage";
import { RiwayatPage } from "@/features/riwayat/RiwayatPage";
import { ShiftPage } from "@/features/shift/ShiftPage";
import { PelangganPage } from "@/features/pelanggan/PelangganPage";
import { HutangPage } from "@/features/hutang/HutangPage";
import { KonsinyasiPage } from "@/features/konsinyasi/KonsinyasiPage";
import { PromoPage } from "@/features/promo/PromoPage";
import { PengeluaranPage } from "@/features/pengeluaran/PengeluaranPage";
import { ProdukPage } from "@/features/produk/ProdukPage";
import { StokPage } from "@/features/stok/StokPage";
import { ReorderPage } from "@/features/reorder/ReorderPage";
import { DeadStockPage } from "@/features/deadstock/DeadStockPage";
import { OpnamePage } from "@/features/opname/OpnamePage";
import { SusutPage } from "@/features/susut/SusutPage";
import { KadaluwarsaPage } from "@/features/kadaluwarsa/KadaluwarsaPage";
import { TransferPage } from "@/features/transfer/TransferPage";
import { PembelianPage } from "@/features/pembelian/PembelianPage";
import { PengaturanPage } from "@/features/pengaturan/PengaturanPage";
import { StrukPage } from "@/features/struk/StrukPage";
import { LaporanPage } from "@/features/laporan/LaporanPage";
import { PenggunaPage } from "@/features/pengguna/PenggunaPage";
import { PeranPage } from "@/features/peran/PeranPage";
import { AuditPage } from "@/features/audit/AuditPage";

// HashRouter: aman di dalam shell Tauri (URL protokol kustom tanpa server).
// Setiap rute dibatasi oleh permission (lihat domain/rbac.ts).
const router = createHashRouter([
  { path: "/login", element: <LoginPage /> },
  {
    // Shell dengan sidebar — butuh sesi login; tiap anak dijaga permission-nya.
    element: (
      <Protected>
        <AppLayout />
      </Protected>
    ),
    children: [
      { path: "/", element: <Dashboard /> },
      {
        path: "/kasir",
        element: (
          <Protected permission="pos.use">
            <KasirPage />
          </Protected>
        ),
      },
      {
        path: "/riwayat",
        element: (
          <Protected permission="pos.use">
            <RiwayatPage />
          </Protected>
        ),
      },
      {
        path: "/shift",
        element: (
          <Protected permission="pos.use">
            <ShiftPage />
          </Protected>
        ),
      },
      {
        path: "/produk",
        element: (
          <Protected permission="produk.view">
            <ProdukPage />
          </Protected>
        ),
      },
      {
        path: "/stok",
        element: (
          <Protected permission="produk.view">
            <StokPage />
          </Protected>
        ),
      },
      {
        path: "/reorder",
        element: (
          <Protected permission="produk.view">
            <ReorderPage />
          </Protected>
        ),
      },
      {
        path: "/stok-mati",
        element: (
          <Protected permission="produk.view">
            <DeadStockPage />
          </Protected>
        ),
      },
      {
        path: "/opname",
        element: (
          <Protected permission="produk.manage">
            <OpnamePage />
          </Protected>
        ),
      },
      {
        path: "/transfer",
        element: (
          <Protected permission="produk.manage">
            <TransferPage />
          </Protected>
        ),
      },
      {
        path: "/susut",
        element: (
          <Protected permission="produk.manage">
            <SusutPage />
          </Protected>
        ),
      },
      {
        path: "/kadaluwarsa",
        element: (
          <Protected permission="produk.view">
            <KadaluwarsaPage />
          </Protected>
        ),
      },
      {
        path: "/pembelian",
        element: (
          <Protected permission="pembelian.manage">
            <PembelianPage />
          </Protected>
        ),
      },
      {
        path: "/laporan",
        element: (
          <Protected permission="laporan.view">
            <LaporanPage />
          </Protected>
        ),
      },
      {
        path: "/pelanggan",
        element: (
          <Protected permission="pos.use">
            <PelangganPage />
          </Protected>
        ),
      },
      {
        path: "/hutang",
        element: (
          <Protected permission="pembelian.manage">
            <HutangPage />
          </Protected>
        ),
      },
      {
        path: "/konsinyasi",
        element: (
          <Protected permission="pembelian.manage">
            <KonsinyasiPage />
          </Protected>
        ),
      },
      {
        path: "/promo",
        element: (
          <Protected permission="pengaturan.manage">
            <PromoPage />
          </Protected>
        ),
      },
      {
        path: "/pengeluaran",
        element: (
          <Protected permission="laporan.view">
            <PengeluaranPage />
          </Protected>
        ),
      },
      {
        path: "/pengaturan",
        element: (
          <Protected permission="pengaturan.manage">
            <PengaturanPage />
          </Protected>
        ),
      },
      {
        path: "/struk",
        element: (
          <Protected permission="pengaturan.manage">
            <StrukPage />
          </Protected>
        ),
      },
      {
        path: "/pengguna",
        element: (
          <Protected permission="users.manage">
            <PenggunaPage />
          </Protected>
        ),
      },
      {
        path: "/peran",
        element: (
          <Protected permission="roles.manage">
            <PeranPage />
          </Protected>
        ),
      },
      {
        path: "/audit",
        element: (
          <Protected permission="users.manage">
            <AuditPage />
          </Protected>
        ),
      },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </React.StrictMode>,
);
