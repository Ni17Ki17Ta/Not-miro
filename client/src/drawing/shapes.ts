// All templates use a 100 × 100 local view box. Commands use absolute
// coordinate pairs so the same geometry serves icons, canvas and SVG export.
const categories = {
  'Основные фигуры': {
    square: 'Квадрат',
    rect: 'Прямоугольник',
    rounded: 'Скруглённый прямоугольник',
    circle: 'Круг',
    ellipse: 'Овал',
    equilateral: 'Равносторонний треугольник',
    rightTriangle: 'Прямоугольный треугольник',
    triangle: 'Равнобедренный треугольник',
    diamond: 'Ромб',
    trapezoid: 'Трапеция',
    parallelogram: 'Параллелограмм',
    semicircle: 'Полукруг',
    quarter: 'Четверть круга',
  },
  Многоугольники: {
    pentagon: 'Пятиугольник',
    hexagon: 'Шестиугольник',
    heptagon: 'Семиугольник',
    octagon: 'Восьмиугольник',
    nonagon: 'Девятиугольник',
    decagon: 'Десятиугольник',
    polygon: 'Правильный многоугольник',
    star: 'Звезда',
  },
  'Стрелки и обозначения': {
    right: 'Стрелка вправо',
    left: 'Стрелка влево',
    up: 'Стрелка вверх',
    down: 'Стрелка вниз',
    both: 'Двусторонняя стрелка',
    bent: 'Изогнутая стрелка',
    corner: 'Угловая стрелка',
    cross: 'Крест',
    plus: 'Плюс',
    minus: 'Минус',
    braces: 'Фигурные скобки',
    speech: 'Облачко сообщения',
    cloud: 'Облако',
    lightning: 'Молния',
    heart: 'Сердце',
  },
  'Блок-схемы': {
    start: 'Начало и конец',
    process: 'Процесс',
    decision: 'Условие',
    io: 'Ввод и вывод данных',
    document: 'Документ',
    documents: 'Несколько документов',
    database: 'База данных',
    subprocess: 'Подпроцесс',
    preparation: 'Подготовка',
    connector: 'Соединитель',
    manual: 'Ручная операция',
    delay: 'Задержка',
    storage: 'Хранилище данных',
  },
  'Объёмные тела': {
    cube: 'Куб',
    cuboid: 'Прямоугольный параллелепипед',
    cylinder: 'Цилиндр',
    cone: 'Конус',
    frustum: 'Усечённый конус',
    sphere: 'Сфера',
    pyramid: 'Пирамида',
    truncated: 'Усечённая пирамида',
    prism: 'Треугольная призма',
    hexPrism: 'Шестиугольная призма',
    tetrahedron: 'Тетраэдр',
    octahedron: 'Октаэдр',
  },
  'Линии и кривые': {
    line: 'Прямая',
    lineArrow: 'Прямая со стрелкой',
    curveArrow: 'Кривая со стрелкой',
    polyline: 'Прямая по точкам',
    curve: 'Плавная кривая по точкам',
    arc: 'Дуга',
    wavy: 'Волнистая линия',
    sine: 'Синусоида',
    parabola: 'Парабола',
    sCurve: 'S-образная кривая',
  },
};
export const shapes = Object.entries(categories).flatMap(([category, items]) =>
  Object.entries(items).map(([id, name]) => ({ id, name, category }))
);

export const n = (value: number) => Math.round(value * 1000) / 1000;
const ellipse =
  'M0 50 C0 22.386 22.386 0 50 0 C77.614 0 100 22.386 100 50 C100 77.614 77.614 100 50 100 C22.386 100 0 77.614 0 50 Z';
