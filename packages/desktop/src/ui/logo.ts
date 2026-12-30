/** Logo: haritadaki F, yanan parçasıyla. Renkler temadan gelir. */
export function logo(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '12 12 104 104');
  svg.setAttribute('class', 'logo');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Fnatlas');
  for (const [x, y, w, hh, c] of [[16, 16, 32, 96, 'ink'], [56, 16, 56, 32, 'ink'], [56, 56, 36, 26, 'lit']] as const) {
    const r = document.createElementNS(NS, 'rect');
    for (const [k, v] of Object.entries({ x, y, width: w, height: hh, rx: 7, fill: `var(--${c})` })) r.setAttribute(k, String(v));
    svg.append(r);
  }
  return svg;
}
