// For the join screen, while people turn up and the host picks a game. Our own tune, in G like the
// sounds, so someone joining lands on top of it nicely. Slow and soft: people are talking.

const chords = (...names) => names.map((notes, bar) => [bar * 4, notes, 3.9]);
const roots = (...names) => names.flatMap((note, bar) => [[bar * 4, note, 1.5], [bar * 4 + 2.5, note, 0.5]]);

/** Hardly there: just enough to walk along to. */
const beat = [['shaker', 0.18, 'o.o.x.o.'], ['kick', 0.2, 'x...............']];

const parts = {
  first: {
    beats: 32,
    lines: [
      ['pad', 0.2, chords('G3 B3 D4 F#4', 'G3 B3 E4', 'G3 C4 E4', 'A3 D4 F#4', 'G3 B3 D4 F#4', 'G3 B3 E4', 'A3 C4 E4', 'A3 D4 G4')],
      ['bass', 0.4, roots('G2', 'E2', 'C3', 'D3', 'G2', 'E2', 'A2', 'D3')],
      ['bar', 0.42, [[1, 'D5'], [2.5, 'B4'], [3, 'G4', 1.5], [9, 'E5'], [10.5, 'D5'], [11, 'B4', 1.5], [17, 'D5'], [18.5, 'G5'], [19, 'D5', 1.5], [25, 'C5'], [26.5, 'B4'], [27, 'A4', 1.5]]],
      ['hat', 0.1, '..x.'],
      // The tune stops for a bar at a time, and the bells answer it.
      ['bell', 0.2, [[5.5, 'B5'], [6.5, 'G5'], [13.5, 'A5'], [14.5, 'F#5'], [21.5, 'E6'], [22.5, 'B5'], [29.5, 'G5'], [30.5, 'D6']]],
      ['glow', 0.2, chords('G2 D3', 'E2 B2', 'C3 G3', 'D3 A3', 'G2 D3', 'E2 B2', 'A2 E3', 'D3 A3')],
      ...beat,
    ],
  },
  second: {
    beats: 32,
    lines: [
      ['pad', 0.2, chords('G3 C4 E4', 'G3 B3 D4', 'A3 C4 E4', 'G3 B3 D4', 'G3 C4 E4', 'G3 B3 D4', 'A3 C4 E4', 'A3 D4 F#4')],
      ['bass', 0.4, roots('C3', 'B2', 'A2', 'G2', 'C3', 'B2', 'A2', 'D3')],
      ['bar', 0.42, [[0, 'G4'], [1, 'E5'], [2.5, 'D5', 1.5], [8, 'A4'], [9, 'E5'], [10.5, 'C5', 1.5], [16, 'G4'], [17, 'E5'], [18.5, 'G5', 1.5], [25, 'E5'], [26.5, 'D5'], [29, 'A4', 1.5]]],
      ['hat', 0.1, '..x.'], ['tick', 0.1, '........x.......'],
      ['bell', 0.2, [[5.5, 'D6'], [6.5, 'B5'], [13.5, 'G5'], [14.5, 'B5'], [21.5, 'B5'], [22.5, 'D6'], [30.5, 'F#5']]],
      ['glow', 0.2, chords('C3 G3', 'B2 G3', 'A2 E3', 'G2 D3', 'C3 G3', 'B2 G3', 'A2 E3', 'D3 A3')],
      ...beat,
    ],
  },
};

export default { gain: 0.06, beat: 0.66, parts, order: ['first', 'second'] };
