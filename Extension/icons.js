// Tiny inline stroke icons. Only the static paths below can be instantiated.
(() => {
  const icons = {
    list: 'M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2',
    book: 'M3 5Q7 4 12 7Q17 4 21 5V19Q17 18 12 21Q7 18 3 19ZM12 7V21',
    reader: 'M4 5H20M4 10H20M4 15H20M4 20H14',
    translate: 'M2 5H15M9 2V5M13 5C12 11 7 15 3 17M5 9C6 12 9 14 11 15M12 21L17 9L22 21M14 17H20',
    code: 'M7 6L1 12L7 18M17 6L23 12L17 18M14 4L10 20',
    more: 'M5 11a1 1 0 1 1 0 2a1 1 0 1 1 0-2M12 11a1 1 0 1 1 0 2a1 1 0 1 1 0-2M19 11a1 1 0 1 1 0 2a1 1 0 1 1 0-2',
    down: 'M6 9l6 6 6-6',
    next: 'M9 6l6 6-6 6',
    arrow: 'M7 17L17 7M7 7H17V17',
    back: 'M20 12H4M10 6L4 12L10 18',
    close: 'M6 6L18 18M18 6L6 18',
    check: 'M5 12L10 17L20 6',
    compass: 'M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20ZM16 8L13.3 13.3L8 16L10.7 10.7Z',
    clock: 'M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20ZM12 6V12L16 14',
    minus: 'M5 12H19',
    plus: 'M5 12H19M12 5V19',
    up: 'M12 20V4M5 11L12 4L19 11',
    print: 'M6 8V3H18V8M6 17H3V9H21V17H18M6 14H18V21H6ZM17 11.5H18',
    clipboard: 'M8 5H5V21H19V5H16M8 3H16V7H8ZM9 12H15M9 16H13',
    reset: 'M4 4V10H10M4 10A8 8 0 1 1 5 16',
    link: 'M10 14l4-4M14 15l-4 4a4.95 4.95 0 0 1-7-7l4-4M10 9l4-4a4.95 4.95 0 1 1 7 7l-4 4',
    eye: 'M2 12Q12 -3 22 12Q12 27 2 12ZM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
    save: 'M4 15V20H20V15M12 3V15M7 10L12 15L17 10',
    sheet: 'M5 3H14L19 8V21H5ZM14 3V8H19M9 12H15M9 16H14',
    spark: 'M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z',
  };
  document.querySelectorAll('[data-i]').forEach((el) => {
    const ns = 'http://www.w3.org/2000/svg',
      svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', icons[el.dataset.i]);
    svg.append(path);
    el.replaceWith(svg);
  });
})();
