// What is in the picker. `photo` objects were made from the picture beside
// them by the same pipeline a visitor's photo goes through.
export const OBJECTS = [
  { id: 'watch', name: 'Mechanical watch', sum: 'It really runs. Pull it apart while it ticks.', tint: '#1d4a40', load: async () => (await import('./watch.js')).build() },
  { id: 'moka-pot', name: 'Stovetop coffee maker', photo: { author: 'ajay_suresh', page: 'https://commons.wikimedia.org/wiki/File:Moka_Pot_(55013301353).jpg' } },
  { id: 'stapler', name: 'Stapler', photo: { author: 'Jiafei Slay Queen', page: 'https://commons.wikimedia.org/wiki/File:A_green_stapler.jpg' } },
  { id: 'shake-flashlight', name: 'Shake flashlight', photo: { author: 'Chetvorno', page: 'https://commons.wikimedia.org/wiki/File:Linear_induction_flashlight.jpg', note: 'brand name painted out' } },
  { id: 'mouse', name: 'Computer mouse', photo: { author: 'Peter Astbury', page: 'https://commons.wikimedia.org/wiki/File:Generic_computer_mouse_with_scrollwheel.jpg' } },
];

/** The walk through the watch, from the spring to the hands. */
export const WATCH_STEPS = [
  { show: ['barrel', 'mainspring', 'barrel-arbor'], title: 'A spring wants to unwind', text: 'Winding the crown coils a long steel ribbon inside this barrel. Everything the watch does for the next day and a half comes from it straightening out again.' },
  { show: ['barrel', 'centre-wheel', 'third-wheel', 'fourth-wheel'], title: 'Gears trade force for speed', text: 'Each wheel drives a much smaller gear on the next one. The barrel barely moves, the centre wheel turns once an hour and the fourth wheel once a minute.' },
  { show: ['escape-wheel', 'pallet-fork', 'pallet-stones', 'balance', 'impulse-pin', 'hairspring'], slow: true, title: 'One tooth at a time', text: 'Slowed down here so you can see it. The fork catches a tooth, lets it go when the balance swings past, and gets a small push from it on the way. That catch is the tick.' },
  { show: ['balance', 'hairspring', 'impulse-pin'], slow: true, title: 'The part that keeps time', text: 'The balance swings on a spring finer than a hair. A big swing and a small swing take almost the same time, so it beats five times a second whether the watch is fresh or nearly run down.' },
  { show: ['cannon-pinion', 'minute-wheel', 'hour-wheel', 'minute-hand', 'hour-hand'], title: 'Twelve to one', text: 'Behind the dial, two more pairs of gears slow the minute hand down by exactly twelve for the hour hand.' },
];
