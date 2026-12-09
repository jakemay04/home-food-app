import { useEffect, useState } from 'react';
import {
  CODE_LINK_MESSAGE,
  INVALID_LINK_MESSAGE,
  confirmedSessionMessage,
  confirmedWithoutSessionMessage,
  readAuthCallback,
  urlWithoutAuthCallback,
  type AuthNotice,
} from './authRedirect';
import { supabase } from './lib/supabase';

let consumePromise: Promise<AuthNotice> | null = null;

/** Apply an email-confirmation redirect once, then remove it from the address bar. */
export function consumeAuthCallback(): Promise<AuthNotice> {
  if (!consumePromise) consumePromise = consumeOnce();
  return consumePromise;
}

export function useAuthReturn(): { pending: boolean; notice: AuthNotice } {
  const [state, setState] = useState(() => ({
    pending: typeof window !== 'undefined' && readAuthCallback(window.location.href).kind !== 'none',
    notice: null as AuthNotice,
  }));

  useEffect(() => {
    let cancelled = false;
    consumeAuthCallback().then((notice) => {
      if (cancelled) return;
      setState({ pending: false, notice });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}

async function consumeOnce(): Promise<AuthNotice> {
  if (typeof window === 'undefined') return null;
  const href = window.location.href;
  const callback = readAuthCallback(href);
  if (callback.kind === 'none') return null;

  let notice: AuthNotice;
  try {
    notice = await applyCallback(callback);
  } catch {
    // Leave the link in the address bar so a reload can try again.
    return { ok: false, text: callback.kind === 'code' ? CODE_LINK_MESSAGE : INVALID_LINK_MESSAGE };
  }
  clearAuthCallback();
  return notice;
}

async function applyCallback(callback: Exclude<ReturnType<typeof readAuthCallback>, { kind: 'none' }>): Promise<AuthNotice> {
  if (callback.kind === 'error') return { ok: false, text: callback.message };
  if (callback.kind === 'session') {
    const { data, error } = await supabase.auth.setSession({
      access_token: callback.accessToken,
      refresh_token: callback.refreshToken,
    });
    if (error) return { ok: false, text: INVALID_LINK_MESSAGE };
    if (!data.session) return confirmedWithoutSessionMessage();
    return confirmedSessionMessage(callback.type);
  }
  const { data, error } = await supabase.auth.exchangeCodeForSession(callback.code);
  if (error) return { ok: false, text: CODE_LINK_MESSAGE };
  if (!data.session) return confirmedWithoutSessionMessage();
  return confirmedSessionMessage(callback.type);
}

function clearAuthCallback(): void {
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const next = urlWithoutAuthCallback(window.location.href);
  if (next === current) return;
  window.history.replaceState(null, '', next);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
