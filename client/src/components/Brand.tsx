export function Brand() {
  return <div className="brand">
    <svg viewBox="0 0 42 40" width="38" height="36" aria-hidden="true">
      <path d="M5 31 12 9c1-3 5-3 6 0l1 20c0 3 4 3 5 0L32 8c1-3 5-2 5 1l-1 22"
        fill="none" stroke="currentColor" strokeWidth="5.6" strokeLinecap="round" />
    </svg>
    Not Miro
  </div>;
}

/** A freehand sketch layered over a sheet of graph paper. */
export function IdeaSketch() {
  return <svg className="idea-sketch" viewBox="0 0 500 285" aria-hidden="true" fill="none">
    <defs>
      <pattern id="graph-paper" width="18" height="18" patternUnits="userSpaceOnUse">
        <path d="M0 18V0H18" stroke="#DED7D0" strokeWidth="1.2"/>
      </pattern>
      <filter id="paper-shadow" x="-35%" y="-35%" width="180%" height="190%">
        <feDropShadow dx="3" dy="10" stdDeviation="9" floodOpacity=".105" floodColor="#50412E"/>
      </filter>
    </defs>
    <g transform="translate(68 43) rotate(-8 144 90)" filter="url(#paper-shadow)">
      <rect width="286" height="193" rx="13" fill="#FFFDFB"/>
      <rect width="286" height="193" rx="13" fill="url(#graph-paper)" />
      <g strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M32 155H249m-8-6 8 6-8 6M50 169V28l-6 8m6-8 6 8" stroke="#544C44"/>
        <path d="M50 155 140 38 216 155Z" fill="#AEBCA3" fillOpacity=".72" stroke="#687452"/>
        <path d="M140 38v117" stroke="#60704A" strokeDasharray="5 6" />
        <path d="M140 143h12v12M72 126q15 9 15 29" stroke="#687452"/>
        <circle cx="140" cy="38" r="4.3" fill="#62694A" />
      </g>
    </g>
    <g transform="translate(312 77) rotate(10 62 70)" filter="url(#paper-shadow)">
      <path d="M0 0h137v109l-29 28H0Z" fill="#E7BFAE"/>
      <path d="M137 109h-29v28Z" fill="#CF9986"/>
      <path d="M41 -6h58v17H41z" fill="#FFF8E8" opacity=".67"/>
      <g stroke="#764E40" strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M62 88c-1-11-18-14-18-32 0-30 45-33 48-5 2 17-11 20-15 35l-15 2ZM64 94l11-2m-8 8 5-1M68 83l-5-26 6 4 6-6-3 27M65 19l1 7M33 31l6 5m65-10-6 7m-68 23 7-1m62-3 8-2"/>
      </g>
    </g>
    <g stroke="#596544" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M27 86C-8 43 40 6 57 29c12 20-34 25-43 9M370 217c6 21 51 24 61 6 13-27-50-14-44 19 5 24 51 19 81-5m-17 1 19-4-7 16"/>
      <path d="M411 34v19m-9-10h18m-15-6 12 13m0-14-12 14"/>
    </g>
  </svg>;
}
