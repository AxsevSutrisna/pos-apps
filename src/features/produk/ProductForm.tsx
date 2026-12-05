import { useEffect, useMemo, useState } from "react";
import { getRepo, type NewVariantSpec } from "@/data/repo";
import type { Category } from "@/domain/types";
import { formatRupiah } from "@/domain/format";
import { Field, Input, ArrowLeftIcon, XIcon } from "@/components";

const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

type Attribute = { id: string; name: string; values: string[] };

type VariantDraft = {
  key: string;
  name: string;
  sku: string;
  barcode: string;
  costPrice: string;
  sellPrice: string;
  taxPct: string;
  openingStock: string;
  minStock: string;
};

/** Hasil kali kartesius nilai-nilai atribut → daftar kombinasi. */
function cartesian(attrs: Attribute[]): string[][] {
  const valid = attrs.filter((a) => a.values.length > 0);
  if (valid.length === 0) return [];
  return valid.reduce<string[][]>(
    (acc, a) => acc.flatMap((combo) => a.values.map((v) => [...combo, v])),
    [[]],
  );
}

/**
 * Form produk DETAIL satu halaman (mode buat). Bagian:
 * Dasar → Harga & stok (dipakai sbg default) → Varian (tunggal / multi dgn
 * generator atribut). Simpan = createProductWithVariants (1 produk, N varian).
 */
