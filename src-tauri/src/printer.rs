use std::io::Write;
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

/// Kirim byte ESC/POS mentah (sudah disusun di frontend) ke printer thermal
/// jaringan lewat TCP. Frontend yang membangun perintah struk + potong kertas
/// + buka laci; command ini hanya "pipa" soket. Lempar Err agar UI bisa tampilkan
/// pesan ke kasir (cetak boleh diulang).
#[tauri::command]
pub fn print_receipt(host: String, port: u16, data: Vec<u8>) -> Result<(), String> {
    let addr = format!("{host}:{port}");
    let socket = addr
        .to_socket_addrs()
        .map_err(|e| format!("Alamat printer tidak valid ({addr}): {e}"))?
        .next()
        .ok_or_else(|| format!("Alamat printer tidak dapat di-resolve: {addr}"))?;

    let mut stream = TcpStream::connect_timeout(&socket, Duration::from_secs(4))
        .map_err(|e| format!("Tidak bisa terhubung ke printer {addr}: {e}"))?;
    stream.set_write_timeout(Some(Duration::from_secs(4))).ok();

    stream
        .write_all(&data)
        .map_err(|e| format!("Gagal mengirim data ke printer: {e}"))?;
    stream.flush().ok();
    Ok(())
}
