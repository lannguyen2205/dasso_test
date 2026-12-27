import { createClient } from "@supabase/supabase-js";
import { appConfig } from "./app.config";

export const supabase = createClient(appConfig.supabase.url, appConfig.supabase.publishableKey);
