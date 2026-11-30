import { useEffect, useMemo, useState } from "react";

/**
 * Pagination sisi-klien yang dapat dipakai ulang di tiap datatable.
 * Memotong `rows` sesuai halaman & ukuran halaman aktif.
 *
 * - `resetKey`: gabungan nilai filter/pencarian (mis. `` `${query}|${status}` ``).
 *   Saat berubah, halaman otomatis kembali ke 1 (begitu pula saat ukuran halaman
 *   diganti), supaya tak "nyangkut" di halaman yang sudah tidak ada.
 * - `initialSize`: ukuran halaman awal (default 10).
 */
export function useClientPagination<T>(rows: T[], resetKey: string, initialSize = 10) {
  const [pageSize, setPageSize] = useState(initialSize);
  const [page, setPage] = useState(1);

  useEffect(() => setPage(1), [resetKey, pageSize]);

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = useMemo(
    () => rows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [rows, safePage, pageSize],
  );

  return {
    page: safePage,
    setPage,
    pageCount,
    pageSize,
    setPageSize,
    pageRows,
    total: rows.length,
  };
}