const rect = 'M0 0 L100 0 100 100 0 100 Z';
const diamond = 'M50 0 L100 50 50 100 0 50 Z';
const triangle = 'M50 0 L100 100 0 100 Z';
const skew = 'M20 0 L100 0 80 100 0 100 Z';
const cylinder = 'M0 14 C0 -4.66 100 -4.66 100 14 L100 86 C100 104.66 0 104.66 0 86 Z';
const rim = 'M0 14 C0 32.66 100 32.66 100 14';
const hiddenRim = 'M0 86 C0 67.34 100 67.34 100 86';
const cube = 'M0 25 L25 0 100 0 100 75 75 100 0 100 Z';
const templates: Record<string, [string, string?, string?]> = {
  rect: [rect],
  square: [rect],
  ellipse: [ellipse],
  circle: [ellipse],
  diamond: [diamond],
  rounded: [
    'M14 0 L86 0 Q100 0 100 14 L100 86 Q100 100 86 100 L14 100 Q0 100 0 86 L0 14 Q0 0 14 0 Z',
  ],
  triangle: [triangle],
  equilateral: [triangle],
  rightTriangle: ['M0 0 L100 100 0 100 Z'],
  trapezoid: ['M20 0 L80 0 100 100 0 100 Z'],
  parallelogram: [skew],
  semicircle: ['M0 100 C0 44.77 22.386 0 50 0 C77.614 0 100 44.77 100 100 Z'],
  quarter: ['M0 0 C55.228 0 100 44.772 100 100 L0 100 Z'],
  right: ['M0 32 L58 32 58 0 100 50 58 100 58 68 0 68 Z'],
  left: ['M100 32 L42 32 42 0 0 50 42 100 42 68 100 68 Z'],
  up: ['M32 100 L32 42 0 42 50 0 100 42 68 42 68 100 Z'],
  down: ['M32 0 L32 58 0 58 50 100 100 58 68 58 68 0 Z'],
  both: ['M0 50 L30 0 30 33 70 33 70 0 100 50 70 100 70 67 30 67 30 100 Z'],
  bent: ['M0 100 Q0 22 63 22 L63 0 100 35 63 70 63 48 Q18 48 0 100 Z'],
  corner: ['M0 100 L0 21 64 21 64 0 100 35 64 70 64 49 28 49 28 100 Z'],
  cross: ['M0 20 L20 0 50 30 80 0 100 20 70 50 100 80 80 100 50 70 20 100 0 80 30 50 Z'],
  plus: ['M33 0 L67 0 67 33 100 33 100 67 67 67 67 100 33 100 33 67 0 67 0 33 33 33 Z'],
  minus: ['M0 35 L100 35 100 65 0 65 Z'],
  braces: [
    'M34 0 Q17 0 17 20 L17 35 Q17 50 0 50 Q17 50 17 65 L17 80 Q17 100 34 100 M66 0 Q83 0 83 20 L83 35 Q83 50 100 50 Q83 50 83 65 L83 80 Q83 100 66 100',
  ],
  speech: [
    'M15 0 L85 0 Q100 0 100 15 L100 65 Q100 80 85 80 L45 80 15 100 21 80 15 80 Q0 80 0 65 L0 15 Q0 0 15 0 Z',
  ],
  cloud: [
    'M20 100 C-4 100 -7 61 12 53 C4 29 24 11 36 20 C45 -14 79 -2 79 28 C96 25 106 54 94 65 C105 80 95 100 82 100 Z',
  ],
  heart: ['M50 95 C42 87 2 62 2 32 C2 5 31 0 50 22 C69 0 98 5 98 32 C98 62 58 87 50 95 Z'],
  lightning: ['M50 0 L89 0 59 38 100 38 22 100 42 54 0 54 Z'],
  start: ['M36 0 L64 0 C112 0 112 100 64 100 L36 100 C-12 100 -12 0 36 0 Z'],
  process: [rect],
  decision: [diamond],
  io: [skew],
  document: ['M0 0 L100 0 100 87 C62 43 38 131 0 87 Z'],
  documents: [
    'M0 20 L10 20 10 10 20 10 20 0 100 0 100 70 90 70 90 80 80 80 80 88 C50 49 30 127 0 88 Z',
    'M10 20 L80 20 80 80 M20 10 L90 10 90 70',
  ],
  database: [cylinder, rim + ' M0 38 C0 56.66 100 56.66 100 38 M0 62 C0 80.66 100 80.66 100 62'],
  subprocess: [rect, 'M12 0 L12 100 M88 0 L88 100'],
  preparation: ['M20 0 L80 0 100 50 80 100 20 100 0 50 Z'],
  connector: [ellipse],
  manual: ['M0 0 L100 0 80 100 20 100 Z'],
  delay: ['M0 0 L50 0 C116.66 0 116.66 100 50 100 L0 100 Z'],
  storage: ['M16 0 L100 0 C80 0 80 100 100 100 L16 100 C-5.33 100 -5.33 0 16 0 Z'],
  cube: [cube, 'M0 25 L75 25 100 0 M75 25 L75 100', 'M25 0 L25 75 0 100 M25 75 L100 75'],
  cuboid: [
    'M0 30 L18 0 100 0 100 70 82 100 0 100 Z',
    'M0 30 L82 30 100 0 M82 30 L82 100',
    'M18 0 L18 70 0 100 M18 70 L100 70',
  ],
  cylinder: [cylinder, rim, hiddenRim],
  cone: ['M50 0 L100 86 C100 104.66 0 104.66 0 86 Z', undefined, hiddenRim],
  frustum: [
    'M22 10 C22 -3.33 78 -3.33 78 10 L100 86 C100 104.66 0 104.66 0 86 Z',
    'M22 10 C22 23.33 78 23.33 78 10',
    hiddenRim,
  ],
  sphere: [
    ellipse,
    'M0 50 C0 75 100 75 100 50 M50 0 C25 0 25 100 50 100',
    'M0 50 C0 25 100 25 100 50 M50 0 C75 0 75 100 50 100',
  ],
  pyramid: ['M50 0 L100 76 64 100 0 88 Z', 'M50 0 L64 100', 'M0 88 L36 64 100 76 M36 64 L50 0'],
  truncated: [
    'M18 14 L38 0 82 9 100 76 64 100 0 88 Z',
    'M18 14 L62 23 82 9 M62 23 L64 100',
    'M0 88 L36 64 100 76 M36 64 L38 0',
  ],
  prism: [
    'M0 100 L28 20 72 0 100 80 56 100 Z',
    'M28 20 L56 100',
    'M0 100 L44 80 100 80 M44 80 L72 0',
  ],
  hexPrism: [
    'M0 15 L25 0 75 0 100 15 100 85 75 100 25 100 0 85 Z',
    'M0 15 L25 30 75 30 100 15 M25 30 L25 100 M75 30 L75 100',
    'M0 85 L25 70 75 70 100 85 M25 70 L25 0 M75 70 L75 0',
  ],
  tetrahedron: ['M50 0 L100 74 39 100 0 76 Z', 'M50 0 L39 100', 'M0 76 L100 74'],
  octahedron: [
    diamond,
    'M0 50 L62 64 100 50 M50 0 L62 64 50 100',
    'M0 50 L38 36 100 50 M50 0 L38 36 50 100',
  ],
  line: ['M0 100 L100 0'],
  lineArrow: ['M0 95 L95 5 M67 8 L95 5 91 33'],
  curveArrow: ['M0 85 C30 5 65 130 95 5 M72 23 L95 5 98 35'],
  polyline: ['M0 100 L27 30 67 73 100 0'],
  curve: ['M0 100 C18 -60 65 160 100 0'],
  arc: ['M0 100 Q50 -100 100 100'],
  sine: ['M0 50 C13 -16.66 37 -16.66 50 50 C63 116.66 87 116.66 100 50'],
  wavy: ['M0 50 Q12.5 0 25 50 Q37.5 100 50 50 Q62.5 0 75 50 Q87.5 100 100 50'],
  parabola: ['M0 0 Q50 200 100 0'],
  sCurve: ['M100 0 C-75 0 175 100 0 100'],
};

