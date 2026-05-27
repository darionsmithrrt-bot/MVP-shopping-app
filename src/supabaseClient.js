import { createClient } from "@supabase/supabase-js";

export const supabaseUrl = "https://gdgsjyawleacpazvkcvo.supabase.co";
export const supabaseAnonKey = "sb_publishable_8UYslR_nlTURF1DLH4LqqA_WmZYHroE";
export const supabaseFunctionAnonJwt =
	import.meta.env.VITE_SUPABASE_LEGACY_ANON_JWT || supabaseAnonKey;

console.log("SUPABASE URL IN FRONTEND:", supabaseUrl);
console.log("SUPABASE ANON KEY PRESENT:", !!supabaseAnonKey);
const supabaseUrlHost = new URL(supabaseUrl).host;
const projectRef = supabaseUrlHost.split(".")[0];
console.info("SUPABASE PROJECT CHECK:", {
	supabaseUrlHost,
	projectRef,
});
if (projectRef !== "gdgsjyawleacpazvkcvo") {
	console.warn("SUPABASE PROJECT MISMATCH", {
		supabaseUrlHost,
		projectRef,
	});
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);