// Normalized coordinates let the lines follow the width of the page.
export function Flight() {
  const strokes = Array.from({ length: 19 }, (_, i) => i - 9);
  return <svg className="flight" viewBox="0 0 1000 200" preserveAspectRatio="none" fill="none" aria-hidden="true">
    {[false,true].map(right => <g key={String(right)} transform={right ? 'translate(1000 0) scale(-1 1)' : undefined}>
      {strokes.map(n => <path key={n} d={['M-5',100+n*12,'Q124',100+n*2.6,365,100+n*1.6].join(' ')}
        stroke="currentColor" strokeWidth=".85" vectorEffect="non-scaling-stroke" />)}
    </g>)}
  </svg>;
}
