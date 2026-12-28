// Builds the sound bank off the main thread (started by bakeAhead in bank.js), so neither the title nor
// the first minute of play gives it a millisecond of a frame. Takes { rate, names } to begin with and
// { first: names } to put some next, also ones not asked for at the start; sends back { name, rate, chans } for
// each, and { done: true } whenever there is nothing left. It stays for what later islands need.
import { bake } from './bank.js';

let todo = [], rate = 0, going = false;
const made = new Set();
const turn = new MessageChannel(); // between two sounds, a message may come in
turn.port1.onmessage = () => {
  const name = todo.shift();
  if (name === undefined) { going = false; postMessage({ done: true }); return; }
  made.add(name);
  const { rate: r, chans } = bake(name, rate);
  postMessage({ name, rate: r, chans }, chans.map((c) => c.buffer));
  turn.port2.postMessage(0);
};
onmessage = ({ data }) => {
  if (data.names) { rate = data.rate; todo = data.names; } else todo = [...data.first.filter((n) => !made.has(n)), ...todo.filter((n) => !data.first.includes(n))];
  if (!going && !todo.length) postMessage({ done: true });
  if (!going && todo.length) { going = true; turn.port2.postMessage(0); }
};
