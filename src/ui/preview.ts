/** Chamber layouts the integrator can force with `?layout=…` to preview one kind on its own. */
export const PREVIEW_LAYOUTS = ['ascent', 'descent', 'serpent', 'rooms'] as const;
export type PreviewLayout = (typeof PREVIEW_LAYOUTS)[number];

/** Read the preview layout from a query string; anything unknown means "no preview". */
export function layoutFromQuery(search: string): PreviewLayout | undefined {
  const value = new URLSearchParams(search).get('layout');
  return PREVIEW_LAYOUTS.find((l) => l === value);
}
