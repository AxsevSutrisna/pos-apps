use std::fs;

/// Tulis teks ke file pada `path` (biasanya hasil dialog simpan). Dipakai untuk
/// ekspor CSV. Menulis langsung via std::fs agar bebas dari scope plugin-fs.
#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| e.to_string())
}
