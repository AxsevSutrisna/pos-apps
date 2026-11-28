/** @type {import('next').NextConfig} */
const nextConfig = {
  // node-thermal-printer dipakai hanya di server (Server Action). Jangan di-bundle ke klien.
  serverExternalPackages: ["node-thermal-printer"],
};

export default nextConfig;
