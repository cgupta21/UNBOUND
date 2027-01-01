// Evaluated inside both the live mobile session and the six-star chase fixtures.
module.exports = function hudIssues() {
  const rects = [],
    issues = [];
  const touch = matchMedia('(any-pointer: coarse)').matches;
  for (const e of document.querySelectorAll(
    '.brand,.topbuttons button,#status,#jobCard,#mapDock,#speedBox,#stick,#touch button,#notification,#context,#saveWarning'
  )) {
    const r = e.getBoundingClientRect(),
      name = e.id || e.textContent;
    if (touch && e.matches('.topbuttons [data-cmd=car]')) {
      if (r.width) issues.push('Duplicate boarding action');
      continue;
    }
    if (
      !r.width &&
      e.matches('.altKey,[hidden],#context:empty,#notification:empty,#saveWarning:empty')
    )
      continue;
    if (!r.width || r.x < 0 || r.y < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
      issues.push(name + ' clipped');
    if (
      e.matches('button,#stick,#mapDock') &&
      !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    )
      issues.push(name + ' blocked');
    for (const [n, b] of rects)
      if (r.x < b.right && r.right > b.x && r.y < b.bottom && r.bottom > b.y)
        issues.push(name + ' / ' + n);
    rects.push([name, r]);
  }
  return issues;
};