const counts: Record<string, number> = {
  pentagon: 5,
  hexagon: 6,
  heptagon: 7,
  octagon: 8,
  nonagon: 9,
  decagon: 10,
};
export function polygonPoints(id: string, count?: number) {
  const star = id === 'star';
  const sides = counts[id] ?? Math.max(3, Math.min(128, Math.round(count || (star ? 5 : 6))));
  const vertices = star ? sides * 2 : sides;
  return Array.from({ length: vertices }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / vertices;
    const r = star && i % 2 ? 0.46 : 1;
    return [r * Math.cos(angle), r * Math.sin(angle)];
  });
}

// Preserve regularity whenever the caller uses this aspect during creation.
export function aspect(id: string, sides?: number): number | undefined {
  if (['circle', 'square', 'cube', 'sphere', 'quarter', 'connector'].includes(id)) return 1;
  if (id === 'equilateral') return 2 / Math.sqrt(3);
  if (id === 'semicircle') return 2;
  if (!(Object.hasOwn(counts, id) || ['polygon', 'star'].includes(id))) return;
  const points = polygonPoints(id, sides);
  const x = points.map((p) => p[0]),
    y = points.map((p) => p[1]);
  return (Math.max(...x) - Math.min(...x)) / (Math.max(...y) - Math.min(...y));
}

export function shapeGeometry(id: string, width: number, height: number, sides?: number) {
  if (Object.hasOwn(counts, id) || id === 'polygon' || id === 'star') {
    const points = polygonPoints(id, sides);
    const x = points.map((p) => p[0]),
      y = points.map((p) => p[1]);
    const left = Math.min(...x),
      top = Math.min(...y);
    const sx = width / (Math.max(...x) - left),
      sy = height / (Math.max(...y) - top);
    return [
      'M' + points.map(([u, v]) => n((u - left) * sx) + ' ' + n((v - top) * sy)).join(' L') + ' Z',
    ];
  }
  const template = Object.hasOwn(templates, id) ? templates[id] : templates.rect;
  return template.map((d) => {
    let i = 0;
    return d?.replace(/-?\d+(?:\.\d+)?/g, (value) =>
      String(n((+value * (i++ % 2 === 0 ? width : height)) / 100))
    );
  });
}
