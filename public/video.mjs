export function youtubeVideo(value) {
  if (typeof value !== 'string' || value.length > 400) return '';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return '';
    let id;
    if (url.hostname === 'youtu.be') id = url.pathname.match(/^\/([\w-]+)\/?$/)?.[1];
    if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      id = url.pathname === '/watch'
        ? url.searchParams.get('v')
        : url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)\/?$/)?.[1];
    }
    return /^[\w-]{11}$/.test(id ?? '') ? 'https://www.youtube.com/watch?v=' + id : '';
  } catch {
    return '';
  }
}
