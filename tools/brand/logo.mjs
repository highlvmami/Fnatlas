// Fnatlas logosu: haritadaki kutulardan oluşan F. 128x128 alanda çizilir; ink = kutular, lit = yanan kutu.
export const logo = ({ ink, lit }) => `
<rect x="16" y="16" width="32" height="96" rx="7" fill="${ink}"/>
<rect x="56" y="16" width="56" height="32" rx="7" fill="${ink}"/>
<rect x="56" y="56" width="36" height="26" rx="7" fill="${lit}"/>`;