export function ProductForm({
  categories,
  onCancel,
  onSaved,
}: {
  categories: Category[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  // Dasar
  const [name, setName] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);
  const [unit, setUnit] = useState("pcs");

  // Harga & stok default (dipakai utk produk tunggal / nilai awal varian)
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [sellPrice, setSellPrice] = useState("");
  const [taxPct, setTaxPct] = useState("");
  const [taxTouched, setTaxTouched] = useState(false);
  const [openingStock, setOpeningStock] = useState("");
  const [minStock, setMinStock] = useState("5");

  useEffect(() => {
    let alive = true;
    getRepo()
      .then((r) => r.getTaxPrefs())
      .then((tp) => {
        if (alive && !taxTouched && tp.enabled && tp.defaultRatePct > 0) {
          setTaxPct(String(tp.defaultRatePct));
        }
      })
      .catch(() => {
        /* abaikan */
      });
    return () => {
      alive = false;
    };
  }, [taxTouched]);

  // Varian
  const [hasVariants, setHasVariants] = useState(false);
  const [attributes, setAttributes] = useState<Attribute[]>([]);
  const [variants, setVariants] = useState<VariantDraft[]>([]);

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const comboCount = useMemo(
    () => cartesian(attributes).length,
    [attributes],
  );

  function addAttribute() {
    setAttributes((prev) => [...prev, { id: uid(), name: "", values: [] }]);
  }
  function removeAttribute(id: string) {
    setAttributes((prev) => prev.filter((a) => a.id !== id));
  }
  function setAttrName(id: string, name: string) {
    setAttributes((prev) => prev.map((a) => (a.id === id ? { ...a, name } : a)));
  }
  function addValue(id: string, value: string) {
    const v = value.trim();
    if (!v) return;
    setAttributes((prev) =>
      prev.map((a) =>
        a.id === id && !a.values.some((x) => x.toLowerCase() === v.toLowerCase())
          ? { ...a, values: [...a.values, v] }
          : a,
      ),
    );
  }
  function removeValue(id: string, value: string) {
    setAttributes((prev) =>
      prev.map((a) => (a.id === id ? { ...a, values: a.values.filter((x) => x !== value) } : a)),
    );
  }

  function generate() {
    const combos = cartesian(attributes);
    if (combos.length === 0) {
      setError("Tambahkan atribut & minimal satu nilai sebelum generate.");
      return;
    }
    setError(null);
    setVariants(
      combos.map((combo) => ({
        key: uid(),
        name: combo.join(" / "),
        sku: "",
        barcode: "",
        costPrice,
        sellPrice,
        taxPct,
        openingStock: "0",
        minStock: minStock || "5",
      })),
    );
  }

  function patchVariant(key: string, upd: Partial<VariantDraft>) {
    setVariants((prev) => prev.map((v) => (v.key === key ? { ...v, ...upd } : v)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const nm = name.trim();
    if (!nm) {
      setError("Nama produk wajib diisi");
      return;
    }

    let specs: NewVariantSpec[];
    if (hasVariants) {
      if (variants.length === 0) {
        setError("Belum ada varian. Susun atribut lalu klik “Generate varian”.");
        return;
      }
      specs = variants.map((v) => ({
        name: v.name.trim() || "Varian",
        sku: v.sku.trim() || undefined,
        barcode: v.barcode.trim() || undefined,
        costPrice: Number(v.costPrice) || 0,
        sellPrice: Number(v.sellPrice) || 0,
        taxRate: Math.min(1, Math.max(0, (Number(v.taxPct) || 0) / 100)),
        openingStock: Number(v.openingStock) || 0,
        minStock: v.minStock.trim() === "" ? undefined : Number(v.minStock) || 0,
      }));
    } else {
      specs = [
        {
          name: "Default",
          sku: sku.trim() || undefined,
          barcode: barcode.trim() || undefined,
          costPrice: Number(costPrice) || 0,
          sellPrice: Number(sellPrice) || 0,
          taxRate: Math.min(1, Math.max(0, (Number(taxPct) || 0) / 100)),
          openingStock: Number(openingStock) || 0,
          minStock: minStock.trim() === "" ? undefined : Number(minStock) || 0,
        },
      ];
    }

    setPending(true);
    try {
      const repo = await getRepo();
      await repo.createProductWithVariants({
        name: nm,
        categoryName: categoryName.trim() || undefined,
        unit,
        variants: specs,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan produk");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-panel px-6 py-4">
        <button
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-subtle hover:text-ink"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          Kembali
        </button>
        <div>
          <h1 className="text-xl font-bold">Tambah Produk</h1>
          <p className="text-sm text-ink-muted">Isi detail produk, bisa tunggal atau multi-varian</p>
        </div>
      </header>

      <form onSubmit={submit} className="mx-auto max-w-4xl space-y-6 px-6 py-5">
        {/* Dasar */}
        <Section title="Informasi dasar">
          <Field label="Nama produk *">
            <Input value={name} onChange={setName} autoFocus required placeholder="mis. Kaos Polos" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Kategori">
              {addingCategory ? (
                <div className="flex gap-2">
                  <Input value={categoryName} onChange={setCategoryName} placeholder="Kategori baru" autoFocus />
                  <button
                    type="button"
                    onClick={() => setAddingCategory(false)}
                    className="shrink-0 rounded-lg border border-line px-3 text-sm"
                  >
                    OK
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <select
                    value={categoryName}
                    onChange={(e) => setCategoryName(e.target.value)}
                    className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card"
                  >
                    <option value="">Tanpa kategori</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                    {categoryName && !categories.some((c) => c.name === categoryName) && (
                      <option value={categoryName}>{categoryName}</option>
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryName("");
                      setAddingCategory(true);
                    }}
                    className="shrink-0 rounded-lg border border-line px-3 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
                  >
                    + Baru
                  </button>
                </div>
              )}
            </Field>
            <Field label="Satuan dasar">
              <Input value={unit} onChange={setUnit} placeholder="pcs" />
            </Field>
          </div>
        </Section>

        {/* Harga & stok */}
        <Section
          title={hasVariants ? "Harga & stok (nilai awal varian)" : "Identitas, harga & stok"}
        >
          {!hasVariants && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="SKU">
                <Input value={sku} onChange={setSku} />
              </Field>
              <Field label="Barcode">
                <Input value={barcode} onChange={setBarcode} inputMode="numeric" />
              </Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Harga beli">
              <Input value={costPrice} onChange={setCostPrice} inputMode="numeric" />
            </Field>
            <Field label="Harga jual *">
              <Input value={sellPrice} onChange={setSellPrice} inputMode="numeric" required={!hasVariants} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {!hasVariants && (
              <Field label="Stok awal">
                <Input value={openingStock} onChange={setOpeningStock} inputMode="numeric" />
              </Field>
            )}
            <Field label="Stok minimum (peringatan)">
              <Input value={minStock} onChange={setMinStock} inputMode="numeric" />
            </Field>
            <Field label="Pajak (%)">
              <Input
                value={taxPct}
                onChange={(v) => {
                  setTaxTouched(true);
                  setTaxPct(v.replace(/[^\d.]/g, ""));
                }}
                inputMode="decimal"
                placeholder="0"
              />
            </Field>
          </div>
        </Section>

        {/* Varian */}
        <Section title="Varian">
          <label className="flex cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={hasVariants}
              onChange={(e) => setHasVariants(e.target.checked)}
              className="peer sr-only"
            />
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500/40 peer-focus-visible:ring-offset-2 ${
                hasVariants ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-card"
              }`}
            >
              {hasVariants && <Check />}
            </span>
            Produk punya beberapa varian (mis. ukuran, warna)
          </label>

          {hasVariants && (
            <div className="space-y-4">
              {/* Builder atribut */}
              <div className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
                <p className="text-sm font-medium">Atribut</p>
                {attributes.length === 0 && (
                  <p className="text-xs text-ink-faint">
                    Belum ada atribut. Tambah mis. “Ukuran” lalu isi nilai S, M, L.
                  </p>
                )}
                {attributes.map((a) => (
                  <AttributeEditor
                    key={a.id}
                    attr={a}
                    onName={(n) => setAttrName(a.id, n)}
                    onAddValue={(v) => addValue(a.id, v)}
                    onRemoveValue={(v) => removeValue(a.id, v)}
                    onRemove={() => removeAttribute(a.id)}
                  />
                ))}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={addAttribute}
                    className="rounded-lg border border-line bg-card px-3 py-1.5 text-sm font-medium transition hover:border-brand-500 hover:text-brand-600"
                  >
                    + Atribut
                  </button>
                  <button
                    type="button"
                    onClick={generate}
                    disabled={comboCount === 0}
                    className="rounded-lg bg-brand-600 px-4 py-1.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
                  >
                    Generate varian{comboCount > 0 ? ` (${comboCount})` : ""}
                  </button>
                  {variants.length > 0 && (
                    <span className="text-xs text-ink-faint">{variants.length} varian tersusun</span>
                  )}
                </div>
              </div>

              {/* Matriks varian */}
              {variants.length > 0 && (
                <div className="max-h-[50vh] overflow-auto rounded-xl border border-line bg-card">
                  <table className="w-full min-w-[720px] text-sm">
                    <thead className="sticky top-0 z-10 bg-card">
                      <tr className="border-b border-line text-left text-xs text-ink-muted">
                        <th className="px-3 py-2.5 font-semibold">Varian</th>
                        <th className="px-3 py-2.5 font-semibold">SKU</th>
                        <th className="px-3 py-2.5 font-semibold">Barcode</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Beli</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Jual</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Pajak %</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Stok</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Min</th>
                        <th className="px-3 py-2.5"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {variants.map((v) => (
                        <tr key={v.key}>
                          <td className="px-3 py-1.5">
                            <input
                              value={v.name}
                              onChange={(e) => patchVariant(v.key, { name: e.target.value })}
                              className="w-36 rounded-lg border border-line bg-subtle px-2 py-1.5 text-sm outline-none focus:border-brand-500 focus:bg-card"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <MiniInput value={v.sku} onChange={(x) => patchVariant(v.key, { sku: x })} w="w-28" />
                          </td>
                          <td className="px-3 py-1.5">
                            <MiniInput value={v.barcode} onChange={(x) => patchVariant(v.key, { barcode: x })} w="w-32" />
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <MiniInput value={v.costPrice} onChange={(x) => patchVariant(v.key, { costPrice: x })} w="w-24" right />
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <MiniInput value={v.sellPrice} onChange={(x) => patchVariant(v.key, { sellPrice: x })} w="w-24" right />
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <MiniInput value={v.taxPct} onChange={(x) => patchVariant(v.key, { taxPct: x.replace(/[^\d.]/g, "") })} w="w-16" right />
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <MiniInput value={v.openingStock} onChange={(x) => patchVariant(v.key, { openingStock: x })} w="w-16" right />
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <MiniInput value={v.minStock} onChange={(x) => patchVariant(v.key, { minStock: x })} w="w-16" right />
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => setVariants((prev) => prev.filter((x) => x.key !== v.key))}
                              aria-label={`Hapus ${v.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                            >
                              <XIcon className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </Section>

        {/* Aksi */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">
            {hasVariants
              ? `${variants.length} varian akan dibuat`
              : sellPrice
                ? `Produk tunggal · harga ${formatRupiah(Number(sellPrice) || 0)}`
                : "Produk tunggal"}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-line px-5 py-2.5 text-sm font-medium transition hover:bg-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={pending}
              className="rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700 disabled:opacity-50"
            >
              {pending ? "Menyimpan…" : "Simpan Produk"}
            </button>
          </div>
        </div>

        {error && (
          <p className="rounded-lg bg-red-50 px-4 py-2 text-sm font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-card p-5 shadow-card">
      <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-muted">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function AttributeEditor({
  attr,
  onName,
  onAddValue,
  onRemoveValue,
  onRemove,
}: {
  attr: Attribute;
  onName: (n: string) => void;
  onAddValue: (v: string) => void;
  onRemoveValue: (v: string) => void;
  onRemove: () => void;
}) {
  const [val, setVal] = useState("");
  const commit = () => {
    onAddValue(val);
    setVal("");
  };
  return (
    <div className="rounded-lg border border-line bg-card p-3">
      <div className="flex items-center gap-2">
        <input
          value={attr.name}
          onChange={(e) => onName(e.target.value)}
          placeholder="Nama atribut (mis. Ukuran)"
          className="min-w-0 flex-1 rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-sm font-medium outline-none focus:border-brand-500 focus:bg-card"
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label="Hapus atribut"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
        >
          <XIcon className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {attr.values.map((v) => (
          <span
            key={v}
            className="inline-flex items-center gap-1 rounded-full bg-subtle px-2.5 py-1 text-xs font-medium text-ink"
          >
            {v}
            <button
              type="button"
              onClick={() => onRemoveValue(v)}
              aria-label={`Hapus ${v}`}
              className="text-ink-faint transition hover:text-red-600"
            >
              <XIcon className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
          placeholder="+ nilai, Enter"
          className="w-28 rounded-lg border border-line bg-subtle px-2 py-1 text-xs outline-none focus:border-brand-500 focus:bg-card"
        />
      </div>
    </div>
  );
}

function MiniInput({
  value,
  onChange,
  w,
  right,
}: {
  value: string;
  onChange: (v: string) => void;
  w: string;
  right?: boolean;
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      inputMode={right ? "numeric" : undefined}
      className={`${w} rounded-lg border border-line bg-subtle px-2 py-1.5 text-sm tabular-nums outline-none focus:border-brand-500 focus:bg-card ${
        right ? "text-right" : ""
      }`}
    />
  );
}

function Check() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
