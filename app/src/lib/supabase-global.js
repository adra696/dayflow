// Deve essere importato PRIMA di qualsiasi modulo di ../js/ che usa il global `supabase` (state.js lo legge al primo import).
// La vecchia app lo prende dal CDN (<script src=".../supabase-js@2">); qui viene dal pacchetto npm.
import * as supabaseJs from '@supabase/supabase-js';

if (!globalThis.supabase) globalThis.supabase = supabaseJs;
