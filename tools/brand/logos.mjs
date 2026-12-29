// Logo taslakları. Her biri 128x128 alanda çizilir; ink = çizgi rengi, lit = yanan parça, bg = arka plan.
export const logos = {
  '1-kutu-f': {
    ad: 'Kutu F',
    svg: ({ ink, lit }) => `
<rect x="16" y="16" width="32" height="96" rx="7" fill="${ink}"/>
<rect x="56" y="16" width="56" height="32" rx="7" fill="${ink}"/>
<rect x="56" y="56" width="36" height="26" rx="7" fill="${lit}"/>`,
  },
  '2-dalga': {
    ad: 'Dalga',
    svg: ({ ink, lit }) => `
<rect x="14" y="82" width="32" height="32" rx="7" fill="${lit}"/>
<path d="M14 60H54A14 14 0 0 1 68 74V114" fill="none" stroke="${ink}" stroke-width="13"/>
<path d="M14 36H72A20 20 0 0 1 92 56V114" fill="none" stroke="${ink}" stroke-width="10" opacity=".62"/>
<path d="M14 15H88A25 25 0 0 1 113 40V114" fill="none" stroke="${ink}" stroke-width="7" opacity=".32"/>`,
  },
  '3-pafta': {
    ad: 'Pafta',
    svg: ({ ink, lit, bg }) => `
<path d="M12 30L45 16V98L12 112Z" fill="${ink}"/>
<path d="M48 16L80 30V112L48 98Z" fill="${ink}" opacity=".68"/>
<path d="M83 30L116 16V98L83 112Z" fill="${ink}"/>
<path d="M28 84L62 50L98 66" fill="none" stroke="${bg}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="28" cy="84" r="9" fill="${bg}"/><circle cx="62" cy="50" r="9" fill="${bg}"/>
<circle cx="98" cy="66" r="14" fill="${lit}" stroke="${bg}" stroke-width="5"/>`,
  },
  '4-yol': {
    ad: 'Düğmeden tabloya',
    svg: ({ ink, lit }) => `
<rect x="14" y="16" width="56" height="28" rx="14" fill="${lit}"/>
<path d="M76 30H88A17 17 0 0 1 88 64H44A17 17 0 0 0 44 98H50" fill="none" stroke="${ink}" stroke-width="10" stroke-linecap="round"/>
<rect x="60" y="80" width="54" height="10" rx="5" fill="${ink}"/>
<rect x="60" y="94" width="54" height="10" rx="5" fill="${ink}"/>
<rect x="60" y="108" width="54" height="10" rx="5" fill="${ink}"/>`,
  },
  '5-ayrac': {
    ad: 'Ayraç ve nokta',
    svg: ({ ink, lit }) => `
<path d="M46 16H40Q28 16 28 28V50Q28 64 14 64Q28 64 28 78V100Q28 112 40 112H46" fill="none" stroke="${ink}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M82 16H88Q100 16 100 28V50Q100 64 114 64Q100 64 100 78V100Q100 112 88 112H82" fill="none" stroke="${ink}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M64 38A18 18 0 0 1 82 56C82 70 64 90 64 90C64 90 46 70 46 56A18 18 0 0 1 64 38Z" fill="${lit}"/>`,
  },
};
