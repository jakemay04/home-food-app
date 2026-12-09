import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEPLOYED_AUTH_REDIRECT,
  EXPIRED_LINK_MESSAGE,
  authEmailRedirectTo,
  readAuthCallback,
  urlWithoutAuthCallback,
} from './authRedirect.ts';

const DEPLOYED = 'https://home-food-app.pmjdmay.workers.dev/';
const SHARE = `#restock/${'a'.repeat(32)}`;
const KROGER_STATE = 'a'.repeat(43);

describe('auth email redirect', () => {
  it('uses the deployed origin, preview origins, and local web dev', () => {
    assert.equal(authEmailRedirectTo(DEPLOYED), DEPLOYED);
    assert.equal(authEmailRedirectTo('https://home-food-app.pmjdmay.workers.dev/index.html?x=1#restock/abc'), DEPLOYED);
    assert.equal(
      authEmailRedirectTo('https://feature-home-food-app.pmjdmay.workers.dev/cart'),
      'https://feature-home-food-app.pmjdmay.workers.dev/',
    );
    assert.equal(
      authEmailRedirectTo('https://pr.home-food-app.pmjdmay.workers.dev/'),
      'https://pr.home-food-app.pmjdmay.workers.dev/',
    );
    assert.equal(authEmailRedirectTo('http://localhost:8081/'), 'http://localhost:8081/');
    assert.equal(authEmailRedirectTo('http://127.0.0.1:19006/pantry'), 'http://127.0.0.1:19006/');
  });

  it('sends every other origin to the deployed site', () => {
    assert.equal(authEmailRedirectTo('https://evil.example/phish'), DEPLOYED_AUTH_REDIRECT);
    assert.equal(authEmailRedirectTo('https://not-our-app.workers.dev/'), DEPLOYED_AUTH_REDIRECT);
    assert.equal(authEmailRedirectTo('http://home-food-app.pmjdmay.workers.dev/'), DEPLOYED_AUTH_REDIRECT);
    assert.equal(authEmailRedirectTo(null), DEPLOYED_AUTH_REDIRECT);
    assert.equal(authEmailRedirectTo('not a url'), DEPLOYED_AUTH_REDIRECT);
    assert.equal(DEPLOYED_AUTH_REDIRECT.includes('localhost'), false);
  });
});

describe('auth callback urls', () => {
  it('reads a signup hash and an expired-link hash', () => {
    const session = readAuthCallback(
      `${DEPLOYED}#access_token=access-1&refresh_token=refresh-1&token_type=bearer&type=signup`,
    );
    assert.deepEqual(session, { kind: 'session', accessToken: 'access-1', refreshToken: 'refresh-1', type: 'signup' });

    const expired = readAuthCallback(
      `${DEPLOYED}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`,
    );
    assert.deepEqual(expired, { kind: 'error', message: EXPIRED_LINK_MESSAGE });
  });

  it('reads a non-Kroger code and leaves Kroger returns alone', () => {
    assert.deepEqual(readAuthCallback(`${DEPLOYED}?code=email-code&type=signup`), {
      kind: 'code',
      code: 'email-code',
      type: 'signup',
    });
    assert.deepEqual(readAuthCallback(`${DEPLOYED}?code=dev-auth-code&state=${KROGER_STATE}`), { kind: 'none' });
    assert.deepEqual(
      readAuthCallback(`${DEPLOYED}?error=access_denied&error_description=denied&state=${KROGER_STATE}`),
      { kind: 'none' },
    );
    assert.equal(readAuthCallback(`${DEPLOYED}?code=email-code&state=short`).kind, 'none');
  });

  it('does not treat a shared restock link as an email link', () => {
    assert.equal(readAuthCallback(`${DEPLOYED}${SHARE}`).kind, 'none');
    assert.equal(readAuthCallback(`${DEPLOYED}#preview-restock`).kind, 'none');
    const kept = urlWithoutAuthCallback(`${DEPLOYED}${SHARE}`);
    assert.equal(kept, `/${SHARE}`);
  });

  it('strips confirmation params and keeps a share hash or Kroger query', () => {
    assert.equal(
      urlWithoutAuthCallback(`${DEPLOYED}#access_token=access-1&refresh_token=refresh-1&type=signup`),
      '/',
    );
    assert.equal(
      urlWithoutAuthCallback(
        `${DEPLOYED}?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired${SHARE}`,
      ),
      `/${SHARE}`,
    );
    const kroger = `${DEPLOYED}?code=dev-auth-code&state=${KROGER_STATE}#preview-restock`;
    assert.equal(urlWithoutAuthCallback(kroger), `/?code=dev-auth-code&state=${KROGER_STATE}#preview-restock`);
    assert.equal(
      urlWithoutAuthCallback(
        `${DEPLOYED}?code=dev-auth-code&state=${KROGER_STATE}#access_token=access-1&refresh_token=refresh-1&type=signup`,
      ),
      `/?code=dev-auth-code&state=${KROGER_STATE}`,
    );
  });
});
