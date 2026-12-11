  // Built-in line icons (24x24, no network needed). Use: el.innerHTML = FX.icon('check', {size:80, color:'#06d6a0'})
  const L = (a, b, c, d) => `<line x1='${a}' y1='${b}' x2='${c}' y2='${d}'/>`;
  const ICONS = {
    check: `<polyline points='4 12.5 9.5 18 20 6.5'/>`,
    x: L(5, 5, 19, 19) + L(19, 5, 5, 19),
    plus: L(12, 4, 12, 20) + L(4, 12, 20, 12),
    minus: L(4, 12, 20, 12),
    'arrow-right': L(4, 12, 20, 12) + `<polyline points='13 5 20 12 13 19'/>`,
    'arrow-left': L(20, 12, 4, 12) + `<polyline points='11 5 4 12 11 19'/>`,
    'arrow-up': L(12, 20, 12, 4) + `<polyline points='5 11 12 4 19 11'/>`,
    'arrow-down': L(12, 4, 12, 20) + `<polyline points='5 13 12 20 19 13'/>`,
    star: `<polygon points='12 2.5 14.9 8.9 21.8 9.6 16.6 14.3 18.1 21.2 12 17.7 5.9 21.2 7.4 14.3 2.2 9.6 9.1 8.9'/>`,
    heart: `<path d='M12 21C4 15.5 3 11.5 3 8.8a4.8 4.8 0 0 1 9-2.3 4.8 4.8 0 0 1 9 2.3c0 2.7-1 6.7-9 12.2z'/>`,
    bulb: `<path d='M9 18h6M10 21.5h4'/><path d='M12 2.5a6.5 6.5 0 0 0-4 11.6c.8.7 1 1.5 1 2.4h6c0-.9.2-1.7 1-2.4A6.5 6.5 0 0 0 12 2.5z'/>`,
    clock: `<circle cx='12' cy='12' r='9.5'/><polyline points='12 6.5 12 12 16 14'/>`,
    book: `<path d='M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5z'/><path d='M4 19.5A1.5 1.5 0 0 0 5.5 21H20v-3'/>`,
    play: `<polygon points='7 4 20 12 7 20'/>`,
    sparkles: `<path d='M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z'/><path d='M19 15v5M16.5 17.5h5'/>`,
    target: `<circle cx='12' cy='12' r='9.5'/><circle cx='12' cy='12' r='5.5'/><circle cx='12' cy='12' r='1.5'/>`,
    trophy: `<path d='M7 4h10v5a5 5 0 0 1-10 0z'/><path d='M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3'/>` + L(12, 14, 12, 18) + L(9, 18, 15, 18) + L(8, 21, 16, 21),
    flag: L(5, 21, 5, 3) + `<path d='M5 4h13l-3 4.5 3 4.5H5'/>`,
    bell: `<path d='M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z'/><path d='M10 21h4'/>`,
    mic: `<rect x='9' y='3' width='6' height='11' rx='3'/><path d='M5.5 11a6.5 6.5 0 0 0 13 0'/>` + L(12, 17.5, 12, 21),
    speaker: `<polygon points='4 9 8 9 13 5 13 19 8 15 4 15'/><path d='M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12'/>`,
    eye: `<path d='M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'/><circle cx='12' cy='12' r='3'/>`,
    question: `<circle cx='12' cy='12' r='9.5'/><path d='M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7'/>` + L(12, 17, 12, 17.1),
    warning: `<path d='M12 3L22 20H2z'/>` + L(12, 10, 12, 14.5) + L(12, 17.5, 12, 17.6),
    sun: `<circle cx='12' cy='12' r='4'/>` + L(12, 2, 12, 4.5) + L(12, 19.5, 12, 22) + L(2, 12, 4.5, 12) + L(19.5, 12, 22, 12) + L(4.9, 4.9, 6.7, 6.7) + L(17.3, 17.3, 19.1, 19.1) + L(4.9, 19.1, 6.7, 17.3) + L(17.3, 6.7, 19.1, 4.9),
    cloud: `<path d='M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 10a4 4 0 0 1-1 8z'/>`,
    globe: `<circle cx='12' cy='12' r='9.5'/><ellipse cx='12' cy='12' rx='4' ry='9.5'/>` + L(2.5, 12, 21.5, 12),
    chat: `<path d='M4 5h16v11H10l-5 4v-4H4z'/>`,
    pencil: `<path d='M4 20l1-5L16 4l4 4L9 19z'/>` + L(14, 6, 18, 10),
    flame: `<path d='M12 22c4 0 7-2.8 7-7 0-3-1.8-5-3.5-7-.3 1.5-1 2.5-2.2 3 .3-3-1-6-3.3-8-.3 3-2 5-3.4 6.8C5.5 11.5 5 13 5 15c0 4.2 3 7 7 7z'/>`,
    bolt: `<polygon points='13 2 4.5 13.5 11 13.5 10 22 19.5 10 13 10'/>`,
    'circle-check': `<circle cx='12' cy='12' r='9.5'/><polyline points='7.5 12.5 10.5 15.5 16.5 9'/>`,
    'circle-x': `<circle cx='12' cy='12' r='9.5'/>` + L(9, 9, 15, 15) + L(15, 9, 9, 15),
    home: `<path d='M3 11l9-8 9 8'/><path d='M5 10v10h14V10'/>`,
    user: `<circle cx='12' cy='8' r='4'/><path d='M4 21a8 8 0 0 1 16 0'/>`,
  };
  function icon(name, o = {}) {
    const { size = 64, color = 'currentColor', stroke = 2, fill = 'none' } = o;
    const body = ICONS[name];
    if (!body) return '';
    return `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' viewBox='0 0 24 24' fill='${fill}' stroke='${color}' stroke-width='${stroke}' stroke-linecap='round' stroke-linejoin='round'>${body}</svg>`;
  }
  icon.names = Object.keys(ICONS);

