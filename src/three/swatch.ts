/** Small drawn previews for the menus: an SVG on a 100 x 100 field as a CSS background, with its own silhouette. */
export const drawn = (body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>${body}</svg>`)}") center/contain no-repeat`;

/** A gradient to fill with: `#id`. */
export const radial = (id: string, stops: [at: number, color: string][], x = 38, y = 32) =>
  `<radialGradient id='${id}' cx='${x}%' cy='${y}%' r='70%'>${stops.map(([o, c]) => `<stop offset='${o}%' stop-color='${c}'/>`).join('')}</radialGradient>`;
export const linear = (id: string, stops: [at: number, color: string][]) =>
  `<linearGradient id='${id}' x1='0' y1='0' x2='.6' y2='1'>${stops.map(([o, c]) => `<stop offset='${o}%' stop-color='${c}'/>`).join('')}</linearGradient>`;
