// The built-in Business Card Index: The Barber Pulse collection (numbered styles from the
// "Business Card Collection" carousel) and real cards made for barbers and braiders.
// Images live in public/img/cards/. Designs Ethan uploads in the admin appear alongside these.
//
// To add a style: drop the image in public/img/cards/collection/NN.jpg and add a line below.

const made = [
  ['ed-barbero', 'Finish Line Edition', 'Made for @ed.barbero · Barber of the Block, 2nd place'],
  ['braidingbysk', 'Finish Line Edition · Braider', 'Made for @braidingbysk · Braider of the Block, 3rd place'],
  ['apethebarber', 'Shattered Edition', 'Made for @apethebarber · Barber of the Block, 3rd place'],
  ['sadaekreationz', 'Shattered Edition · Braider', 'Made for @_sadaekreationz · Braider of the Block, 4th place'],
  ['jeanphresh', 'Legacy · Ice', 'Made for @jeanphresh · Legacy Series, white gold'],
  ['braidedbysnookz', 'Legacy · Amethyst', 'Made for @braidedbysnookz · Braider of the Block, 1st place'],
  ['albathebarber', 'Black Diamond Edition', 'Made for @albathebarber · Barber of the Block, 1st place'],
  ['jayxbarber', 'Legacy · White Gold', 'Made for @jayxbarber · Legacy Series'],
  ['lvsdesignss', 'Dynasty · Gold Noir', 'Made for @lvsdesignss · Barber & Braider, Barrie · Toronto'],
  ['dreamcutz007', 'Iced Out Edition', 'Made for @dreamcutz007 · Barber of the Block nominee, Empire Fadez'],
  ['dallaazzz', 'Royalty Edition', 'Made for @dallaazzz · Barber of the Block, Episode 3'],
].map(([file, name, description], i) => ({
  // numbered after the 48-style collection so numbers never clash when styles 01-08 are added
  key: `m-${file}`, number: 49 + i, name, style: 'Made for our barbers', description, front_url: `/img/cards/made/${file}.jpg`,
}));

const collection = [
  [9, 'Black & Silver Fade', 'Signature'], [10, 'Champion', 'Signature'], [11, 'Royalty · Purple', 'Signature'],
  [12, 'Royalty · Crimson', 'Signature'], [13, 'Royalty · Silver', 'Signature'], [14, 'Prince', 'Signature'],
  [15, 'Charcoal & Champagne', 'Signature'],
  [17, 'Arcade', 'Themed'], [18, 'Beige & Green', 'Themed'], [19, 'Most Wanted', 'Themed'], [20, 'Holiday', 'Holiday'],
  [21, 'Grit', 'Grit'], [22, 'Street Poster', 'Themed'], [23, 'Spray Stencil', 'Themed'],
  [25, 'Ransom Zine', 'Grit'], [26, 'Grit · Red Alert', 'Grit'], [27, 'Grit · Camo', 'Grit'], [28, 'Grit · Rust', 'Grit'],
  [29, 'Grit · Blue Steel', 'Grit'], [30, 'Grit · Toxic', 'Grit'], [31, 'Fight Night', 'Grit'],
  [33, 'Subway', 'Themed'], [34, 'VHS Tape', 'Themed'], [35, 'Holiday Mystery', 'Holiday'], [36, 'Gift Wrap', 'Holiday'],
  [37, 'Ugly Sweater', 'Holiday'], [38, 'Scratch-Off', 'Holiday'], [39, 'Gold Ornament', 'Holiday'],
  [41, 'Wanted', 'Barber of the Block'], [42, 'Title Belt', 'Barber of the Block'], [43, 'Magazine', 'Barber of the Block'],
  [44, 'Envelope', 'Barber of the Block'], [45, 'Ice Crystal', 'Winter'], [46, 'Frozen in Ice', 'Winter'],
  [47, 'Snow Globe', 'Winter'],
].map(([n, name, style]) => {
  const nn = String(n).padStart(2, '0');
  return { key: `c-${nn}`, number: n, name, style, description: null, front_url: `/img/cards/collection/${nn}.jpg` };
});

const CATALOG = [...made, ...collection].map((d) => ({ price_cents: null, back_url: null, ...d, id: d.key }));
const byKey = (key) => CATALOG.find((d) => d.key === key) || null;
const label = (d) => (d.number ? `No. ${String(d.number).padStart(2, '0')} · ${d.name}` : d.name);

module.exports = { CATALOG, byKey, label };
