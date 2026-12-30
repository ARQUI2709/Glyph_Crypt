const overlay = document.getElementById('overlay') as HTMLElement;

export type OverlayKind = 'map' | 'win' | 'dead';

export function showOverlay(html: string, kind: OverlayKind): void {
  overlay.innerHTML = html;
  overlay.className = 'overlay ' + kind;
}

export function hideOverlay(): void {
  overlay.className = 'overlay hidden';
  overlay.innerHTML = ''; // drop the map's DOM (and any running animation) while playing
}

/** Raw overlay element, for screens (like the world map) that build their own DOM. */
export function overlayEl(): HTMLElement {
  return overlay;
}
