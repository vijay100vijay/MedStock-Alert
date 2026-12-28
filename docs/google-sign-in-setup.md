# Android Google Sign-In configuration

This guide records the redirect configuration for the production MedStock Alert Android app.

## Supabase Authentication → URL Configuration → Redirect URLs

Add this Android app callback URL:

`com.medstock.alert://login-callback`

Keep the existing site URL and other valid redirect URLs. Do not replace them.

## Google Cloud Console → APIs & Services → Credentials

For the Google OAuth 2.0 **Web application** client used by the Supabase Google provider, add or verify this authorized redirect URI:

`https://xvsagsfuejuzfkkysdgv.supabase.co/auth/v1/callback`

This is Google's callback to Supabase. It is not the Android app deep link.

## Android source requirements

The app source must keep these values aligned:

- Capacitor app ID: `com.medstock.alert`
- Native OAuth redirect: `com.medstock.alert://login-callback`
- Generated Android manifest URL scheme: `com.medstock.alert`
- Callback handler accepts the `com.medstock.alert:` scheme and `login-callback` host.

The existing `scripts/auth-flow-regression-tests.js` checks the Android scheme, generated manifest configuration, redirect URL, and callback validation.

## Verification

1. Save the Android callback URL in Supabase.
2. Verify the Supabase callback URL in the Google OAuth Web application client.
3. Force-close MedStock Alert, reopen it, and test **Continue with Google** on a physical Android device.

Dashboard settings are configured in Supabase and Google Cloud Console; committing this document does not change those remote settings.
