// Airport Heatmap: heatmap.js draws the map over the screen, so this board is only what's
// underneath it (and what a renderer without the map would show): the airport and the counts.
(function (FC) {
  const B = FC.B;
  FC.layouts.airport_heatmap = (m) => ({
    key: m.code,
    cells: [
      B.big(0, 1, 24, 3, B.fit(m.code, 4), { align: 'center' }),
      B.text(0, 5, 24, B.fit(`${m.arrivals || 0} ARRIVALS`, 24), { align: 'center' }),
      B.text(0, 6, 24, B.fit(`${m.departures || 0} DEPARTURES`, 24), { align: 'center' }),
    ],
  });
})(window.FC);
