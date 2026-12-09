// The in-process half of venues.spec.mjs, run in a Node process of its own (spawned by the spec with DATA_DIR,
// RADAR_DATA and RADAR_DB set). In the test runner, another spec in the same worker may already have loaded the radar
// store with its own folder, and ES modules can't be loaded again, so the joins would be saved somewhere else.
// Usage: node tests/helpers/venues-steps.mjs before|after  → prints one line of JSON with what the spec checks.
const store = await import('../../server/services/radar/lib/store.mjs');
const V = await import('../../server/services/radar/lib/venues.mjs');
store.loadState();
// the AI's answer: Musiikki twice (right), The Spire with The Grad Club (wrong: no word in common, so not kept)
const asked = [];
const ai = { hasAI: () => true, aiName: () => 'Ollama (qwen3:8b)', last: { id: null }, kept() {}, parseJson: JSON.parse,
  askAI: async p => { asked.push(p); const lines = p.split('\n').filter(l => /^\d+\. /.test(l)); const i = n => lines.findIndex(l => l.replace(/^\d+\. /, '') === n);
    return JSON.stringify([[i('Musiikki Café'), i('Musiikki')], [i('The Spire'), i('The Grad Club')]]); } };
const out = {};
if (process.argv[2] === 'before') {
  out.rules = V.tidyVenues([
    { venue: 'Mansion, The', city: 'Kingston, ON' }, { venue: 'The Mansion - Kingston', city: 'Kingston, ON' }, { venue: 'THE MANSION', city: 'Kingston area' },
    { venue: 'Musiikki Café', city: 'Kingston, ON' }, { venue: 'Musiikki Cafe Kingston', city: 'Kingston, ON' }, { venue: 'Musiikki', city: 'Kingston, ON' }, { venue: 'The Spire', city: 'Kingston, ON' }, { venue: 'The Grad Club', city: 'Kingston, ON' },
  ]).slice(0, 5).map(s => s.venue);
  out.first = (await V.venueNamesStep({ ai })).note;
  out.after = V.tidyVenues([{ venue: 'Musiikki', city: 'Kingston, ON' }, { venue: 'The Spire', city: 'Kingston' }]).map(s => s.venue);
  out.second = (await V.venueNamesStep({ ai })).note;
  out.asked = asked.length;
  out.joins = V.venueJoins();
} else {
  out.after = V.tidyVenues([{ venue: 'Musiikki', city: 'Kingston, ON' }]).map(s => s.venue);
  out.again = (await V.venueNamesStep({ ai })).note;
  out.joins = V.venueJoins();
}
process.stdout.write(JSON.stringify(out) + '\n');
