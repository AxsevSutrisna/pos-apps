import { describe, it, expect } from "vitest";
import { userCan, DEFAULT_ROLES, PERMISSIONS } from "./rbac";

describe("rbac / userCan", () => {
  it("menolak user null", () => {
    expect(userCan(null, "pos.use")).toBe(false);
  });

  it("superadmin bypass semua permission", () => {
    expect(userCan({ isSuperadmin: true, permissions: [] }, "roles.manage")).toBe(true);
  });

  it("mengikuti daftar permission efektif", () => {
    const kasir = { isSuperadmin: false, permissions: ["pos.use"] };
    expect(userCan(kasir, "pos.use")).toBe(true);
    expect(userCan(kasir, "produk.view")).toBe(false);
  });
});

describe("rbac / katalog & peran bawaan", () => {
  it("katalog permission punya key unik", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("semua permission peran merujuk katalog", () => {
    const known = new Set(PERMISSIONS.map((p) => p.key));
    for (const role of DEFAULT_ROLES) {
      for (const key of role.permissions) expect(known.has(key)).toBe(true);
    }
  });

  it("hanya Superadmin yang bypass", () => {
    const supers = DEFAULT_ROLES.filter((r) => r.isSuperadmin);
    expect(supers).toHaveLength(1);
    expect(supers[0].name).toBe("Superadmin");
  });
});
