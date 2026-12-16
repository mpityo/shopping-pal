/**
 * Where "Open the Publix Ad" goes. DOM-free so it can be tested.
 *
 * Android: an intent link that opens the Publix app (com.publix.main) at the
 * weekly ad, and the ad in the browser when the app isn't there.
 * iPhone and everything else: the ad's web page, opened from a real link tap,
 * so iOS hands it to the Publix app where Publix has said it should and opens
 * it in Safari otherwise.
 */
export const PUBLIX_AD_URL = 'https://www.publix.com/savings/weekly-ad';
export const PUBLIX_ANDROID_PACKAGE = 'com.publix.main';

export function publixAdHref(userAgent = '') {
  if (!/Android/i.test(userAgent)) return PUBLIX_AD_URL;
  const { host, pathname } = new URL(PUBLIX_AD_URL);
  return (
    `intent://${host}${pathname}#Intent;scheme=https;package=${PUBLIX_ANDROID_PACKAGE};` +
    `S.browser_fallback_url=${encodeURIComponent(PUBLIX_AD_URL)};end`
  );
}
