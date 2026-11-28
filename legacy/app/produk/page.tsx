import { listProductsWithStock } from "@/app/actions/products";
import { ProdukClient } from "./ProdukClient";

// Selalu ambil data terbaru (stok berubah tiap transaksi).
export const dynamic = "force-dynamic";

export default async function ProdukPage() {
  const products = await listProductsWithStock();
  return <ProdukClient initialProducts={products} />;
}
