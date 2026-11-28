import { cx } from './ui'

// 16×16 pixel-art lesung batu (stone mortar) full of sambal, with a chilli.
// One character per pixel; '.' is transparent. Keep in sync with public/favicon.svg.
const GRID = [
  '................',
  '..............g.',
  '.............gG.',
  '............Ccc.',
  '...........Ccc..',
  '..........Ccc...',
  '..KKKKKKKCccKK..',
  '.KkSsosSyCsskkK.',
  'KmkSsssosssSskmK',
  'KmmkkkkkkkkkkmmK',
  '.KmmmmmmmmmmmmK.',
  '.KdmmmmmmmmmmdK.',
  '..KddmmmmmmddK..',
  '...KKddddddKK...',
  '....KKKKKKKK....',
  '................',
]

const COLORS: Record<string, string> = {
  K: '#292524', // outline
  k: '#d6d3d1', // stone, light
  m: '#a8a29e', // stone
  d: '#78716c', // stone, shadow
  s: '#dc2626', // sambal
  S: '#991b1b', // sambal, dark
  o: '#f97316', // chilli seeds
  y: '#fdba74', // oil glint
  c: '#ef4444', // chilli
  C: '#b91c1c', // chilli, shadow
  g: '#65a30d', // stem
  G: '#3f6212', // stem, shadow
}

/** Horizontal runs of same-coloured pixels, so the SVG stays small. */
const RUNS = GRID.flatMap((row, y) => {
  const runs: { x: number; y: number; w: number; fill: string }[] = []
  for (let x = 0; x < row.length; x++) {
    const fill = COLORS[row[x]]
    if (!fill) continue
    const last = runs[runs.length - 1]
    if (last && last.fill === fill && last.x + last.w === x) last.w++
    else runs.push({ x, y, w: 1, fill })
  }
  return runs
})

/** Steam wisps rising from the sambal; each rises and fades on its own beat. */
const STEAM: [number, number][][] = [
  [[4, 4], [4, 3], [5, 2]],
  [[6, 3], [7, 2], [7, 1]],
  [[8, 4], [8, 3]],
]

/** Animated pixel sambal logo. Animation is CSS (index.css) and honours reduced motion + the Appearance setting. */
export function SambalLogo({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className={cx('sambal-logo shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      {RUNS.map((r) => (
        <rect key={`${r.x}-${r.y}`} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
      {STEAM.map((wisp, i) => (
        <g key={i} className="sambal-wisp" style={{ animationDelay: `${i * 0.8}s` }}>
          {wisp.map(([x, y]) => (
            <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />
          ))}
        </g>
      ))}
      <rect className="sambal-sparkle" x={13} y={3} width={1} height={1} fill="#fff1ec" />
    </svg>
  )
}
