import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Add the Supabase URL and anon key to mobile/.env before starting the app.');
}

// AsyncStorage keeps the sign-in session between app launches.
// Email confirmation is applied in authCallback.ts. detectSessionInUrl stays off so a
// Kroger return's ?code= is not exchanged as a Supabase session. Implicit flow puts the
// confirmation tokens in the URL hash, so the link still works when mail opens another browser.
export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'implicit',
  },
});
