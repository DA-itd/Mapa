export default function handler(
  _req: unknown,
  res: {
    status: (code: number) => {json: (data: unknown) => void};
    json: (data: unknown) => void;
  }
) {
  const url =
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    '';
  const anonKey =
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    '';
  res.status(200).json({url, anonKey});
}
