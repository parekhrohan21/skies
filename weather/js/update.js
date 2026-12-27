// Looks for a newer Skies on GitHub. Only runs when asked.
const REPO = 'parekhrohan21/skies';
export function newer(a, b) { const [x, y] = [a, b].map(v => String(v).replace(/^v/, '').split('.').map(Number)); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; }
/** The newer release as { version, url }, or null when this one is the latest. */
export async function findUpdate(current) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json(), apk = j.assets?.find(a => a.name.endsWith('.apk'))?.browser_download_url;
  if (!/^v?\d+(\.\d+)*$/.test(j.tag_name)) throw new Error('No version');
  return newer(j.tag_name, current) ? { version: j.tag_name.replace(/^v/, ''), url: apk?.startsWith(`https://github.com/${REPO}/`) ? apk : `https://github.com/${REPO}/releases/latest` } : null;
}
