// Edge Function "banco": pedidos da pessoa (conectar, sincronizar, saldos, cartões, reconectar, revogar, desconectar).
// Exige sessão do Supabase (o dono vem da sessão). Publicar: supabase functions deploy banco
// PRODUÇÃO: não importa as ferramentas do Sandbox (B6.2). O pacote de teste é supabase/functions/banco-teste.
import { servirBanco } from "../_bank/servir_banco.ts";

servirBanco();
