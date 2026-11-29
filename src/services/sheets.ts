/**
 * Where the two notebooks live.
 *
 * These are built in rather than typed into a Settings page (owner's decision,
 * Aug 2026): the addresses do not change, and storing them per-device meant a
 * wiped phone silently lost its connection — which is exactly what happened.
 * Built in, every device that opens the app is already connected.
 *
 * THEY ARE PUBLIC. This repo and the published site are both public, so anyone
 * who reads the page's code can read these. With no password on either script
 * (the owner's choice, v1.4.0), that means anyone holding one can READ a
 * notebook or WRITE to it. Erasing stays unreachable — it is a menu item inside
 * each spreadsheet — so the worst case is snooping or mess, not destruction.
 * The owner was told this plainly and chose it.
 *
 * If an address ever does change — creating a NEW deployment gives a new /exec
 * address, while updating an existing one keeps it — change it here and push.
 * It did once (Nov 2026): both notebooks got a new deployment and the old ones
 * were archived, which switches an address OFF (it answers 404). ARCHIVING THE
 * DEPLOYMENT THE APP USES TAKES THE APP OFF THE SHEET until this file follows.
 *
 * Nov 2026: both now point at the notebooks owned by the app's own Google
 * account ("Dough Data" and "Station Temps 9000"), deployed from that account.
 */

export const DOUGH_URL =
  'https://script.google.com/macros/s/AKfycbwQt1_7TykhHayJb88iiwI_lhZzpzwf_dq5ZIMDCpV6b-SMlTJofKCwZduNAQOwUA8W/exec';

export const TEMPS_URL =
  'https://script.google.com/macros/s/AKfycbznTod5Zq8kasROachgba5NY6SwQxt9kCgh0Z5tEUzkaXdG-0rtw7j3SWxEph-oD6RpGw/exec';
