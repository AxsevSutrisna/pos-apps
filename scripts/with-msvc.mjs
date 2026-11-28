// Menjalankan sebuah perintah DI DALAM environment MSVC (vcvars64) dari Visual
// Studio yang toolset C++-nya LENGKAP. Perlu karena di mesin ini ada >1 instalasi
// Visual Studio; Rust otomatis memilih yang terbaru, yang kebetulan tidak lengkap
// (tidak punya msvcrt.lib) → gagal link. Helper ini memaksa pakai instalasi yang
// benar lewat vswhere (-requires VC.Tools.x86.x64).
//
// Dipakai oleh script npm: "tauri:dev" / "tauri:build".

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("Pemakaian: node scripts/with-msvc.mjs <perintah...>");
  process.exit(1);
}

function findVcvars() {
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const vswhere = `${pf86}\\Microsoft Visual Studio\\Installer\\vswhere.exe`;
  if (existsSync(vswhere)) {
    try {
      const out = execFileSync(
        vswhere,
        [
          "-products",
          "*",
          "-requires",
          "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
          "-latest",
          "-property",
          "installationPath",
        ],
        { encoding: "utf8" },
      )
        .trim()
        .split(/\r?\n/)[0];
      if (out) {
        const vc = `${out}\\VC\\Auxiliary\\Build\\vcvars64.bat`;
        if (existsSync(vc)) return vc;
      }
    } catch {
      /* lanjut ke tebakan */
    }
  }
  const guesses = [
    "C:\\Program Files (x86)\\Microsoft Visual Studio\\2022\\BuildTools\\VC\\Auxiliary\\Build\\vcvars64.bat",
    "C:\\Program Files\\Microsoft Visual Studio\\2022\\Community\\VC\\Auxiliary\\Build\\vcvars64.bat",
    "C:\\Program Files\\Microsoft Visual Studio\\2022\\Professional\\VC\\Auxiliary\\Build\\vcvars64.bat",
  ];
  return guesses.find(existsSync) || null;
}

const vcvars = findVcvars();
if (!vcvars) {
  console.error(
    "vcvars64.bat tidak ditemukan. Pastikan Visual Studio Build Tools 2022 + workload 'Desktop development with C++' terpasang.",
  );
  process.exit(1);
}

console.log(`[with-msvc] memakai: ${vcvars}`);

// Tulis file batch sementara (menghindari masalah escaping tanda kutip saat
// meneruskan perintah ber-spasi/tanda-kutip ke cmd.exe).
const dir = mkdtempSync(join(tmpdir(), "with-msvc-"));
const bat = join(dir, "run.bat");
writeFileSync(
  bat,
  ["@echo off", `call "${vcvars}" >nul`, `call ${args.join(" ")}`, "exit /b %errorlevel%", ""].join(
    "\r\n",
  ),
  "utf8",
);

const res = spawnSync("cmd.exe", ["/d", "/s", "/c", bat], { stdio: "inherit" });
process.exit(res.status ?? 1);
